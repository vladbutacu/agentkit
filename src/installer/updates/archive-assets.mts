import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { spawnOnHost } from "../../../hooks/runtime/process.mts";
import { isRecord } from "../../../hooks/runtime/value.mts";
import { version as parseReleaseVersion } from "./releases.mts";

export type ArchiveRelease = { version: string; digest: string; size: number };

const repository = "VladButacu/agentkit";
const releases = `https://api.github.com/repos/${repository}/releases`;
const archive = "agentkit.tar.gz";
const digestPattern = /^sha256:[a-f0-9]{64}$/;
const maxArchiveSize = 32 * 1024 * 1024;
const maxTarSize = 64 * 1024 * 1024;
const assetHosts = new Set(["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"]);

function validSize(size: unknown): size is number {
  return typeof size === "number" && Number.isSafeInteger(size) && size > 0 && size <= maxArchiveSize;
}

async function fetchReleaseFile(url: URL, fetcher: typeof fetch, asset = false): Promise<Response> {
  const signal = AbortSignal.timeout(30_000);
  const headers: Record<string, string> = asset ? { "User-Agent": "Agentkit" } : {
    "User-Agent": "Agentkit", Accept: "application/vnd.github+json",
  };
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await fetcher(url, { redirect: "manual", signal, headers });
    if (response.ok) return response;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (response.status < 300 || response.status >= 400 || !location) {
      throw new Error(`GitHub returned HTTP ${response.status} while reading the Agentkit release.`);
    }
    url = new URL(location, url);
    if (!asset || url.protocol !== "https:" || url.port || url.username || url.password || !assetHosts.has(url.hostname)) {
      throw new Error("Unexpected redirect while reading the Agentkit release.");
    }
  }
  throw new Error("Too many redirects while reading the Agentkit release.");
}

async function bytes(response: Response, limit: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The Agentkit release response was empty.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return Buffer.concat(chunks, size);
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error("The Agentkit release response exceeded its size limit.");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
}

async function releaseMetadata(url: URL, fetcher: typeof fetch, expected?: string): Promise<ArchiveRelease> {
  const release: unknown = JSON.parse((await bytes(await fetchReleaseFile(url, fetcher), 2 * 1024 * 1024)).toString());
  const version = isRecord(release) && typeof release.tag_name === "string" && release.tag_name.startsWith("v")
    ? release.tag_name.slice(1) : "";
  if (!isRecord(release) || release.draft !== false || release.prerelease !== false || release.immutable !== true ||
      !parseReleaseVersion(version) || (expected !== undefined && version !== expected)) {
    throw new Error(`GitHub did not return an immutable stable Agentkit release${expected ? ` for v${expected}` : ""}.`);
  }
  const assets = Array.isArray(release.assets) ? release.assets.filter((value: unknown) => isRecord(value) && value.name === archive) : [];
  const asset: unknown = assets[0];
  if (assets.length !== 1 || !isRecord(asset) || asset.state !== "uploaded" || !validSize(asset.size) ||
      typeof asset.digest !== "string" || !digestPattern.test(asset.digest)) {
    throw new Error(`Agentkit v${version} does not have a verifiable ${archive} asset.`);
  }
  return { version, digest: asset.digest, size: asset.size };
}

export function latestArchive(fetcher: typeof fetch = fetch): Promise<ArchiveRelease> {
  return releaseMetadata(new URL(`${releases}/latest`), fetcher);
}

export async function publishedArchive(version: string, fetcher: typeof fetch = fetch): Promise<ArchiveRelease> {
  if (!parseReleaseVersion(version)) throw new Error("Invalid Agentkit release version.");
  return releaseMetadata(new URL(`${releases}/tags/v${version}`), fetcher, version);
}

function tar(directory: string, args: string[]): string {
  const result = spawnOnHost("tar", args, {
    cwd: directory, encoding: "utf8", timeout: 30_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true,
    env: { ...process.env, TAR_OPTIONS: "", LC_ALL: "C", COPYFILE_DISABLE: "1" },
  });
  if (result.error && "code" in result.error && result.error.code === "ENOENT") {
    throw new Error("Install tar before updating an extracted Agentkit archive.");
  }
  if (result.error || result.status !== 0 || result.stderr.trim()) {
    const operation = args.some((argument) => argument.startsWith("-t")) ? "list" : "extract";
    const diagnostic = result.error
      ? `spawn error ${"code" in result.error ? String(result.error.code) : "unknown"}`
      : result.stderr.trim().replace(/[\u0000-\u001f\u007f]+/g, " ")
        .replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@")
        .replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
    throw new Error(`Could not ${operation} the verified Agentkit archive (exit ${result.status ?? -1}): ${diagnostic || "tar reported an error"}.`, {
      cause: result.error,
    });
  }
  return result.stdout.replace(/\r?\n$/, "");
}

