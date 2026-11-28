import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { latestArchive, publishedArchive, stageArchive } from "../../src/installer/archive-assets.mts";

const digest = "sha256:" + "a".repeat(64);
const asset = { name: "agentkit.tar.gz", state: "uploaded", size: 42, digest };
const published = { tag_name: "v1.2.3", immutable: true, draft: false, prerelease: false, assets: [asset] };

test("archive metadata comes from the official stable immutable release", async () => {
  const requests: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    requests.push(String(input));
    return Response.json(published);
  };
  const expected = { version: "1.2.3", size: 42, digest };
  assert.deepEqual(await latestArchive(fetcher), expected);
  assert.deepEqual(await publishedArchive("1.2.3", fetcher), expected);
  assert.deepEqual(requests, [
    "https://api.github.com/repos/VladButacu/agentkit/releases/latest",
    "https://api.github.com/repos/VladButacu/agentkit/releases/tags/v1.2.3",
  ]);
});

test("archive metadata rejects drafts, mutable releases and missing integrity information", async () => {
  for (const metadata of [
    { ...published, immutable: false },
    { ...published, draft: true },
    { ...published, prerelease: true },
    { ...published, tag_name: "v1.2.3-rc.1" },
    { ...published, assets: [{ ...asset, state: "starter" }] },
    { ...published, assets: [{ ...asset, digest: null }] },
    { ...published, assets: [{ ...asset, size: 0 }] },
    { ...published, assets: [asset, asset] },
  ]) {
    await assert.rejects(latestArchive(async () => Response.json(metadata)));
  }
  await assert.rejects(publishedArchive("1.2.4", async () => Response.json(published)), /1\.2\.4/);
  await assert.rejects(latestArchive(async () => Response.redirect("https://unrelated.invalid/")), /redirect/i);
});

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit archive assets "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "source");
  const packageRoot = join(source, "agentkit");
  const directory = join(root, "stage");
  mkdirSync(directory);
  mkdirSync(join(packageRoot, ".codex-plugin"), { recursive: true });
  mkdirSync(join(packageRoot, "90 System"));
  writeFileSync(join(packageRoot, ".agentkit-package"), "agentkit\n");
  writeFileSync(join(packageRoot, ".codex-plugin", "plugin.json"), '{"name":"agentkit","version":"1.2.3"}');
  writeFileSync(join(packageRoot, "90 System", "notes.md"), "notes\n");
  const pack = (...names: string[]) => {
    const archive = join(root, "fixture.tar.gz");
    const result = spawnSync("tar", ["-czf", archive, "-C", source, ...names], { encoding: "utf8" });
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    const bytes = readFileSync(archive);
    return {
      bytes,
      release: { version: "1.2.3", size: bytes.length, digest: "sha256:" + createHash("sha256").update(bytes).digest("hex") },
      fetcher: (async () => new Response(new Uint8Array(bytes))) satisfies typeof fetch,
    };
  };
  return { directory, packageRoot, source, pack };
}

test("stages the verified archive in the private directory through the GitHub asset redirect", async (t) => {
  const { directory, pack } = fixture(t);
  const { bytes, release } = pack("agentkit");
  const requests: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    requests.push(String(input));
    if (requests.length === 1) return Response.redirect("https://release-assets.githubusercontent.com/fixture");
    return new Response(new Uint8Array(bytes));
  };
  const staged = await stageArchive(release, directory, fetcher);
  assert.equal(staged, join(directory, "agentkit"));
  assert.equal(readFileSync(join(staged, "90 System", "notes.md"), "utf8"), "notes\n");
  assert.deepEqual(requests, [
    "https://github.com/VladButacu/agentkit/releases/download/v1.2.3/agentkit.tar.gz",
    "https://release-assets.githubusercontent.com/fixture",
  ]);
});

test("rejects corrupt, oversized and redirected downloads before extracting files", async (t) => {
  const { directory, pack } = fixture(t);
  const { release, fetcher } = pack("agentkit");
  await assert.rejects(stageArchive({ ...release, digest }, directory, fetcher), /digest/i);
  await assert.rejects(stageArchive({ ...release, size: release.size - 1 }, directory, fetcher), /size/i);
  await assert.rejects(stageArchive(release, directory, async () => Response.redirect("http://github.com/fixture")), /redirect/i);
  assert.equal(existsSync(join(directory, "agentkit")), false);
});

test("refuses an archive with a second tree or a package whose version does not match", async (t) => {
  const { directory, packageRoot, source, pack } = fixture(t);
  mkdirSync(join(source, "unrelated"));
  const extra = pack("agentkit", "unrelated");
  await assert.rejects(stageArchive(extra.release, directory, extra.fetcher), /path/i);
  assert.equal(existsSync(join(directory, "agentkit")), false);
  writeFileSync(join(packageRoot, ".codex-plugin", "plugin.json"), '{"name":"agentkit","version":"1.2.4"}');
  const wrongVersion = pack("agentkit");
  await assert.rejects(stageArchive(wrongVersion.release, directory, wrongVersion.fetcher), /version/i);
});

test("refuses links in the archive before extraction", { skip: process.platform === "win32" }, async (t) => {
  const { directory, packageRoot, pack } = fixture(t);
  symlinkSync(".agentkit-package", join(packageRoot, "internal-link"));
  const { release, fetcher } = pack("agentkit");
  await assert.rejects(stageArchive(release, directory, fetcher), /regular files and directories/i);
  assert.equal(existsSync(join(directory, "agentkit")), false);
});

test("refuses an unsafe trailing space even on the last archive entry", { skip: process.platform === "win32" }, async (t) => {
  const { directory, packageRoot, pack } = fixture(t);
  writeFileSync(join(packageRoot, "trailing "), "not portable\n");
  const { release, fetcher } = pack("--no-recursion", "agentkit", "agentkit/.codex-plugin", "agentkit/.codex-plugin/plugin.json",
    "agentkit/.agentkit-package", "agentkit/trailing ");
  await assert.rejects(stageArchive(release, directory, fetcher), /path/i);
  assert.equal(existsSync(join(directory, "agentkit")), false);
});
