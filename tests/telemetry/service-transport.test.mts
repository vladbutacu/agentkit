import assert from "node:assert/strict";
import { createCipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { EventEmitter } from "node:events";
import net, { createConnection, createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import type * as Transport from "../../hooks/telemetry/service-transport.mts";

// The authored source and the compiled copy the installer loads are separate files, so both run every check.
const copies = [
  ["authored", "../../hooks/telemetry/service-transport.mts"], ["compiled", "../../.typescript-build/hooks/telemetry/service-transport.mjs"],
] as const;

const posix = process.platform !== "win32";
const skipWindows = posix ? false : "Unix sockets, modes and ownership do not exist on Windows";
const launch = (port: number) => `http://127.0.0.1:${port}/#launch-${"a".repeat(64)}`;
const challengeLine = (challenge = "c".repeat(64)) => `${JSON.stringify({ challenge })}\n`;

for (const [label, specifier] of copies) {
const { assertDashboardServiceStopped, dashboardInstallationStateDirectory, dashboardServiceDirectory, removeDashboardServiceState, requestServiceOpen, startServiceTransport } =
  await import(specifier) as typeof Transport;

function folder(t: TestContext, name = "agentkit transport ") {
  const directory = mkdtempSync(join(tmpdir(), name));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** The endpoint the transport derives for a folder, computed independently of its code. */
function endpointOf(directory: string): string {
  const stable = resolve(directory);
  const identity = createHash("sha256").update(`${process.platform}:${stable}`).digest("hex").slice(0, 32);
  if (!posix) return `\\\\.\\pipe\\agentkit-dashboard-${identity}`;
  const path = join(stable, "dashboard-service.sock");
  return Buffer.byteLength(path) < 100 ? path : join("/tmp", `agentkit-dashboard-${identity}.sock`);
}

function privateFolder(t: TestContext) {
  const directory = folder(t);
  if (posix) chmodSync(directory, 0o700);
  t.after(() => { if (posix) rmSync(endpointOf(directory), { force: true }); });
  return directory;
}

function lines(socket: Socket, onLine: (line: string) => void) {
  let data = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    data += chunk;
    for (let end = data.indexOf("\n"); end >= 0; end = data.indexOf("\n")) {
      const line = data.slice(0, end);
      data = data.slice(end + 1);
      onLine(line);
    }
  });
}

function proof(key: Buffer, challenge: string) {
  return createHmac("sha256", key).update(`client:${challenge}`).digest("hex");
}

function seal(key: Buffer, challenge: string, value: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(challenge));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { nonce: nonce.toString("hex"), ciphertext: ciphertext.toString("hex"), tag: cipher.getAuthTag().toString("hex") };
}

/** Resolves when the peer closes or destroys the connection. */
const closed = (socket: Socket) => new Promise<void>((resolveClosed) => { socket.once("close", () => resolveClosed()); });
const listening = (server: Server, endpoint: string) => new Promise<void>((resolveListen) => { server.listen(endpoint, resolveListen); });
const shut = (server: Server) => new Promise<void>((done) => { server.close(() => done()); });

/** Leaves a socket file behind with nobody listening on it, as a crashed service does. */
async function staleSocket(endpoint: string) {
  const leftover = createServer();
  await listening(leftover, endpoint);
  renameSync(endpoint, `${endpoint}.moved`);
  await shut(leftover);
  renameSync(`${endpoint}.moved`, endpoint);
}

/** A transport the test talks to with a raw socket. */
async function transport(t: TestContext, openDashboard: () => Promise<string> = async () => launch(1)) {
  const directory = privateFolder(t);
  const service = await startServiceTransport({ stateDirectory: directory, openDashboard });
  t.after(() => service.close().catch(() => undefined));
  await service.publish(1);
  const key = await fsPromises.readFile(join(directory, "dashboard-service.key"));
  const connect = () => new Promise<{ socket: Socket; challenge: string }>((resolveConnect, reject) => {
    const socket = createConnection(endpointOf(directory));
    socket.once("error", reject);
    lines(socket, (line) => {
      if (line.includes("challenge")) resolveConnect({ socket, challenge: (JSON.parse(line) as { challenge: string }).challenge });
    });
  });
  return { directory, service, key, connect };
}

/** A hand-written service: the folder holds a real key and record, the server says whatever the test wants. */
async function fakeService(t: TestContext, onConnection: (socket: Socket, key: Buffer) => void, record: Record<string, unknown> = {}) {
  const directory = privateFolder(t);
  const key = randomBytes(32);
  writeFileSync(join(directory, "dashboard-service.key"), key, { mode: 0o600 });
  const endpoint = endpointOf(directory);
  writeFileSync(join(directory, "dashboard-service.json"), JSON.stringify({ pid: process.pid, port: 7, instance: "i".repeat(32), endpoint, ...record }));
  const sockets = new Set<Socket>();
  const server = createServer((socket) => { sockets.add(socket); socket.on("error", () => undefined); onConnection(socket, key); });
  await listening(server, endpoint);
  t.after(async () => { for (const socket of sockets) socket.destroy(); await shut(server); });
  return { directory, key };
}

test(`${label}: default folders follow the state home, and Windows keeps the service under local app data`, () => {
  assert.equal(dashboardInstallationStateDirectory({ XDG_STATE_HOME: "/x/state" }), join(resolve("/x/state"), "agentkit"));
  assert.match(dashboardInstallationStateDirectory({}), /agentkit$/);
  if (posix) assert.equal(dashboardServiceDirectory({ XDG_STATE_HOME: "/x/state" }), join(resolve("/x/state"), "agentkit", "dashboard-service"));
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { value: "win32" });
  try {
    const withApp = dashboardServiceDirectory({ XDG_STATE_HOME: "/x/state", LOCALAPPDATA: "/app" });
    assert.match(withApp, /app[\\/]Agentkit[\\/]dashboard-service[\\/][a-f0-9]{16}$/);
    assert.match(dashboardServiceDirectory({ XDG_STATE_HOME: "/x/state" }), /AppData[\\/]Local[\\/]Agentkit[\\/]dashboard-service[\\/][a-f0-9]{16}$/);
    assert.notEqual(withApp, dashboardServiceDirectory({ XDG_STATE_HOME: "/y/state", LOCALAPPDATA: "/app" }));
  } finally { Object.defineProperty(process, "platform", platform); }
});

