import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs, { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { errorText } from "../../hooks/runtime/value.mts";
import type { Tool } from "../../src/installer/paths.mts";
import { assertSuccess, installerFixture, put, putJson } from "./installer-fixture.mts";

const { archiveBackup, archiveJournal, updateArchive } = await import(new URL(
  "../../.typescript-build/src/installer/updates/archive-update.mjs", import.meta.url,
).href) as typeof import("../../src/installer/updates/archive-update.mjs");
const { update } = await import(new URL("../../.typescript-build/src/installer/updates/update.mjs", import.meta.url).href) as
  typeof import("../../src/installer/updates/update.mjs");

function releases(t: Parameters<typeof installerFixture>[0]) {
  const kit = installerFixture(t);
  const makeRelease = (version: string) => {
    const root = join(kit.root, version);
    put(join(root, ".agentkit-package"), "agentkit\n");
    putJson(join(root, ".codex-plugin", "plugin.json"), { name: "agentkit", version });
    for (const file of [".node-version", "hooks/runtime/install.mjs", "hooks/runtime/process.mjs",
      "hooks/runtime/install-dependencies.json", "hooks/runtime/plugins/manifest.json",
      "hooks/claude-mode.json", "hooks/codex-mode.json"]) {
      put(join(root, file), readFileSync(join(kit.repo, file), "utf8"));
    }
    put(join(root, "instructions", "global.md"), "Rules for " + version);
    return root;
  };
  const old = makeRelease("1.2.0");
  const latest = makeRelease("1.2.1");
  const release = (version: string) => ({ version, digest: "fixture", size: 1 });
  const source = {
    latest: async () => release("1.2.1"),
    published: async (version: string) => release(version),
    stage: async ({ version }: { version: string }, dir: string) => {
      const root = join(dir, "agentkit");
      cpSync(version === "1.2.0" ? old : latest, root, { recursive: true });
      return root;
    },
  };
  const installed = join(kit.home, ".agentkit");
  cpSync(old, installed, { recursive: true });
  const rules = () => readFileSync(join(installed, "instructions", "global.md"), "utf8");
  mkdirSync(kit.state, { recursive: true });
  return { ...kit, installed, latest, rules, source };
}

test("archive upgrade keeps the path and retries host refresh without replacing the new package again", async (t) => {
  const kit = releases(t);
  let calls = 0;
  const selections: (readonly Tool[] | undefined)[] = [];
  const options = { source: kit.source, tools: ["codex", "cursor"] as const, validate: () => {},
    refresh: (tools?: readonly Tool[]) => { selections.push(tools); return ++calls === 1 ? 7 : 0; } };
  assert.equal(await updateArchive(kit.installed, kit.state, options), 7);
  assert.equal(kit.rules(), "Rules for 1.2.1");
  const previous = archiveBackup(kit.installed);
  const journal = archiveJournal(kit.state, kit.installed);
  assert.ok(existsSync(previous));
  const originalRemove = fs.rmSync;
  fs.rmSync = ((path: fs.PathLike, options?: fs.RmOptions) => {
    if (String(path) === journal) throw new Error("journal removal refused");
    return originalRemove(path, options);
  }) as typeof fs.rmSync;
  syncBuiltinESMExports();
  try {
    await assert.rejects(updateArchive(kit.installed, kit.state, options), /journal removal refused/);
  } finally {
    fs.rmSync = originalRemove;
    syncBuiltinESMExports();
  }
  assert.ok(existsSync(previous));
  assert.ok(existsSync(journal));
  assert.equal(await updateArchive(kit.installed, kit.state, { ...options, tools: ["claude"] }), 0);
  assert.equal(calls, 3);
  assert.deepEqual(selections, [["codex", "cursor"], ["codex", "cursor"], ["codex", "cursor"]]);
  assert.equal(existsSync(previous), false);
  assert.equal(await updateArchive(kit.installed, kit.state, options), 0);
  assert.equal(calls, 3);
});

test("locked automatic archive recovery reuses journal hosts when current selections are empty", async (t) => {
  const kit = releases(t);
  const receipt = join(kit.root, "archive-refresh.jsonl");
  put(join(kit.latest, "hooks", "runtime", "install.mjs"), `
import { appendFileSync } from "node:fs";
if (process.argv.includes("--help")) {
  console.log("Options: --refresh-native --run-auto-update");
} else {
  appendFileSync(process.env.AGENTKIT_TEST_ARCHIVE_RECEIPT, JSON.stringify(process.argv.slice(2)) + "\\n");
  process.exitCode = process.env.AGENTKIT_TEST_ARCHIVE_FAIL === "true" ? 7 : 0;
}
`);
  const options = { automatic: true, archive: true, state: kit.state, archiveSource: kit.source,
    loadTools: () => selectedHosts } as const;
  let selectedHosts: Tool[] = ["codex"];
  const previousReceipt = process.env.AGENTKIT_TEST_ARCHIVE_RECEIPT;
  const previousFailure = process.env.AGENTKIT_TEST_ARCHIVE_FAIL;
  process.env.AGENTKIT_TEST_ARCHIVE_RECEIPT = receipt;
  process.env.AGENTKIT_TEST_ARCHIVE_FAIL = "true";
  t.after(() => {
    if (previousReceipt === undefined) delete process.env.AGENTKIT_TEST_ARCHIVE_RECEIPT;
    else process.env.AGENTKIT_TEST_ARCHIVE_RECEIPT = previousReceipt;
    if (previousFailure === undefined) delete process.env.AGENTKIT_TEST_ARCHIVE_FAIL;
    else process.env.AGENTKIT_TEST_ARCHIVE_FAIL = previousFailure;
  });

  assert.equal(await update(kit.installed, options), 7);
  const journal = archiveJournal(kit.state, kit.installed);
  assert.deepEqual(JSON.parse(readFileSync(journal, "utf8")).tools, ["codex"]);
  selectedHosts = [];
  process.env.AGENTKIT_TEST_ARCHIVE_FAIL = "false";
  assert.equal(await update(kit.installed, options), 0);
  assert.deepEqual(readFileSync(receipt, "utf8").trim().split("\n").map((line) => JSON.parse(line)), [
    ["--refresh-native", "--tools", "codex"], ["--refresh-native", "--tools", "codex"],
  ]);
  assert.equal(existsSync(journal), false);
});

test("manual archive updates persist selected hosts across a failed refresh", async (t) => {
  const kit = releases(t);
  const receipt = join(kit.root, "manual-archive-refresh.jsonl");
  put(join(kit.latest, "hooks", "runtime", "install.mjs"), `
import { appendFileSync } from "node:fs";
if (process.argv.includes("--help")) {
  console.log("Options: --refresh-native --run-auto-update");
} else {
  appendFileSync(process.env.AGENTKIT_TEST_ARCHIVE_RECEIPT, JSON.stringify(process.argv.slice(2)) + "\\n");
  process.exitCode = process.env.AGENTKIT_TEST_ARCHIVE_FAIL === "true" ? 7 : 0;
}
`);
  const previousReceipt = process.env.AGENTKIT_TEST_ARCHIVE_RECEIPT;
  const previousFailure = process.env.AGENTKIT_TEST_ARCHIVE_FAIL;
  process.env.AGENTKIT_TEST_ARCHIVE_RECEIPT = receipt;
  process.env.AGENTKIT_TEST_ARCHIVE_FAIL = "true";
  t.after(() => {
    if (previousReceipt === undefined) delete process.env.AGENTKIT_TEST_ARCHIVE_RECEIPT;
    else process.env.AGENTKIT_TEST_ARCHIVE_RECEIPT = previousReceipt;
    if (previousFailure === undefined) delete process.env.AGENTKIT_TEST_ARCHIVE_FAIL;
    else process.env.AGENTKIT_TEST_ARCHIVE_FAIL = previousFailure;
  });
  const options = { archive: true, state: kit.state, archiveSource: kit.source, tools: ["codex"] } as const;
  const journal = archiveJournal(kit.state, kit.installed);
  const backup = archiveBackup(kit.installed);
  assert.equal(await update(kit.installed, options), 7);
  assert.deepEqual(JSON.parse(readFileSync(journal, "utf8")).tools, ["codex"]);
  assert.ok(existsSync(backup));

  process.env.AGENTKIT_TEST_ARCHIVE_FAIL = "false";
  assert.equal(await update(kit.installed, { ...options, tools: [] }), 0);
  assert.deepEqual(readFileSync(receipt, "utf8").trim().split("\n").map((line) => JSON.parse(line)), [
    ["--refresh-native", "--tools", "codex"], ["--refresh-native", "--tools", "codex"],
  ]);
  assert.equal(existsSync(journal), false);
  assert.equal(existsSync(backup), false);
});

test("manual archive updates without saved hosts refresh without a host flag", async (t) => {
  const kit = releases(t);
  let observed: readonly Tool[] | undefined;
  assert.equal(await updateArchive(kit.installed, kit.state, {
    source: kit.source, validate: () => {}, refresh: (tools) => { observed = tools; return 0; },
  }), 0);
  assert.equal(observed, undefined);
});

test("archive updates reject duplicate or unknown host selections before staging a release", async (t) => {
  const kit = releases(t);
  let staged = false;
  const source = { ...kit.source, stage: async (release: { version: string }, folder: string) => {
    staged = true;
    return kit.source.stage(release, folder);
  } };
  for (const tools of [["codex", "codex"], ["unknown"]]) {
    await assert.rejects(updateArchive(kit.installed, kit.state, {
      source, tools: tools as unknown as Tool[], validate: () => {}, refresh: () => 0,
    }), /host selection/);
  }
  assert.equal(staged, false);
  assert.equal(existsSync(archiveJournal(kit.state, kit.installed)), false);
});

test("manual archive CLI upgrades retain hosts when delivery becomes incomplete before retry", async (t) => {
  const kit = releases(t);
  const archives = new Map<string, { path: string; digest: string; size: number }>();
  for (const [version, folder] of [["1.2.0", kit.installed], ["1.2.1", kit.latest]] as const) {
    const packageRoot = join(kit.root, `tar-${version}`, "agentkit");
    cpSync(folder, packageRoot, { recursive: true });
    const path = join(kit.root, `agentkit-${version}.tar.gz`);
    const result = spawnSync("tar", ["-czf", path, "-C", join(kit.root, `tar-${version}`), "agentkit"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const contents = readFileSync(path);
    archives.set(version, { path, digest: "sha256:" + createHash("sha256").update(contents).digest("hex"), size: contents.length });
  }
  const metadata = join(kit.root, "releases.json");
  const release = (version: string) => ({ tag_name: `v${version}`, draft: false, prerelease: false, immutable: true,
    assets: [{ name: "agentkit.tar.gz", state: "uploaded", ...archives.get(version) }] });
  putJson(metadata, { latest: release("1.2.1"), previous: release("1.2.0") });
  const preload = join(kit.root, "archive-fetch-preload.mjs");
  put(preload, `
import { readFileSync } from "node:fs";
const releases = JSON.parse(readFileSync(process.env.AGENTKIT_TEST_RELEASES, "utf8"));
globalThis.fetch = async (url) => {
  const value = String(url);
  if (value.endsWith("/releases/latest")) return Response.json(releases.latest);
  if (value.endsWith("/releases/tags/v1.2.0")) return Response.json(releases.previous);
  const match = /\\/releases\\/download\\/v(1\\.2\\.0|1\\.2\\.1)\\/agentkit\\.tar\\.gz$/.exec(value);
  if (!match) throw new Error("Unexpected archive fetch: " + value);
  return new Response(readFileSync(releases[match[1] === "1.2.0" ? "oldArchive" : "newArchive"]));
};
`);
  const archiveManifest = JSON.parse(readFileSync(metadata, "utf8"));
  archiveManifest.oldArchive = archives.get("1.2.0")?.path;
  archiveManifest.newArchive = archives.get("1.2.1")?.path;
  putJson(metadata, archiveManifest);
  putJson(join(kit.state, "plugins.json"), { selected: [], offered: [] });
  putJson(join(kit.state, "delivery.json"), { preference: "links", preferences: { codex: "links" }, resolved: { codex: "links" }, complete: true });
  const entry = join(kit.installed, "hooks", "runtime", "install.mjs");
  const env: NodeJS.ProcessEnv = { ...kit.env, AGENTKIT_TEST_RELEASES: metadata };
  const update = () => spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, entry, "--update"], {
    cwd: kit.root, env, encoding: "utf8", timeout: 30_000,
  });
  putJson(join(kit.codex, "hooks.json"), { hooks: "invalid" });
  const first = update();
  assert.equal(first.status, 1, first.stderr + first.stdout);
  const journal = archiveJournal(kit.state, kit.installed);
  const backup = archiveBackup(kit.installed);
  assert.deepEqual(JSON.parse(readFileSync(journal, "utf8")).tools, ["codex"]);
  assert.ok(existsSync(backup));
  assert.equal(JSON.parse(readFileSync(join(kit.state, "delivery.json"), "utf8")).complete, false, first.stderr + first.stdout);

  putJson(join(kit.codex, "hooks.json"), {});
  env.CODEX_HOME = join(kit.root, "retry Codex home");
  const second = update();
  assert.equal(second.status, 0, second.stderr + second.stdout);
  assert.ok(existsSync(join(env.CODEX_HOME, "hooks.json")));
  assert.equal(JSON.parse(readFileSync(join(kit.state, "delivery.json"), "utf8")).complete, true);
  assert.equal(existsSync(journal), false);
  assert.equal(existsSync(backup), false);
});

test("archive upgrade preserves local edits and leaves an invalid release inactive", async (t) => {
  const kit = releases(t);
  const options = { source: kit.source, validate: () => { throw new Error("Invalid installer"); }, refresh: () => assert.fail() };
  await assert.rejects(updateArchive(kit.installed, kit.state, options), /Invalid installer/);
  assert.equal(kit.rules(), "Rules for 1.2.0");
  put(join(kit.installed, "user-notes.txt"), "Keep this");
  await assert.rejects(updateArchive(kit.installed, kit.state, { ...options, validate: () => {} }), /locally modified/i);
  assert.equal(kit.rules(), "Rules for 1.2.0");
  assert.equal(readFileSync(join(kit.installed, "user-notes.txt"), "utf8"), "Keep this");
});

test("archive update awaits asynchronous validation before publishing", async (t) => {
  const kit = releases(t);
  const validationFailure = new Error("async validation failed");
  await assert.rejects(updateArchive(kit.installed, kit.state, {
    source: kit.source,
    validate: async () => { await Promise.resolve(); throw validationFailure; },
    refresh: () => assert.fail("refresh must not run after validation failure"),
  }), (error) => error === validationFailure);
  assert.equal(kit.rules(), "Rules for 1.2.0");
  assert.equal(existsSync(archiveBackup(kit.installed)), false);
});

test("archive recovery restores the previous package if the update stopped between renames", async (t) => {
  const kit = releases(t);
  const options = { source: kit.source, validate: () => {}, refresh: () => 7 };
  await updateArchive(kit.installed, kit.state, options);
  renameSync(kit.installed, join(kit.root, "interrupted-package"));
  assert.equal(await updateArchive(kit.installed, kit.state, { ...options, refresh: () => 0 }), 0);
  assert.equal(kit.rules(), "Rules for 1.2.1");
  assert.equal(existsSync(archiveBackup(kit.installed)), false);
});

test("archive recovery retains the journal host selection when the installed tree is missing", async (t) => {
  const kit = releases(t);
  const selected: (readonly Tool[] | undefined)[] = [];
  const options = { source: kit.source, tools: ["codex"] as const, validate: () => {},
    refresh: (tools?: readonly Tool[]) => { selected.push(tools); return 7; } };
  assert.equal(await updateArchive(kit.installed, kit.state, options), 7);
  renameSync(kit.installed, join(kit.root, "interrupted-package"));
  assert.equal(await updateArchive(kit.installed, kit.state, {
    ...options, tools: [], refresh: (tools?: readonly Tool[]) => { selected.push(tools); return 0; },
  }), 0);
  assert.deepEqual(selected, [["codex"], ["codex"]]);
  assert.equal(existsSync(archiveBackup(kit.installed)), false);
});

test("archive upgrades preserve locally changed executable permissions", { skip: process.platform === "win32" }, async (t) => {
  const kit = releases(t);
  const path = join(kit.installed, "instructions", "global.md");
  const mode = (statSync(path).mode & 0o777) ^ 0o100;
  chmodSync(path, mode);
  await assert.rejects(updateArchive(kit.installed, kit.state, {
    source: kit.source, validate: () => {}, refresh: () => assert.fail("The archive should stay in place"),
  }), /locally modified/i);
  assert.equal(statSync(path).mode & 0o777, mode);
});

test("archive publication failure restores the old release and preserves its diagnostic", async (t) => {
  const kit = releases(t);
  const originalRename = fs.renameSync;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    if (String(from).includes(`${join("next", "agentkit")}`) && String(to) === kit.installed) {
      throw new Error("publication failed");
    }
    return originalRename(from, to);
  }) as typeof fs.renameSync;
  syncBuiltinESMExports();
  t.after(() => { fs.renameSync = originalRename; syncBuiltinESMExports(); });
  await assert.rejects(updateArchive(kit.installed, kit.state, {
    source: kit.source, validate: () => {}, refresh: () => assert.fail("Refresh must not run"),
  }), /publication failed and the previous release was restored: publication failed/);
  assert.equal(kit.rules(), "Rules for 1.2.0");
  assert.equal(existsSync(archiveBackup(kit.installed)), false);
  assert.equal(readFileSync(join(kit.installed, ".agentkit-package"), "utf8"), "agentkit\n");
});

