import { createRequire as requireForBundle } from "node:module"; const require = requireForBundle(import.meta.url);

// .typescript-build/hooks/telemetry/dashboard-session.mjs
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { lstatSync as lstatSync2, readFileSync, unlinkSync } from "node:fs";
import { join as join2 } from "node:path";

// .typescript-build/hooks/runtime/control-record.mjs
import { lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
function writeControlRecord(file, value) {
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing && !existing.isFile())
    throw new Error("Cannot replace non-file Control state.");
  const directory = dirname(file);
  mkdirSync(directory, { recursive: true, mode: 448 });
  const stage = mkdtempSync(join(directory, ".control-"));
  try {
    const temporary = join(stage, "state.json");
    writeFileSync(temporary, JSON.stringify(value) + "\n", { flag: "wx", mode: 384 });
    renameSync(temporary, file);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

// .typescript-build/hooks/telemetry/dashboard-session.mjs
import { rememberedBrowserFile } from "./service-transport.mjs";
var maxCredentials = 256;
var tokenPattern = /^[a-f0-9]{64}$/;
var newToken = () => randomBytes(32).toString("hex");
var digest = (token) => createHash("sha256").update(token).digest("hex");
var localOnly = { status: 403, body: { error: "This request must come from the local dashboard." } };
var shortcutRequired = { status: 403, body: { error: "Open the dashboard using its launch link." } };
var invalidLaunch = { status: 401, body: { error: "This launch link has expired. Open the dashboard again." } };
var invalidTrust = { status: 401, body: { error: "This browser is no longer trusted. Open Control from its shortcut." } };
var unavailable = { status: 409, body: { error: "Remembered browser access is unavailable." } };
function privateOwner(info) {
  return process.platform === "win32" || info.uid === process.getuid?.() && (info.mode & 63) === 0;
}
function trustPath(directory) {
  const info = lstatSync2(directory);
  if (!info.isDirectory() || !privateOwner(info))
    throw new Error("Browser trust directory is not private.");
  return join2(directory, rememberedBrowserFile);
}
function rememberedDigest(path) {
  const info = lstatSync2(path, { throwIfNoEntry: false });
  if (!info)
    return;
  if (!info.isFile() || !privateOwner(info) || info.size > 128)
    throw new Error("Browser trust state is invalid.");
  const data = JSON.parse(readFileSync(path, "utf8"));
  if (!data || typeof data !== "object" || !("digest" in data) || typeof data.digest !== "string" || !tokenPattern.test(data.digest))
    throw new Error("Browser trust state is invalid.");
  return data.digest;
}
function requestCredential(body) {
  if (!body || typeof body !== "object" || Object.keys(body).length !== 1 || !("credential" in body))
    return;
  if (typeof body.credential === "string" && tokenPattern.test(body.credential))
    return body.credential;
}
function createDashboardSessions(persistent, directory, now) {
  const legacyToken = newToken();
  const launch = /* @__PURE__ */ new Map();
  const bearers = /* @__PURE__ */ new Map();
  function createLaunchCredential() {
    if (!persistent)
      throw new Error("Dashboard launch credentials are available only in service mode.");
    const currentTime = now();
    for (const [credential2, expiry] of launch)
      if (expiry <= currentTime)
        launch.delete(credential2);
    const credential = newToken();
    if (launch.size >= maxCredentials)
      launch.delete(launch.keys().next().value);
    launch.set(credential, currentTime + 6e4);
    return credential;
  }
  function issueBearer(remembered) {
    const currentTime = now();
    for (const [token2, session] of bearers)
      if (session.expiresAt <= currentTime)
        bearers.delete(token2);
    const token = newToken();
    if (bearers.size >= maxCredentials)
      bearers.delete(bearers.keys().next().value);
    bearers.set(token, { expiresAt: currentTime + 12 * 60 * 6e4, remembered });
    return { status: 200, body: { token } };
  }
  function revokeRememberedBearers(keep) {
    for (const [token, session] of bearers)
      if (session.remembered && token !== keep)
        bearers.delete(token);
  }
  async function authorize(request, path, origin, readBody) {
    if (!persistent)
      return request.headers.authorization === `Bearer ${legacyToken}` ? void 0 : shortcutRequired;
    const method = request.method;
    const local = request.headers.origin === origin;
    if (method === "POST" && path === "/api/session/exchange") {
      if (!local)
        return localOnly;
      const credential = requestCredential(await readBody(request));
      if (!credential)
        return invalidLaunch;
      const expiry = launch.get(credential);
      launch.delete(credential);
      return expiry !== void 0 && expiry > now() ? issueBearer(false) : invalidLaunch;
    }
    if (method === "POST" && path === "/api/session/resume") {
      if (!local)
        return localOnly;
      if (!directory)
        return unavailable;
      const credential = requestCredential(await readBody(request));
      if (!credential)
        return invalidTrust;
      try {
        const saved = rememberedDigest(trustPath(directory));
        if (!saved || !timingSafeEqual(Buffer.from(saved, "hex"), Buffer.from(digest(credential), "hex")))
          return invalidTrust;
        return issueBearer(true);
      } catch {
        return unavailable;
      }
    }
    const token = request.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const session = token && bearers.get(token);
    if (!session || session.expiresAt <= now())
      return shortcutRequired;
    if (path !== "/api/session/remember" || method !== "GET" && method !== "POST" && method !== "DELETE")
      return;
    if (method !== "GET" && !local)
      return localOnly;
    if (!directory)
      return unavailable;
    try {
      const file = trustPath(directory);
      const saved = rememberedDigest(file);
      if (method === "GET")
        return { status: 200, body: { remembered: Boolean(saved) } };
      if (method === "DELETE") {
        if (saved)
          unlinkSync(file);
        revokeRememberedBearers();
        return issueBearer(false);
      }
      const credential = newToken();
      writeControlRecord(file, { digest: digest(credential) });
      revokeRememberedBearers(token);
      session.remembered = true;
      return { status: 200, body: { credential } };
    } catch {
      return unavailable;
    }
  }
  return { authorize, createLaunchCredential, launchFragment: () => persistent ? `launch-${createLaunchCredential()}` : legacyToken };
}
export {
  createDashboardSessions
};