test(`${label}: the transport answers only a client that proves it holds the key`, async (t) => {
  let opened = 0;
  const { connect, key } = await transport(t, async () => { opened++; return launch(1); });
  const good = await connect();
  const reply = new Promise<string>((resolveReply) => lines(good.socket, (line) => { if (!line.includes("challenge")) resolveReply(line); }));
  good.socket.write(`${JSON.stringify({ proof: proof(key, good.challenge) })}\n`);
  assert.match(await reply, /ciphertext/);
  assert.equal(opened, 1);

  const bad: Array<[string, (challenge: string) => string]> = [
    ["not json", () => "{nope"], ["a non-object", () => "5"], ["null", () => "null"], ["no proof", () => "{}"],
    ["a proof of the wrong type", () => JSON.stringify({ proof: 1 })], ["a short proof", () => JSON.stringify({ proof: "ab" })],
    ["an uppercase proof", (c) => JSON.stringify({ proof: proof(key, c).toUpperCase() })],
    ["a proof from another key", (c) => JSON.stringify({ proof: proof(randomBytes(32), c) })],
    ["a proof for another challenge", () => JSON.stringify({ proof: proof(key, "other") })],
  ];
  for (const [name, body] of bad) {
    const { socket, challenge } = await connect();
    const done = closed(socket);
    socket.write(`${body(challenge)}\n`);
    await done;
    assert.equal(opened, 1, name);
  }
});