test("archive publication reports both failures and retains recovery artifacts", async (t) => {
  const kit = releases(t);
  const previous = archiveBackup(kit.installed);
  const journal = archiveJournal(kit.state, kit.installed);
  const originalRename = fs.renameSync;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    if (String(from).includes(join("next", "agentkit")) && String(to) === kit.installed) throw new Error("publish token=hidden");
    if (String(from) === previous && String(to) === kit.installed) throw new Error("restore refused");
    return originalRename(from, to);
  }) as typeof fs.renameSync;
  syncBuiltinESMExports();
  t.after(() => { fs.renameSync = originalRename; syncBuiltinESMExports(); });
  await assert.rejects(updateArchive(kit.installed, kit.state, {
    source: kit.source, validate: () => {}, refresh: () => assert.fail("Refresh must not run"),
  }), (error) => error instanceof AggregateError && error.errors.length === 2 &&
    /publish token=\[redacted\]/.test(errorText(error)) && /restore refused/.test(errorText(error)));
  assert.equal(existsSync(kit.installed), false);
  assert.equal(existsSync(previous), true);
  assert.equal(existsSync(journal), true);
});

test("archive publication reports journal cleanup failure after restoring the release", async (t) => {
  const kit = releases(t);
  const previous = archiveBackup(kit.installed);
  const journal = archiveJournal(kit.state, kit.installed);
  const originalRename = fs.renameSync;
  const originalRemove = fs.rmSync;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    if (String(from).includes(join("next", "agentkit")) && String(to) === kit.installed) throw new Error("publish refused");
    return originalRename(from, to);
  }) as typeof fs.renameSync;
  fs.rmSync = ((path: fs.PathLike, options?: fs.RmOptions) => {
    if (String(path) === journal) throw new Error("journal removal refused");
    return originalRemove(path, options);
  }) as typeof fs.rmSync;
  syncBuiltinESMExports();
  t.after(() => {
    fs.renameSync = originalRename;
    fs.rmSync = originalRemove;
    syncBuiltinESMExports();
  });
  await assert.rejects(updateArchive(kit.installed, kit.state, {
    source: kit.source, validate: () => {}, refresh: () => assert.fail("Refresh must not run"),
  }), (error) => error instanceof AggregateError && error.errors.length === 2 &&
    /publish refused/.test(errorText(error)) && /journal removal refused/.test(errorText(error)));
  assert.equal(kit.rules(), "Rules for 1.2.0");
  assert.equal(existsSync(previous), false);
  assert.equal(existsSync(journal), true);
});

