import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, rename, rm, stat } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
const recordName = "dashboard-service.json";
export const rememberedBrowserFile = "browser-trust.json";
const keyName = "dashboard-service.key";
const maxMessage = 2048;
const timeoutMs = 5_000;
export function dashboardInstallationStateDirectory(env = process.env) {
    return join(resolve(env.XDG_STATE_HOME ?? join(homedir(), ".local", "state")), "agentkit");
}
export function dashboardServiceDirectory(env = process.env) {
    const installationStateDirectory = dashboardInstallationStateDirectory(env);
    if (process.platform === "win32") {
        const identity = createHash("sha256").update(resolve(installationStateDirectory)).digest("hex").slice(0, 16);
        return join(env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Agentkit", "dashboard-service", identity);
    }
    return join(installationStateDirectory, "dashboard-service");
}
function endpointFor(directory) {
    const stableDirectory = resolve(directory);
    const identity = createHash("sha256").update(`${process.platform}:${stableDirectory}`).digest("hex").slice(0, 32);
    if (process.platform === "win32")
        return `\\\\.\\pipe\\agentkit-dashboard-${identity}`;
    const privatePath = join(stableDirectory, "dashboard-service.sock");
    return Buffer.byteLength(privatePath) < 100 ? privatePath : join("/tmp", `agentkit-dashboard-${identity}.sock`);
}
async function ensurePrivateDirectory(directory) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink() || (process.platform !== "win32" && info.uid !== process.getuid?.()))
        throw new Error("Dashboard service state is not private to this user.");
    if (process.platform !== "win32")
        await chmod(directory, 0o700);
}
async function readRegularFile(path, maximumBytes = 2048) {
    const before = await lstat(path);
    if (!before.isFile() || before.isSymbolicLink())
        throw new Error("Dashboard service state is invalid.");
    const flags = constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW);
    const file = await open(path, flags);
    try {
        const opened = await file.stat();
        if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || opened.size > maximumBytes)
            throw new Error("Dashboard service state is invalid.");
        return await file.readFile();
    }
    finally {
        await file.close();
    }
}
async function probeEndpoint(endpoint) {
    return await new Promise(resolveProbe => {
        const socket = createConnection(endpoint);
        const timer = setTimeout(() => { socket.destroy(); resolveProbe("unknown"); }, 250);
        socket.once("connect", () => { clearTimeout(timer); socket.destroy(); resolveProbe("live"); });
        socket.once("error", error => {
            clearTimeout(timer);
            resolveProbe(["ECONNREFUSED", "ENOENT"].includes(error.code ?? "") ? "stale" : "unknown");
        });
    });
}
async function readOrCreateKey(directory) {
    const path = join(directory, keyName);
    try {
        const key = await readRegularFile(path, 32);
        if (key.length !== 32)
            throw new Error("Dashboard service authentication is invalid.");
        if (process.platform !== "win32")
            await chmod(path, 0o600);
        return key;
    }
    catch (error) {
        if (error.code !== "ENOENT")
            throw error;
    }
    const key = randomBytes(32);
    try {
        const file = await open(path, "wx", 0o600);
        try {
            await file.writeFile(key);
        }
        finally {
            await file.close();
        }
    }
    catch (error) {
        if (error.code !== "EEXIST")
            throw error;
        const existing = await readRegularFile(path, 32);
        if (existing.length !== 32)
            throw new Error("Dashboard service authentication is invalid.");
        return existing;
    }
    return key;
}
function mac(key, value) {
    return createHmac("sha256", key).update(value).digest("hex");
}
function seal(key, challenge, value) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(Buffer.from(challenge));
    const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return { nonce: nonce.toString("hex"), ciphertext: ciphertext.toString("hex"), tag: cipher.getAuthTag().toString("hex") };
}
function unseal(key, challenge, value) {
    if (typeof value.nonce !== "string" || !/^[a-f0-9]{24}$/.test(value.nonce) ||
        typeof value.ciphertext !== "string" || !/^[a-f0-9]+$/.test(value.ciphertext) ||
        typeof value.tag !== "string" || !/^[a-f0-9]{32}$/.test(value.tag))
        return;
    try {
        const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(value.nonce, "hex"));
        decipher.setAAD(Buffer.from(challenge));
        decipher.setAuthTag(Buffer.from(value.tag, "hex"));
        return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "hex")), decipher.final()]).toString("utf8");
    }
    catch {
        return;
    }
}
function equalHex(left, right) {
    if (typeof left !== "string" || !/^[a-f0-9]{64}$/.test(left))
        return false;
    return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}