test(`${label}: the transport drops a client that sends an oversized line or whose launch fails`, async (t) => {
  let fail = false;
  const { connect, key } = await transport(t, async () => { if (fail) throw new Error("no"); return launch(1); });
  const large = await connect();
  const largeClosed = closed(large.socket);
  large.socket.write("x".repeat(4096));
  await largeClosed;

  fail = true;
  const failing = await connect();
  const failingClosed = closed(failing.socket);
  failing.socket.write(`${JSON.stringify({ proof: proof(key, failing.challenge) })}\n`);
  await failingClosed;
});

test(`${label}: a client that never answers is dropped after the timeout`, { timeout: 20_000 }, async (t) => {
  const { connect } = await transport(t);
  const { socket } = await connect();
  await closed(socket);
});

test(`${label}: a second transport for the same folder is refused while the first one lives`, async (t) => {
  const { directory } = await transport(t);
  await assert.rejects(startServiceTransport({ stateDirectory: directory, openDashboard: async () => launch(1) }), /already running/);
});

test(`${label}: a folder that is not private to this user is refused`, { skip: skipWindows }, async (t) => {
  const root = folder(t);
  const real = join(root, "real");
  mkdirSync(real);
  symlinkSync(real, join(root, "link"));
  await assert.rejects(startServiceTransport({ stateDirectory: join(root, "link"), openDashboard: async () => launch(1) }), /not private/);
  writeFileSync(join(root, "file"), "");
  await assert.rejects(startServiceTransport({ stateDirectory: join(root, "file"), openDashboard: async () => launch(1) }));
});

test(`${label}: a damaged or foreign key file stops the transport`, { skip: skipWindows }, async (t) => {
  const short = privateFolder(t);
  writeFileSync(join(short, "dashboard-service.key"), randomBytes(8));
  await assert.rejects(startServiceTransport({ stateDirectory: short, openDashboard: async () => launch(1) }), /invalid/);
  const linked = privateFolder(t);
  writeFileSync(join(linked, "real.key"), randomBytes(32));
  symlinkSync(join(linked, "real.key"), join(linked, "dashboard-service.key"));
  await assert.rejects(startServiceTransport({ stateDirectory: linked, openDashboard: async () => launch(1) }), /invalid/);
});

test(`${label}: a key that appears while the transport creates one is reused, and other write errors surface`, { skip: skipWindows }, async (t) => {
  const open = fsPromises.open;
  const plant = (path: string, bytes: Buffer) => {
    t.mock.restoreAll();
    t.mock.method(fsPromises, "open", async (...args: Parameters<typeof open>) => {
      if (args[0] === path && args[1] === "wx") {
        writeFileSync(path, bytes, { mode: 0o600 });
        throw Object.assign(new Error("exists"), { code: "EEXIST" });
      }
      return open(...args);
    });
    syncBuiltinESMExports();
  };
  const raced = privateFolder(t);
  const planted = randomBytes(32);
  plant(join(raced, "dashboard-service.key"), planted);
  const service = await startServiceTransport({ stateDirectory: raced, openDashboard: async () => launch(1) });
  await service.close();
  assert.deepEqual(await fsPromises.readFile(join(raced, "dashboard-service.key")), planted);

  const shortRace = privateFolder(t);
  plant(join(shortRace, "dashboard-service.key"), randomBytes(4));
  await assert.rejects(startServiceTransport({ stateDirectory: shortRace, openDashboard: async () => launch(1) }), /invalid/);

  const denied = privateFolder(t);
  t.mock.restoreAll();
  t.mock.method(fsPromises, "open", async (...args: Parameters<typeof open>) => {
    if (args[1] === "wx") throw Object.assign(new Error("denied"), { code: "EACCES" });
    return open(...args);
  });
  syncBuiltinESMExports();
  await assert.rejects(startServiceTransport({ stateDirectory: denied, openDashboard: async () => launch(1) }), /denied/);
  t.mock.restoreAll();
  syncBuiltinESMExports();
});