test("archive recovery journal cleanup failures retain the staging failure", async (t) => {
  const kit = releases(t);
  const originalRename = fs.renameSync;
  const originalRemove = fs.rmSync;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    if (String(from).includes(".archive-recovery-")) throw new Error("journal publish refused");
    return originalRename(from, to);
  }) as typeof fs.renameSync;
  fs.rmSync = ((path: fs.PathLike, options?: fs.RmOptions) => {
    if (String(path).includes(".archive-recovery-")) throw new Error("journal cleanup refused");
    return originalRemove(path, options);
  }) as typeof fs.rmSync;
  syncBuiltinESMExports();
  t.after(() => {
    fs.renameSync = originalRename;
    fs.rmSync = originalRemove;
    syncBuiltinESMExports();
  });
  await assert.rejects(updateArchive(kit.installed, kit.state, {
    source: kit.source, validate: () => {}, refresh: () => assert.fail("Refresh must not run"),
  }), (error) => /Operation and cleanup failed at archive recovery journal[\s\S]*journal publish refused[\s\S]*journal cleanup refused/.test(errorText(error)));
});

test("archive recovery metadata rejects JSON values with the wrong shape", async (t) => {
  const kit = releases(t);
  put(join(kit.installed, ".codex-plugin", "plugin.json"), "null");
  await assert.rejects(updateArchive(kit.installed, kit.state, {
    source: kit.source, validate: () => {}, refresh: () => assert.fail("Refresh must not run"),
  }), /Invalid Agentkit archive manifest/);
});