function checkTar(directory: string, file: string): void {
  const names = tar(directory, ["-tf", file]).split(/\r?\n/);
  const entries = tar(directory, ["-tvf", file]).split(/\r?\n/);
  const seen = new Set<string>();
  if (names.length !== entries.length) throw new Error("The Agentkit archive directory listing is invalid.");
  for (const [index, name] of names.entries()) {
    const relative = name.replace(/\/$/, "");
    const parts = relative.split("/");
    if (parts[0] !== "agentkit" || parts.some((part) =>
      !/^[a-zA-Z0-9._-][a-zA-Z0-9._ -]*$/.test(part) || /[. ]$/.test(part) ||
      /^(?:\.git|(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\..*)?)$/i.test(part),
    ) || seen.has(relative.toLowerCase())) {
      throw new Error("The Agentkit archive contains an unsafe or duplicate path.");
    }
    const entry = entries[index]!;
    const kind = name.endsWith("/") ? "d" : "-";
    if (entry[0] !== kind || !entry.endsWith(` ${name}`) || !/^[drwx-]+$/.test(entry.slice(0, 10)) ||
        (relative === "agentkit" && kind !== "d")) {
      throw new Error("The Agentkit archive must contain only regular files and directories.");
    }
    seen.add(relative.toLowerCase());
  }
  if (!seen.has("agentkit")) throw new Error("The Agentkit archive package root is missing.");
}

export async function stageArchive(release: ArchiveRelease, directory: string, fetcher: typeof fetch = fetch): Promise<string> {
  if (!parseReleaseVersion(release.version) || !digestPattern.test(release.digest) || !validSize(release.size)) {
    throw new Error("The Agentkit archive metadata is invalid.");
  }
  const stage = resolve(directory);
  if (!lstatSync(stage, { throwIfNoEntry: false })?.isDirectory() || readdirSync(stage).length) {
    throw new Error("The Agentkit archive needs an empty staging directory.");
  }
  const asset = new URL(`https://github.com/${repository}/releases/download/v${release.version}/${archive}`);
  const contents = await bytes(await fetchReleaseFile(asset, fetcher, true), release.size);
  if (contents.length !== release.size) throw new Error("The downloaded Agentkit archive had the wrong size.");
  if (`sha256:${createHash("sha256").update(contents).digest("hex")}` !== release.digest) {
    throw new Error("The downloaded Agentkit archive did not match its SHA-256 digest.");
  }
  const file = join(stage, "verified.tar");
  writeFileSync(file, gunzipSync(contents, { maxOutputLength: maxTarSize }), { flag: "wx", mode: 0o600 });
  const root = join(stage, "agentkit");
  let stagingError: unknown;
  try {
    checkTar(stage, file);
    tar(stage, ["--no-same-owner", "--no-same-permissions", "--no-xattrs", "--no-acls", "-xkf", file]);
    const manifest: unknown = JSON.parse(readFileSync(join(root, ".codex-plugin", "plugin.json"), "utf8"));
    if (readFileSync(join(root, ".agentkit-package"), "utf8").trim() !== "agentkit" || !isRecord(manifest) ||
        manifest.name !== "agentkit" || manifest.version !== release.version) {
      throw new Error("The archive package version did not match the Agentkit release.");
    }
    return root;
  } catch (error) {
    stagingError = error;
    throw error;
  // V8 reports an unreachable continuation after this try, because every path returns or throws.
  /* node:coverage ignore next */
  } finally {
    try {
      rmSync(file, { force: true });
    } catch (cleanupError) {
      const path = `Could not remove staged Agentkit archive ${file}`;
      if (stagingError === undefined) throw new Error(`${path}.`, { cause: cleanupError });
      const detail = (error: unknown) => error instanceof Error ? error.message : String(error);
      throw new AggregateError(
        [stagingError, cleanupError],
        `Could not stage the verified Agentkit archive: ${detail(stagingError)}. ${path}: ${detail(cleanupError)}.`,
      );
    }
  }
}