test(`${label}: a stale socket left by a crashed service is replaced, and anything else on the endpoint is refused`, { skip: skipWindows }, async (t) => {
  const stale = privateFolder(t);
  await staleSocket(endpointOf(stale));
  const service = await startServiceTransport({ stateDirectory: stale, openDashboard: async () => launch(1) });
  await service.close();

  const file = privateFolder(t);
  writeFileSync(endpointOf(file), "not a socket");
  await assert.rejects(startServiceTransport({ stateDirectory: file, openDashboard: async () => launch(1) }), /endpoint is already in use/);

  const unknown = privateFolder(t);
  const guarded = createServer();
  await listening(guarded, endpointOf(unknown));
  chmodSync(endpointOf(unknown), 0o000);
  try {
    // A socket this user cannot open is neither live nor provably stale.
    await assert.rejects(startServiceTransport({ stateDirectory: unknown, openDashboard: async () => launch(1) }),
      /could not be verified as stale|already running/);
  } finally { await shut(guarded); }
});

test(`${label}: recovery stops when the socket is replaced between the check and the removal`, { skip: skipWindows }, async (t) => {
  const directory = privateFolder(t);
  const endpoint = endpointOf(directory);
  await staleSocket(endpoint);
  const stat = fsPromises.stat;
  let seen = 0;
  t.mock.method(fsPromises, "stat", async (...args: Parameters<typeof stat>) => {
    const real = await stat(...args);
    if (args[0] !== endpoint || ++seen !== 2) return real;
    return Object.assign(Object.create(Object.getPrototypeOf(real)), real, { ino: Number(real!.ino) + 1 });
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(startServiceTransport({ stateDirectory: directory, openDashboard: async () => launch(1) }), /changed during recovery/);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test(`${label}: closing removes only the record and endpoint this instance published`, { skip: skipWindows }, async (t) => {
  const first = privateFolder(t);
  const service = await startServiceTransport({ stateDirectory: first, openDashboard: async () => launch(1) });
  await service.publish(1);
  await service.close();
  await assert.rejects(fsPromises.stat(join(first, "dashboard-service.json")), { code: "ENOENT" });
  await assert.rejects(fsPromises.stat(endpointOf(first)), { code: "ENOENT" });
  const foreign = privateFolder(t);
  const another = await startServiceTransport({ stateDirectory: foreign, openDashboard: async () => launch(1) });
  await another.publish(1, "b".repeat(32));
  await another.close();
  assert.match(await fsPromises.readFile(join(foreign, "dashboard-service.json"), "utf8"), /bbbb/);

  const second = privateFolder(t);
  const owned = await startServiceTransport({ stateDirectory: second, openDashboard: async () => launch(1) });
  await owned.publish(2);
  writeFileSync(join(second, "dashboard-service.json"), JSON.stringify({ pid: 1, port: 2, instance: "other", endpoint: endpointOf(second) }));
  await owned.close();
  assert.match(await fsPromises.readFile(join(second, "dashboard-service.json"), "utf8"), /other/);

  // The listener unlinks its own path on close; a path that still names the same socket afterwards is removed too.
  const third = privateFolder(t);
  const stat = fsPromises.stat;
  let remembered: Awaited<ReturnType<typeof stat>> | undefined;
  t.mock.method(fsPromises, "stat", async (...args: Parameters<typeof stat>) => {
    if (args[0] !== endpointOf(third)) return stat(...args);
    remembered ??= await stat(...args);
    return remembered;
  });
  syncBuiltinESMExports();
  try {
    const last = await startServiceTransport({ stateDirectory: third, openDashboard: async () => launch(1) });
    await last.close();
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  await assert.rejects(fsPromises.lstat(endpointOf(third)), { code: "ENOENT" });
});

test(`${label}: requesting a launch fails closed on missing, damaged or foreign service state`, async (t) => {
  await assert.rejects(requestServiceOpen(folder(t)));
  const short = privateFolder(t);
  writeFileSync(join(short, "dashboard-service.key"), randomBytes(8));
  await assert.rejects(requestServiceOpen(short), /unavailable|invalid/);
  const bad: Array<Record<string, unknown>> = [{ pid: "x" }, { port: 1.5 }, { endpoint: 5 }, { instance: 5 }, { endpoint: "/elsewhere.sock" }];
  for (const record of bad) {
    const { directory } = await fakeService(t, () => undefined, record);
    await assert.rejects(requestServiceOpen(directory), /unavailable/, JSON.stringify(record));
  }
  const empty = privateFolder(t);
  writeFileSync(join(empty, "dashboard-service.key"), randomBytes(32));
  writeFileSync(join(empty, "dashboard-service.json"), "null");
  await assert.rejects(requestServiceOpen(empty));
});

test(`${label}: requesting a launch rejects every malformed answer from the service`, async (t) => {
  const afterProof = (reply: (socket: Socket, key: Buffer) => string | undefined) => (socket: Socket, key: Buffer) => {
    socket.write(challengeLine());
    lines(socket, () => { const text = reply(socket, key); if (text !== undefined) socket.write(text); });
  };
  const sealed = (key: Buffer, challenge: string, url: string) => `${JSON.stringify(seal(key, challenge, url))}\n`;
  const answers: Array<[string, RegExp, (socket: Socket, key: Buffer) => void]> = [
    ["a challenge that is not JSON", /unavailable/, (socket) => { socket.write("{nope\n"); }],
    ["a challenge of the wrong shape", /unavailable/, (socket) => { socket.write(challengeLine("short")); }],
    ["a challenge of the wrong type", /unavailable/, (socket) => { socket.write(`${JSON.stringify({ challenge: 4 })}\n`); }],
    ["a reply that is not JSON", /unavailable/, afterProof(() => "{nope\n")],
    ["a reply sealed with another key", /authentication failed/, afterProof(() => sealed(randomBytes(32), "c".repeat(64), launch(7)))],
    ["a reply sealed for another challenge", /authentication failed/, afterProof((_s, key) => sealed(key, "d".repeat(64), launch(7)))],
    ["a reply with the fields missing", /authentication failed/, afterProof(() => "{}\n")],
    ["a launch address on another port", /authentication failed/, afterProof((_s, key) => sealed(key, "c".repeat(64), launch(8)))],
    ["a launch address on another host", /authentication failed/,
      afterProof((_s, key) => sealed(key, "c".repeat(64), `http://example.invalid:7/#launch-${"a".repeat(64)}`))],
    ["a service that hangs up after the challenge", /unavailable/, afterProof((socket) => { socket.destroy(); return undefined; })],
    ["a reply longer than a message may be", /invalid|unavailable/, afterProof(() => "x".repeat(4096))],
    ["a service that hangs up at once", /unavailable/, (socket) => { socket.destroy(); }],
  ];
  for (const [name, message, behave] of answers) {
    const { directory } = await fakeService(t, behave);
    await assert.rejects(requestServiceOpen(directory), message, name);
  }
});

test(`${label}: a service that never answers makes the request give up`, { timeout: 20_000 }, async (t) => {
  const { directory } = await fakeService(t, () => undefined);
  await assert.rejects(requestServiceOpen(directory), /unavailable/);
});

test(`${label}: a recorded endpoint nobody listens on is unavailable`, { skip: skipWindows }, async (t) => {
  const directory = privateFolder(t);
  writeFileSync(join(directory, "dashboard-service.key"), randomBytes(32));
  writeFileSync(join(directory, "dashboard-service.json"), JSON.stringify({ pid: 1, port: 7, instance: "i".repeat(32), endpoint: endpointOf(directory) }));
  await assert.rejects(requestServiceOpen(directory), /unavailable/);
});

test(`${label}: a long state path puts the endpoint in the shared temporary folder`, { skip: skipWindows }, async (t) => {
  const directory = join(folder(t), "a".repeat(60), "b".repeat(60));
  mkdirSync(directory, { recursive: true });
  chmodSync(directory, 0o700);
  t.after(() => rmSync(endpointOf(directory), { force: true }));
  assert.match(endpointOf(directory), /^\/tmp\/agentkit-dashboard-[a-f0-9]{32}\.sock$/);
  const service = await startServiceTransport({ stateDirectory: directory, openDashboard: async () => launch(9) });
  await service.publish(9);
  assert.equal(await requestServiceOpen(directory), launch(9));
  await service.close();
});

test(`${label}: stopped checks accept an absent or idle service and refuse anything alive or unverifiable`, { skip: skipWindows }, async (t) => {
  await assertDashboardServiceStopped(join(folder(t), "absent"));
  const idle = privateFolder(t);
  await assertDashboardServiceStopped(idle);
  const file = join(folder(t), "file");
  writeFileSync(file, "");
  await assert.rejects(assertDashboardServiceStopped(file), /not owned/);
  const link = join(folder(t), "link");
  symlinkSync(idle, link);
  await assert.rejects(assertDashboardServiceStopped(link), /not owned/);

  const live = await transport(t);
  await assert.rejects(assertDashboardServiceStopped(live.directory), /still running/);

  const unknown = privateFolder(t);
  const guarded = createServer();
  await listening(guarded, endpointOf(unknown));
  chmodSync(endpointOf(unknown), 0o000);
  try { await assert.rejects(assertDashboardServiceStopped(unknown), /could not be verified/); }
  finally { await shut(guarded); }
});

test(`${label}: stopped checks read the ownership record before trusting it`, { skip: skipWindows }, async (t) => {
  const record = { pid: 99999999, port: 7, instance: "a".repeat(32) };
  const write = (directory: string, value: unknown) => writeFileSync(join(directory, "dashboard-service.json"), JSON.stringify(value));
  const invalid: Array<Record<string, unknown>> = [{ ...record, pid: 0 }, { ...record, pid: 1.5 }, { ...record, port: 0 }, { ...record, port: 70_000 },
    { ...record, instance: "short" }, { ...record, endpoint: "/elsewhere" }];
  for (const change of invalid) {
    const directory = privateFolder(t);
    write(directory, { endpoint: endpointOf(directory), ...change });
    await assert.rejects(assertDashboardServiceStopped(directory), /ownership record is invalid/, JSON.stringify(change));
  }
  const dead = privateFolder(t);
  write(dead, { ...record, endpoint: endpointOf(dead) });
  await assertDashboardServiceStopped(dead);
  const alive = privateFolder(t);
  write(alive, { ...record, pid: process.pid, endpoint: endpointOf(alive) });
  await assert.rejects(assertDashboardServiceStopped(alive), /still running/);
  const broken = privateFolder(t);
  writeFileSync(join(broken, "dashboard-service.json"), "{nope");
  await assert.rejects(assertDashboardServiceStopped(broken), SyntaxError);
});

test(`${label}: removing service state deletes only what the service owns`, { skip: skipWindows }, async (t) => {
  await removeDashboardServiceState(join(folder(t), "absent"));
  const file = join(folder(t), "file");
  writeFileSync(file, "");
  await assert.rejects(removeDashboardServiceState(file), /not owned/);

  const damaged = privateFolder(t);
  writeFileSync(join(damaged, "dashboard-service.key"), randomBytes(5));
  await assert.rejects(removeDashboardServiceState(damaged), /authentication is invalid/);

  const full = privateFolder(t);
  writeFileSync(join(full, "dashboard-service.key"), randomBytes(32));
  writeFileSync(join(full, "dashboard-service.json"), JSON.stringify({ pid: 99999999, port: 7, instance: "a".repeat(32), endpoint: endpointOf(full) }));
  writeFileSync(join(full, "browser-trust.json"), "{}");
  writeFileSync(join(full, "keep.txt"), "keep");
  await staleSocket(endpointOf(full));
  await removeDashboardServiceState(full);
  for (const name of ["dashboard-service.key", "dashboard-service.json", "browser-trust.json"]) {
    await assert.rejects(fsPromises.stat(join(full, name)), { code: "ENOENT" });
  }
  await assert.rejects(fsPromises.stat(endpointOf(full)), { code: "ENOENT" });
  assert.equal(await fsPromises.readFile(join(full, "keep.txt"), "utf8"), "keep");

  await removeDashboardServiceState(privateFolder(t));
  const live = await transport(t);
  await assert.rejects(removeDashboardServiceState(live.directory), /still running/);
});

test(`${label}: a file on the endpoint stops removal instead of being deleted`, { skip: skipWindows }, async (t) => {
  const directory = privateFolder(t);
  writeFileSync(endpointOf(directory), "not a socket");
  await assert.rejects(removeDashboardServiceState(directory));
  assert.equal(await fsPromises.readFile(endpointOf(directory), "utf8"), "not a socket");
});

test(`${label}: a broken record or an oversized remembered-browser file stops removal`, { skip: skipWindows }, async (t) => {
  const brokenRecord = privateFolder(t);
  writeFileSync(join(brokenRecord, "dashboard-service.json"), "{nope");
  await assert.rejects(removeDashboardServiceState(brokenRecord));
  const bigTrust = privateFolder(t);
  writeFileSync(join(bigTrust, "browser-trust.json"), "x".repeat(500));
  await assert.rejects(removeDashboardServiceState(bigTrust), /invalid/);
});

test(`${label}: closing a transport twice reports the second close`, async (t) => {
  const { service } = await transport(t);
  await service.close();
  await assert.rejects(service.close());
});

test(`${label}: state paths that cannot be inspected stop the checks instead of reading as absent`, { skip: skipWindows }, async (t) => {
  const file = join(folder(t), "file");
  writeFileSync(file, "");
  await assert.rejects(assertDashboardServiceStopped(join(file, "inside")), { code: "ENOTDIR" });
  await assert.rejects(removeDashboardServiceState(join(file, "inside")), { code: "ENOTDIR" });
});

test(`${label}: removal stops on a key or remembered-browser file that is not a regular file`, { skip: skipWindows }, async (t) => {
  const key = privateFolder(t);
  writeFileSync(join(key, "real"), randomBytes(32));
  symlinkSync(join(key, "real"), join(key, "dashboard-service.key"));
  await assert.rejects(removeDashboardServiceState(key), /invalid/);
  const trust = privateFolder(t);
  writeFileSync(join(trust, "real"), "{}");
  symlinkSync(join(trust, "real"), join(trust, "browser-trust.json"));
  await assert.rejects(removeDashboardServiceState(trust), /invalid/);
});

test(`${label}: removal stops on a read error that appears after the stopped check passed`, { skip: skipWindows }, async (t) => {
  const lstat = fsPromises.lstat;
  const failNth = async (nth: number, target: string, run: () => Promise<unknown>) => {
    let seen = 0;
    t.mock.method(fsPromises, "lstat", async (...args: Parameters<typeof lstat>) => {
      if (args[0] === target && ++seen === nth) throw Object.assign(new Error("disk"), { code: "EIO" });
      return lstat(...args);
    });
    syncBuiltinESMExports();
    try { await assert.rejects(run(), { code: "EIO" }); } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  };
  const record = privateFolder(t);
  writeFileSync(join(record, "dashboard-service.json"), JSON.stringify({ pid: 99999999, port: 7, instance: "a".repeat(32), endpoint: endpointOf(record) }));
  await failNth(2, join(record, "dashboard-service.json"), () => removeDashboardServiceState(record));
  const socket = privateFolder(t);
  await failNth(1, endpointOf(socket), async () => {
    await staleSocket(endpointOf(socket));
    await removeDashboardServiceState(socket);
  });
});

test(`${label}: an endpoint that vanishes during recovery is reported, not retried`, { skip: skipWindows }, async (t) => {
  const directory = privateFolder(t);
  const endpoint = endpointOf(directory);
  await staleSocket(endpoint);
  const stat = fsPromises.stat;
  t.mock.method(fsPromises, "stat", async (...args: Parameters<typeof stat>) => {
    if (args[0] === endpoint) throw Object.assign(new Error("gone"), { code: "ENOENT" });
    return stat(...args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(startServiceTransport({ stateDirectory: directory, openDashboard: async () => launch(1) }), /endpoint is already in use/);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test(`${label}: a service that neither accepts nor refuses a probe reads as unverifiable`, { skip: skipWindows }, async (t) => {
  const directory = privateFolder(t);
  const sockets: Array<{ destroy: () => void; once: () => void }> = [];
  t.mock.method(net, "createConnection", () => {
    const fake = { destroy() {}, once() {} };
    sockets.push(fake);
    return fake;
  });
  syncBuiltinESMExports();
  try { await assert.rejects(assertDashboardServiceStopped(directory), /could not be verified/); }
  finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.equal(sockets.length, 1);
});

test(`${label}: a probe error without a code reads as unverifiable`, { skip: skipWindows }, async (t) => {
  const directory = privateFolder(t);
  t.mock.method(net, "createConnection", () => {
    const fake = new EventEmitter();
    queueMicrotask(() => fake.emit("error", new Error("odd")));
    return Object.assign(fake, { destroy() {} });
  });
  syncBuiltinESMExports();
  try { await assert.rejects(assertDashboardServiceStopped(directory), /could not be verified/); }
  finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});


test(`${label}: a service recorded for another platform is not trusted`, { skip: skipWindows }, async (t) => {
  const directory = privateFolder(t);
  writeFileSync(join(directory, "dashboard-service.key"), randomBytes(32));
  writeFileSync(join(directory, "dashboard-service.json"), JSON.stringify({ pid: 1, port: 7, instance: "i".repeat(32), endpoint: endpointOf(directory) }));
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { value: "win32" });
  try { await assert.rejects(requestServiceOpen(directory), /unavailable/); }
  finally { Object.defineProperty(process, "platform", platform); }
});

test(`${label}: recovery notices an endpoint that disappears between the two checks`, { skip: skipWindows }, async (t) => {
  const directory = privateFolder(t);
  const endpoint = endpointOf(directory);
  await staleSocket(endpoint);
  const stat = fsPromises.stat;
  let seen = 0;
  t.mock.method(fsPromises, "stat", async (...args: Parameters<typeof stat>) => {
    if (args[0] === endpoint && ++seen === 2) throw Object.assign(new Error("gone"), { code: "ENOENT" });
    return stat(...args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(startServiceTransport({ stateDirectory: directory, openDashboard: async () => launch(1) }), /changed during recovery/);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test(`${label}: a socket owned by another user is left alone`, { skip: skipWindows }, async (t) => {
  const realUid = process.getuid!();
  let calls = 0;
  let foreignAt = Infinity;
  t.mock.method(process as unknown as { getuid: () => number }, "getuid", () => (++calls === foreignAt ? realUid + 1 : realUid));
  const first = privateFolder(t);
  const second = privateFolder(t);
  await staleSocket(endpointOf(first));
  await staleSocket(endpointOf(second));
  calls = 0;
  await removeDashboardServiceState(first);
  // The ownership check on the socket is the last user-id read of a removal that finds one.
  foreignAt = calls;
  calls = 0;
  await assert.rejects(removeDashboardServiceState(second), /endpoint is not owned/);
  await fsPromises.stat(endpointOf(second));
});
}