test("invalid archive journals identify their path and retain parser causes", async (t) => {
  const kit = releases(t);
  const path = archiveJournal(kit.state, kit.installed);
  const options = { source: kit.source, validate: () => {}, refresh: () => assert.fail("Refresh must not run") };
  const rejectedAtPath = (error: unknown) => error instanceof Error && error.message.includes(path);

  mkdirSync(path);
  await assert.rejects(updateArchive(kit.installed, kit.state, options), rejectedAtPath);
  rmSync(path, { recursive: true });

  writeFileSync(path, "x".repeat(1025));
  await assert.rejects(updateArchive(kit.installed, kit.state, options), rejectedAtPath);
  writeFileSync(path, "{");
  await assert.rejects(updateArchive(kit.installed, kit.state, options), (error: unknown) =>
    rejectedAtPath(error) && error instanceof Error && error.cause instanceof SyntaxError);
  writeFileSync(path, "[]");
  await assert.rejects(updateArchive(kit.installed, kit.state, options), rejectedAtPath);
  writeFileSync(path, JSON.stringify({ version: "bad", before: "a".repeat(64), after: "b".repeat(64), installer: "c".repeat(64) }));
  await assert.rejects(updateArchive(kit.installed, kit.state, options), (error: unknown) =>
    rejectedAtPath(error) && error instanceof Error && error.cause instanceof Error && /Invalid Agentkit archive version/.test(error.cause.message));
  assert.equal(kit.rules(), "Rules for 1.2.0");
});