function send(socket, value) {
    socket.end(`${JSON.stringify(value)}\n`);
}
function readLine(socket, receive, reject) {
    let data = "";
    socket.setEncoding("utf8");
    const onData = (chunk) => {
        data += chunk;
        if (data.length > maxMessage) {
            socket.off("data", onData);
            socket.destroy();
            reject(new Error("Dashboard service request is invalid."));
            return;
        }
        const end = data.indexOf("\n");
        if (end >= 0) {
            socket.off("data", onData);
            receive(data.slice(0, end));
        }
    };
    socket.on("data", onData);
    socket.once("error", reject);
}
export async function startServiceTransport({ stateDirectory, openDashboard }) {
    const directory = resolve(stateDirectory);
    await ensurePrivateDirectory(directory);
    const key = await readOrCreateKey(directory);
    const endpoint = endpointFor(directory);
    const server = createServer(socket => {
        const challenge = randomBytes(32).toString("hex");
        const timer = setTimeout(() => socket.destroy(), timeoutMs).unref();
        socket.once("close", () => clearTimeout(timer));
        socket.write(`${JSON.stringify({ challenge })}\n`);
        let authenticated = false;
        readLine(socket, line => {
            if (authenticated) {
                socket.destroy();
                return;
            }
            let request;
            try {
                request = JSON.parse(line);
            }
            catch {
                socket.destroy();
                return;
            }
            if (!request || typeof request !== "object" || !equalHex(request.proof, mac(key, `client:${challenge}`))) {
                socket.destroy();
                return;
            }
            authenticated = true;
            void openDashboard().then(url => {
                send(socket, seal(key, challenge, url));
            }).catch(() => socket.destroy());
        }, () => socket.destroy());
    });
    await new Promise((resolveListen, reject) => {
        server.once("error", reject);
        server.listen(endpoint, () => { server.off("error", reject); resolveListen(); });
    }).catch(async (error) => {
        if (process.platform === "win32" || error.code !== "EADDRINUSE")
            throw new Error("Dashboard service is already running.");
        const info = await stat(endpoint).catch(() => undefined);
        if (!info?.isSocket())
            throw new Error("Dashboard service endpoint is already in use.");
        const probe = await probeEndpoint(endpoint);
        if (probe === "live")
            throw new Error("Dashboard service is already running.");
        if (probe !== "stale")
            throw new Error("Dashboard service endpoint could not be verified as stale.");
        const confirmed = await stat(endpoint).catch(() => undefined);
        if (!confirmed?.isSocket() || confirmed.dev !== info.dev || confirmed.ino !== info.ino)
            throw new Error("Dashboard service endpoint changed during recovery.");
        await rm(endpoint, { force: true });
        await new Promise((resolveListen, reject) => {
            server.once("error", reject);
            server.listen(endpoint, () => { server.off("error", reject); resolveListen(); });
        });
    });
    if (process.platform !== "win32")
        await chmod(endpoint, 0o600);
    const endpointInfo = process.platform === "win32" ? undefined : await stat(endpoint);
    const metadataPath = join(directory, recordName);
    const instance = randomBytes(16).toString("hex");
    async function publish(port, ownedInstance = instance) {
        const record = { pid: process.pid, port, instance: ownedInstance, endpoint };
        const temporary = `${metadataPath}.${instance}.tmp`;
        const file = await open(temporary, "wx", 0o600);
        try {
            await file.writeFile(JSON.stringify(record));
        }
        finally {
            await file.close();
        }
        await rename(temporary, metadataPath);
    }
    return {
        publish,
        close: async () => {
            await new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
            const current = await readRegularFile(metadataPath).then(value => JSON.parse(value.toString("utf8"))).catch(() => undefined);
            if (current?.instance === instance)
                await rm(metadataPath, { force: true });
            if (endpointInfo) {
                const currentEndpoint = await stat(endpoint).catch(() => undefined);
                if (currentEndpoint?.dev === endpointInfo.dev && currentEndpoint.ino === endpointInfo.ino)
                    await rm(endpoint, { force: true });
            }
        },
    };
}
export async function requestServiceOpen(stateDirectory = dashboardServiceDirectory()) {
    const directory = resolve(stateDirectory);
    const key = await readRegularFile(join(directory, keyName), 32);
    if (key.length !== 32)
        throw new Error("Dashboard service is unavailable.");
    const record = JSON.parse((await readRegularFile(join(directory, recordName))).toString("utf8"));
    if (!record || !Number.isSafeInteger(record.pid) || !Number.isSafeInteger(record.port) || typeof record.endpoint !== "string" || typeof record.instance !== "string" || record.endpoint !== endpointFor(directory)) {
        throw new Error("Dashboard service is unavailable.");
    }
    const socket = createConnection(record.endpoint);
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error("Dashboard service is unavailable.")));
    return await new Promise((resolveUrl, reject) => {
        let stage = "challenge";
        let challenge = "";
        readLine(socket, line => {
            let message;
            try {
                message = JSON.parse(line);
            }
            catch {
                socket.destroy();
                reject(new Error("Dashboard service is unavailable."));
                return;
            }
            if (stage === "challenge") {
                if (typeof message.challenge !== "string" || !/^[a-f0-9]{64}$/.test(message.challenge)) {
                    socket.destroy();
                    reject(new Error("Dashboard service is unavailable."));
                    return;
                }
                challenge = message.challenge;
                stage = "result";
                socket.write(`${JSON.stringify({ proof: mac(key, `client:${message.challenge}`) })}\n`);
                readLine(socket, line => {
                    let reply;
                    try {
                        reply = JSON.parse(line);
                    }
                    catch {
                        socket.destroy();
                        reject(new Error("Dashboard service is unavailable."));
                        return;
                    }
                    const url = unseal(key, challenge, reply);
                    if (typeof url !== "string" || !new RegExp(`^http://127\\.0\\.0\\.1:${record.port}/#launch-[a-f0-9]{64}$`).test(url) ||
                        url.length > 128) {
                        socket.destroy();
                        reject(new Error("Dashboard service authentication failed."));
                        return;
                    }
                    resolveUrl(url);
                }, error => reject(error));
                return;
            }
        }, error => reject(error));
        socket.once("error", () => reject(new Error("Dashboard service is unavailable.")));
        socket.once("close", () => { if (stage !== "challenge")
            reject(new Error("Dashboard service is unavailable.")); });
    });
}
export async function assertDashboardServiceStopped(stateDirectory = dashboardServiceDirectory()) {
    const directory = resolve(stateDirectory);
    const directoryInfo = await lstat(directory).catch(error => {
        if (error.code === "ENOENT")
            return undefined;
        throw error;
    });
    if (!directoryInfo)
        return;
    if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink() ||
        (process.platform !== "win32" && directoryInfo.uid !== process.getuid?.()))
        throw new Error("Dashboard service state is not owned by this user.");
    const endpoint = endpointFor(directory);
    const probe = await probeEndpoint(endpoint);
    if (probe === "live")
        throw new Error("Dashboard service is still running.");
    if (probe !== "stale")
        throw new Error("Dashboard service endpoint could not be verified as stopped.");
    const metadataPath = join(directory, recordName);
    const metadata = await readRegularFile(metadataPath).then(value => JSON.parse(value.toString("utf8"))).catch(error => {
        if (error.code === "ENOENT")
            return undefined;
        throw error;
    });
    if (!metadata)
        return;
    if (!Number.isSafeInteger(metadata.pid) || metadata.pid < 1 || !Number.isSafeInteger(metadata.port) || metadata.port < 1 || metadata.port > 65_535 ||
        !/^[a-f0-9]{32}$/.test(metadata.instance) || metadata.endpoint !== endpoint) {
        throw new Error("Dashboard service ownership record is invalid.");
    }
    try {
        process.kill(metadata.pid, 0);
        throw new Error("Dashboard service is still running.");
    }
    catch (error) {
        if (error.code !== "ESRCH")
            throw error;
    }
}
export async function removeDashboardServiceState(stateDirectory = dashboardServiceDirectory()) {
    const directory = resolve(stateDirectory);
    const directoryInfo = await lstat(directory).catch(error => {
        if (error.code === "ENOENT")
            return undefined;
        throw error;
    });
    if (!directoryInfo)
        return;
    if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink() ||
        (process.platform !== "win32" && directoryInfo.uid !== process.getuid?.())) {
        throw new Error("Dashboard service state is not owned by this user.");
    }
    await assertDashboardServiceStopped(directory);
    const endpoint = endpointFor(directory);
    const metadataPath = join(directory, recordName);
    const metadata = await readRegularFile(metadataPath).then(value => JSON.parse(value.toString("utf8"))).catch(error => {
        if (error.code === "ENOENT")
            return undefined;
        throw error;
    });
    const keyPath = join(directory, keyName);
    const key = await readRegularFile(keyPath, 32).catch(error => {
        if (error.code === "ENOENT")
            return undefined;
        throw error;
    });
    if (key && key.length !== 32)
        throw new Error("Dashboard service authentication is invalid.");
    const rememberedPath = join(directory, rememberedBrowserFile);
    const remembered = await readRegularFile(rememberedPath, 128).catch(error => {
        if (error.code === "ENOENT")
            return undefined;
        throw error;
    });
    await assertDashboardServiceStopped(directory);
    if (process.platform !== "win32") {
        const socketInfo = await lstat(endpoint).catch(error => {
            if (error.code === "ENOENT")
                return undefined;
            throw error;
        });
        if (socketInfo) {
            if (!socketInfo.isSocket() || socketInfo.uid !== process.getuid?.())
                throw new Error("Dashboard service endpoint is not owned by this user.");
            await rm(endpoint, { force: true });
        }
    }
    if (metadata)
        await rm(metadataPath, { force: true });
    if (key)
        await rm(keyPath, { force: true });
    if (remembered)
        await rm(rememberedPath, { force: true });
}
