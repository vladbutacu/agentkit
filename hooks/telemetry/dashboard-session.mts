import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { lstatSync, readFileSync, unlinkSync, type Stats } from "node:fs";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { writeControlRecord } from "../runtime/control-record.mts";
import { rememberedBrowserFile } from "./service-transport.mts";

type ReadBody = (request: IncomingMessage) => Promise<unknown>;
type Reply = { status: number; body: Record<string, unknown> };
type Bearer = { expiresAt: number; remembered: boolean };

const maxCredentials = 256;
const tokenPattern = /^[a-f0-9]{64}$/;
const newToken = () => randomBytes(32).toString("hex");
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const localOnly: Reply = { status: 403, body: { error: "This request must come from the local dashboard." } };
const shortcutRequired: Reply = { status: 403, body: { error: "Open the dashboard using its launch link." } };
const invalidLaunch: Reply = { status: 401, body: { error: "This launch link has expired. Open the dashboard again." } };
const invalidTrust: Reply = { status: 401, body: { error: "This browser is no longer trusted. Open Control from its shortcut." } };
const unavailable: Reply = { status: 409, body: { error: "Remembered browser access is unavailable." } };

function privateOwner(info: Stats): boolean {
  return process.platform === "win32" || (info.uid === process.getuid?.() && (info.mode & 0o077) === 0);
}

function trustPath(directory: string): string {
  const info = lstatSync(directory);
  if (!info.isDirectory() || !privateOwner(info)) throw new Error("Browser trust directory is not private.");
  return join(directory, rememberedBrowserFile);
}

function rememberedDigest(path: string): string | undefined {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isFile() || !privateOwner(info) || info.size > 128) throw new Error("Browser trust state is invalid.");
  const data: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!data || typeof data !== "object" || !("digest" in data) ||
      typeof data.digest !== "string" || !tokenPattern.test(data.digest)) throw new Error("Browser trust state is invalid.");
  return data.digest;
}

function requestCredential(body: unknown): string | undefined {
  if (!body || typeof body !== "object" || Object.keys(body).length !== 1 || !("credential" in body)) return;
  if (typeof body.credential === "string" && tokenPattern.test(body.credential)) return body.credential;
}

export function createDashboardSessions(persistent: boolean, directory: string | undefined, now: () => number) {
  const legacyToken = newToken();
  const launch = new Map<string, number>();
  const bearers = new Map<string, Bearer>();

  function createLaunchCredential(): string {
    if (!persistent) throw new Error("Dashboard launch credentials are available only in service mode.");
    const currentTime = now();
    for (const [credential, expiry] of launch) if (expiry <= currentTime) launch.delete(credential);
    const credential = newToken();
    if (launch.size >= maxCredentials) launch.delete(launch.keys().next().value!);
    launch.set(credential, currentTime + 60_000);
    return credential;
  }

  function issueBearer(remembered: boolean): Reply {
    const currentTime = now();
    for (const [token, session] of bearers) if (session.expiresAt <= currentTime) bearers.delete(token);
    const token = newToken();
    if (bearers.size >= maxCredentials) bearers.delete(bearers.keys().next().value!);
    bearers.set(token, { expiresAt: currentTime + 12 * 60 * 60_000, remembered });
    return { status: 200, body: { token } };
  }

  function revokeRememberedBearers(keep?: string): void {
    for (const [token, session] of bearers) if (session.remembered && token !== keep) bearers.delete(token);
  }

  async function authorize(request: IncomingMessage, path: string, origin: string, readBody: ReadBody): Promise<Reply | undefined> {
    if (!persistent) return request.headers.authorization === `Bearer ${legacyToken}` ? undefined : shortcutRequired;
    const method = request.method;
    const local = request.headers.origin === origin;
    if (method === "POST" && path === "/api/session/exchange") {
      if (!local) return localOnly;
      const credential = requestCredential(await readBody(request));
      if (!credential) return invalidLaunch;
      const expiry = launch.get(credential);
      launch.delete(credential);
      return expiry !== undefined && expiry > now() ? issueBearer(false) : invalidLaunch;
    }
    if (method === "POST" && path === "/api/session/resume") {
      if (!local) return localOnly;
      if (!directory) return unavailable;
      const credential = requestCredential(await readBody(request));
      if (!credential) return invalidTrust;
      try {
        const saved = rememberedDigest(trustPath(directory));
        if (!saved || !timingSafeEqual(Buffer.from(saved, "hex"), Buffer.from(digest(credential), "hex"))) return invalidTrust;
        return issueBearer(true);
      } catch {
        return unavailable;
      }
    }

    const token = request.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const session = token && bearers.get(token);
    if (!session || session.expiresAt <= now()) return shortcutRequired;
    if (path !== "/api/session/remember" || (method !== "GET" && method !== "POST" && method !== "DELETE")) return;
    if (method !== "GET" && !local) return localOnly;
    if (!directory) return unavailable;
    try {
      const file = trustPath(directory);
      const saved = rememberedDigest(file);
      if (method === "GET") return { status: 200, body: { remembered: Boolean(saved) } };
      if (method === "DELETE") {
        if (saved) unlinkSync(file);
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
