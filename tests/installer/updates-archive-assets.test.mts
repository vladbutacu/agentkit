import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import childProcess from "node:child_process";
import fs, { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { gzipSync } from "node:zlib";
import { latestArchive, publishedArchive, stageArchive, type ArchiveRelease } from "../../src/installer/updates/archive-assets.mts";

const digest = "sha256:" + "a".repeat(64);
const asset = { name: "agentkit.tar.gz", state: "uploaded", size: 42, digest };
const published = { tag_name: "v1.2.3", immutable: true, draft: false, prerelease: false, assets: [asset] };

type Entry = { name: string; content?: string; type?: "file" | "dir" | "symlink" };

// A minimal ustar writer: it lets a test describe any archive layout, including ones `tar -c` would refuse to create.
function tarball(entries: Entry[]): Buffer {
  const blocks: Buffer[] = [];
  const octal = (value: number, width: number) => value.toString(8).padStart(width - 1, "0") + "\0";
  for (const entry of entries) {
    const header = Buffer.alloc(512);
    const body = Buffer.from(entry.content ?? "");
    const type = entry.type ?? "file";
    header.write(entry.name, 0, 100);
    header.write(octal(type === "dir" ? 0o755 : 0o644, 8), 100);
    header.write(octal(0, 8), 108);
    header.write(octal(0, 8), 116);
    header.write(octal(type === "file" ? body.length : 0, 12), 124);
    header.write(octal(0, 12), 136);
    header.write("        ", 148);
    header.write(type === "dir" ? "5" : type === "symlink" ? "2" : "0", 156);
    if (type === "symlink") header.write("target", 157, 100);
    header.write("ustar\0" + "00", 257);
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    blocks.push(header);
    if (type === "file" && body.length) blocks.push(body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

const goodEntries: Entry[] = [
  { name: "agentkit/", type: "dir" },
  { name: "agentkit/.agentkit-package", content: "agentkit\n" },
  { name: "agentkit/.codex-plugin/", type: "dir" },
  { name: "agentkit/.codex-plugin/plugin.json", content: '{"name":"agentkit","version":"1.2.3"}' },
];

function stage(t: TestContext) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "agentkit updates assets "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, "stage");
  mkdirSync(directory);
  const release = (bytes: Buffer, version = "1.2.3"): ArchiveRelease => ({
    version, size: bytes.length, digest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
  });
  const serve = (bytes: Buffer): typeof fetch => async () => new Response(new Uint8Array(bytes));
  const run = (entries: Entry[]) => {
    const bytes = tarball(entries);
    return stageArchive(release(bytes), directory, serve(bytes));
  };
  return { root, directory, release, serve, run };
}

function fakeTar(t: TestContext, root: string, script: string): void {
  const bin = join(root, "fake-bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "tar"), `#!/bin/sh\n${script}\n`);
  chmodSync(join(bin, "tar"), 0o755);
  const previous = process.env.PATH;
  process.env.PATH = [bin, previous ?? ""].join(delimiter);
  t.after(() => { process.env.PATH = previous; });
}

test("a hand-built archive with the expected layout stages and extracts", async (t) => {
  const kit = stage(t);
  const staged = await kit.run(goodEntries);
  assert.equal(staged, join(kit.directory, "agentkit"));
  assert.deepEqual(readdirSync(kit.directory).sort(), ["agentkit"]);
});

test("release metadata failures name what was wrong without reading further", async () => {
  const reply = (status: number) => async () => new Response("x", { status });
  await assert.rejects(latestArchive(reply(404)), /HTTP 404/);
  await assert.rejects(latestArchive(reply(500)), /HTTP 500/);
  await assert.rejects(latestArchive(reply(302)), /HTTP 302/);
  await assert.rejects(latestArchive(async () => new Response(null)), /empty/);
  await assert.rejects(latestArchive(async () => new Response("x".repeat(2 * 1024 * 1024 + 1))), /size limit/);
  for (const body of [[], null, { ...published, tag_name: 5 }, { ...published, tag_name: "1.2.3" }, { ...published, assets: "none" },
    { ...published, assets: [null, "x", { name: "other" }] }, { ...published, assets: [{ ...asset, size: 1.5 }] },
    { ...published, assets: [{ ...asset, size: 33 * 1024 * 1024 }] }, { ...published, assets: [{ ...asset, digest: "sha256:abc" }] }]) {
    await assert.rejects(latestArchive(async () => Response.json(body)), /immutable stable|verifiable|Agentkit/, JSON.stringify(body));
  }
  await assert.rejects(publishedArchive("not-a-version"), /Invalid Agentkit release version/);
});

test("metadata requests carry the API headers and never follow redirects", async () => {
  let seen: RequestInit | undefined;
  await latestArchive(async (_input, init) => { seen = init; return Response.json(published); });
  assert.equal(seen?.redirect, "manual");
  assert.deepEqual(seen?.headers, { "User-Agent": "Agentkit", Accept: "application/vnd.github+json" });
  await assert.rejects(latestArchive(async () => new Response(null, { status: 302, headers: { location: "https://github.com/x" } })),
    /Unexpected redirect/);
});

test("asset redirects may only reach GitHub's own HTTPS hosts and stop after three hops", async (t) => {
  const kit = stage(t);
  const bytes = tarball(goodEntries);
  const redirectTo = (location: string): typeof fetch => async () => new Response(null, { status: 302, headers: { location } });
  for (const location of [
    "http://github.com/x", "https://github.com:8443/x", "https://user@github.com/x", "https://user:pass@github.com/x",
    "https://evil.invalid/x", "https://github.com.evil.invalid/x",
  ]) {
    await assert.rejects(stageArchive(kit.release(bytes), kit.directory, redirectTo(location)), /Unexpected redirect/, location);
  }
  await assert.rejects(stageArchive(kit.release(bytes), kit.directory, async () => new Response(null, { status: 302 })), /HTTP 302/);
  await assert.rejects(stageArchive(kit.release(bytes), kit.directory, async () => new Response("no", { status: 403 })), /HTTP 403/);
  let hops = 0;
  const loop: typeof fetch = async () => {
    hops++;
    return new Response(null, { status: 302, headers: { location: "https://objects.githubusercontent.com/next" } });
  };
  await assert.rejects(stageArchive(kit.release(bytes), kit.directory, loop), /Too many redirects/);
  assert.equal(hops, 4);
  // Relative locations resolve against the asset URL and are accepted on the same host.
  let calls = 0;
  const relative: typeof fetch = async () => (calls++ === 0
    ? new Response(null, { status: 302, headers: { location: "/other/asset" } }) : new Response(new Uint8Array(bytes)));
  assert.equal(await stageArchive(kit.release(bytes), kit.directory, relative), join(kit.directory, "agentkit"));
  const sent: RequestInit[] = [];
  rmSync(join(kit.directory, "agentkit"), { recursive: true });
  await stageArchive(kit.release(bytes), kit.directory, async (_input, init) => { sent.push(init ?? {}); return new Response(new Uint8Array(bytes)); });
  assert.deepEqual(sent[0]?.headers, { "User-Agent": "Agentkit" });
});

test("archive downloads must have a body, the promised size and the promised digest", async (t) => {
  const kit = stage(t);
  const bytes = tarball(goodEntries);
  const release = kit.release(bytes);
  await assert.rejects(stageArchive(release, kit.directory, async () => new Response(null)), /empty/);
  await assert.rejects(stageArchive(release, kit.directory, kit.serve(Buffer.concat([bytes, Buffer.from("x")]))), /size limit/);
  await assert.rejects(stageArchive({ ...release, size: release.size + 1 }, kit.directory, kit.serve(bytes)), /wrong size/);
  await assert.rejects(stageArchive(release, kit.directory, kit.serve(Buffer.from(bytes.map((byte) => byte ^ 1)))), /digest|size/);
  for (const bad of [{ digest: "sha256:zz" }, { size: 0 }, { size: 33 * 1024 * 1024 }, { version: "1.2" }]) {
    await assert.rejects(stageArchive({ ...release, ...bad }, kit.directory, kit.serve(bytes)), /metadata is invalid/);
  }
  assert.deepEqual(readdirSync(kit.directory), []);
});

test("staging needs an existing empty directory", async (t) => {
  const kit = stage(t);
  const bytes = tarball(goodEntries);
  await assert.rejects(stageArchive(kit.release(bytes), join(kit.root, "missing"), kit.serve(bytes)), /empty staging directory/);
  writeFileSync(join(kit.directory, "occupied"), "x");
  await assert.rejects(stageArchive(kit.release(bytes), kit.directory, kit.serve(bytes)), /empty staging directory/);
  rmSync(join(kit.directory, "occupied"));
  writeFileSync(join(kit.root, "file"), "x");
  await assert.rejects(stageArchive(kit.release(bytes), join(kit.root, "file"), kit.serve(bytes)), /empty staging directory/);
});

test("unsafe or unexpected archive paths are refused before anything is extracted", async (t) => {
  const kit = stage(t);
  const withExtra = (...extra: Entry[]) => [...goodEntries, ...extra];
  const cases: [string, Entry[], RegExp][] = [
    ["another top-level folder", withExtra({ name: "other/file", content: "x" }), /unsafe or duplicate/],
    ["a .git folder", withExtra({ name: "agentkit/.git/config", content: "x" }), /unsafe or duplicate/],
    ["a Windows device name", withExtra({ name: "agentkit/CON.txt", content: "x" }), /unsafe or duplicate/],
    ["a name that starts with a space", withExtra({ name: "agentkit/ lead", content: "x" }), /unsafe or duplicate/],
    ["a name that ends with a dot", withExtra({ name: "agentkit/dot.", content: "x" }), /unsafe or duplicate/],
    ["a name with shell characters", withExtra({ name: "agentkit/a$b", content: "x" }), /unsafe or duplicate/],
    ["names that differ only by case", withExtra({ name: "agentkit/Readme", content: "x" }, { name: "agentkit/readme", content: "z" }), /unsafe or duplicate/],
    ["a link", withExtra({ name: "agentkit/link", type: "symlink" }), /regular files and directories/],
    ["a root that is a file", [{ name: "agentkit", content: "x" }], /regular files and directories/],
    ["no root entry", [{ name: "agentkit/.agentkit-package", content: "agentkit\n" }], /package root is missing/],
  ];
  for (const [what, entries, message] of cases) {
    await assert.rejects(kit.run(entries), message, what);
    assert.equal(existsSync(join(kit.directory, "agentkit")), false, what);
    assert.deepEqual(readdirSync(kit.directory), [], what);
  }
});

test("the staged package must identify itself as the promised Agentkit release", async (t) => {
  const kit = stage(t);
  const manifest = (content: string): Entry[] => goodEntries.map((entry) => entry.name.endsWith("plugin.json") ? { ...entry, content } : entry);
  for (const content of ['{"name":"agentkit","version":"9.9.9"}', '{"name":"other","version":"1.2.3"}', "[]", "null"]) {
    await assert.rejects(kit.run(manifest(content)), /package version did not match/, content);
    rmSync(join(kit.directory, "agentkit"), { recursive: true, force: true });
  }
  const marker = goodEntries.map((entry) => entry.name.endsWith(".agentkit-package") ? { ...entry, content: "other\n" } : entry);
  await assert.rejects(kit.run(marker), /package version did not match/);
});

test("a missing tar tells the person what to install", { skip: process.platform === "win32" }, async (t) => {
  const kit = stage(t);
  const empty = join(kit.root, "empty");
  mkdirSync(empty);
  const previous = process.env.PATH;
  process.env.PATH = empty;
  t.after(() => { process.env.PATH = previous; });
  await assert.rejects(kit.run(goodEntries), /Install tar before updating/);
});

test("tar problems are named by operation with a bounded sanitized diagnostic", { skip: process.platform === "win32" }, async (t) => {
  const kit = stage(t);
  // The listings agree on a single directory entry, so extraction is the step that fails.
  fakeTar(t, kit.root, 'case "$*" in\n  *-xkf*) printf "token=abc https://user:pw@host/x %s\\n" "$(printf "x%.0s" $(seq 1 400))" >&2; exit 4;;\n  *-tvf*) printf "drwxr-xr-x 0 0 0 0 Jan 1 1970 agentkit/\\n";;\n  *) printf "agentkit/\\n";;\nesac');
  await assert.rejects(kit.run(goodEntries), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /Could not extract the verified Agentkit archive \(exit 4\): /);
    assert.match(error.message, /token=\[redacted\]/);
    assert.match(error.message, /\[redacted\]@host/);
    assert.doesNotMatch(error.message, /abc|user:pw/);
    assert.ok(error.message.length < 400);
    return true;
  });
});

test("a failing tar without output still reports an error, and a mismatched listing is invalid", { skip: process.platform === "win32" }, async (t) => {
  const kit = stage(t);
  fakeTar(t, kit.root, "exit 5");
  await assert.rejects(kit.run(goodEntries), /Could not list the verified Agentkit archive \(exit 5\): tar reported an error\./);
  fakeTar(t, kit.root, 'case "$*" in *-tvf*) printf "drwxr-xr-x 0 0 0 0 Jan 1 1970 agentkit/\\n";; *) printf "agentkit/\\nagentkit/x\\n";; esac');
  await assert.rejects(kit.run(goodEntries), /directory listing is invalid/);
});

test("a tar that overflows its output buffer reports the spawn error code", { skip: process.platform === "win32" }, async (t) => {
  const kit = stage(t);
  fakeTar(t, kit.root, "head -c 3000000 /dev/zero");
  await assert.rejects(kit.run(goodEntries), /Could not list the verified Agentkit archive \(exit -?\d+\): spawn error (ENOBUFS|ERR_CHILD_PROCESS_STDIO_MAXBUFFER)/);
});

test("a spawn failure without an error code is described as unknown", { skip: process.platform === "win32" }, async (t) => {
  const kit = stage(t);
  const stub = t.mock.method(childProcess, "spawnSync", (() => ({ error: new Error("odd"), status: null, stdout: "", stderr: "" })) as never);
  syncBuiltinESMExports();
  t.after(() => { stub.mock.restore(); syncBuiltinESMExports(); });
  await assert.rejects(kit.run(goodEntries), /\(exit -1\): spawn error unknown/);
});

test("a published release must match the requested version", async () => {
  assert.deepEqual(await publishedArchive("1.2.3", async () => Response.json(published)), { version: "1.2.3", size: 42, digest });
  await assert.rejects(publishedArchive("1.2.4", async () => Response.json(published)), /immutable stable Agentkit release for v1\.2\.4/);
});

test("a failure to remove the verified tar is reported even when staging succeeded", async (t) => {
  const kit = stage(t);
  const real = fs.rmSync;
  let failure: unknown = Object.assign(new Error("cannot remove"), { code: "EBUSY" });
  const stub = t.mock.method(fs, "rmSync", ((path: string, options?: fs.RmOptions) => {
    if (String(path).endsWith("verified.tar")) throw failure;
    return real(path, options);
  }) as never);
  syncBuiltinESMExports();
  t.after(() => { stub.mock.restore(); syncBuiltinESMExports(); });
  await assert.rejects(kit.run(goodEntries), (error: unknown) => error instanceof Error && /Could not remove staged Agentkit archive .*verified\.tar\.$/.test(error.message)
    && (error.cause as Error).message === "cannot remove");
  // A removal failure that is not an Error is still described next to the staging failure.
  failure = "plain text failure";
  real(join(kit.directory, "agentkit"), { recursive: true, force: true });
  real(join(kit.directory, "verified.tar"), { force: true });
  await assert.rejects(kit.run([{ name: "other/x", content: "x" }]), (error: unknown) =>
    error instanceof AggregateError && /unsafe or duplicate.*plain text failure/.test(error.message));
});