test("a manual archive update can recover without an automatic schedule", async (t) => {
  const kit = releases(t);
  await updateArchive(kit.installed, kit.state, { source: kit.source, validate: () => {}, refresh: () => 7 });
  renameSync(kit.installed, join(kit.root, "interrupted-package"));
  const release = {
    tag_name: "v1.2.0", draft: false, prerelease: false, immutable: true,
    assets: [{ name: "agentkit.tar.gz", state: "uploaded", size: 1, digest: "sha256:" + "0".repeat(64) }],
  };
  const metadata = join(kit.root, "release.json");
  putJson(metadata, release);
  const preload = new URL("./archive-release-preload.mjs", import.meta.url).href;
  const entry = join(archiveBackup(kit.installed), "hooks", "runtime", "install.mjs");
  assertSuccess(spawnSync(process.execPath, ["--import", preload, entry, "--update", "--recover-archive", kit.installed], {
    cwd: kit.root, env: { ...kit.env, AGENTKIT_TEST_RELEASE_METADATA: metadata }, encoding: "utf8",
  }));
  assert.equal(kit.rules(), "Rules for 1.2.0");
  assert.equal(existsSync(archiveBackup(kit.installed)), false);
});

test("archive updates refresh native delivery, global instructions and every Codex profile", { skip: process.platform === "win32" }, async (t) => {
  const kit = installerFixture(t);
  const agents = ["blind-reviewer", "implementer", "scout"];
  const prepare = (root: string, version: string) => {
    put(join(root, ".agentkit-package"), "agentkit\n");
    putJson(join(root, ".codex-plugin", "plugin.json"), { name: "agentkit", version });
    putJson(join(root, ".agents", "plugins", "marketplace.json"), { name: "agentkit" });
    put(join(root, "instructions", "global.md"), "Rules for " + version + "\n");
    for (const agent of agents) put(join(root, "agents", agent + ".md"), `---\nname: ${agent}\ndescription: Review work\n---\nProfile for ${version}\n`);
  };
  prepare(kit.repo, "1.2.0");
  const previous = join(kit.root, "previous release");
  const latest = join(kit.root, "latest release");
  cpSync(kit.repo, previous, { recursive: true });
  cpSync(previous, latest, { recursive: true });
  prepare(latest, "1.2.1");

  const receipt = join(kit.root, "native-refresh.json");
  writeFileSync(join(kit.root, "codex"), '#!/bin/sh\nif [ "$2" = add ]; then cp "$AGENTKIT_TEST_INSTALL/.codex-plugin/plugin.json" "$AGENTKIT_TEST_RECEIPT"; fi\n', { mode: 0o755 });
  kit.env.PATH = [kit.root, kit.env.PATH].join(delimiter);
  kit.env.AGENTKIT_TEST_INSTALL = kit.repo;
  kit.env.AGENTKIT_TEST_RECEIPT = receipt;
  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "none"));
  const savedChoices = readFileSync(join(kit.state, "plugins.json"), "utf8");
  put(join(kit.codex, "config.toml"), `[plugins."agentkit@agentkit"]\nenabled = true\n[marketplaces.agentkit]\nsource_type = "local"\nsource = ${JSON.stringify(kit.repo)}\n`);
  put(join(kit.codex, "agents", "custom.toml"), "# personal agent\n");
  const release = (version: string) => ({ version, digest: "fixture", size: 1 });
  const status = await updateArchive(kit.repo, kit.state, {
    source: {
      latest: async () => release("1.2.1"), published: async (version) => release(version),
      stage: async (asset, dir) => {
        const staged = join(dir, "agentkit");
        cpSync(asset.version === "1.2.0" ? previous : latest, staged, { recursive: true });
        return staged;
      },
    },
    validate: () => {},
    refresh() {
      const result = kit.invoke("--tools", "codex", "--refresh-native");
      assertSuccess(result);
      return result.status!;
    },
  });
  assert.equal(status, 0);
  assert.equal(JSON.parse(readFileSync(receipt, "utf8")).version, "1.2.1");
  assert.match(readFileSync(join(kit.codex, "AGENTS.md"), "utf8"), /Rules for 1\.2\.1/);
  for (const agent of agents) assert.match(readFileSync(join(kit.codex, "agents", agent + ".toml"), "utf8"), /Profile for 1\.2\.1/);
  assert.equal(readFileSync(join(kit.codex, "agents", "custom.toml"), "utf8"), "# personal agent\n");
  assert.equal(readFileSync(join(kit.state, "plugins.json"), "utf8"), savedChoices);
});
