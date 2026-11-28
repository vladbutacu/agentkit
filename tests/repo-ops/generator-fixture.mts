import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const repoOps = new URL("../../skills/repo-ops/", import.meta.url);
export const gitlabOnly = ["GitLab", "GITLAB_TOKEN", "/-/issues"];
const renderer = fileURLToPath(new URL("scripts/render-template.mjs", repoOps));
const hostKeys = new Set(["GIT_HOST_NAME", "GIT_TOKEN_VAR", "GIT_TOKEN_HINT", "ISSUES_SUFFIX"]);

export function withFolder<T>(run: (folder: string) => T): T {
  const folder = mkdtempSync(join(tmpdir(), "agentkit generator "));
  try {
    return run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export function renderFixture(
  family: "makefile" | "pyproject", name: string, output: string, gitHost: string, overrides: Record<string, string> = {},
): string {
  const list = spawnSync(process.execPath, [renderer, family, "list", name], { encoding: "utf8" });
  assert.equal(list.status, 0, list.stderr || list.error?.message);
  const required = list.stdout.trim().split(/\r?\n/).filter(Boolean);
  const settings = required.filter((key) => !hostKeys.has(key)).map((key) => [key, `value-${key.toLowerCase()}`]);
  const supplied = { ...Object.fromEntries(settings), ...(required.includes("GIT_HOST") ? { GIT_HOST: gitHost } : {}), ...overrides };
  const args = Object.entries(supplied).flatMap(([key, value]) => ["--set", `${key}=${value}`]);
  const result = spawnSync(process.execPath, [renderer, family, "render", name, "--out", output, ...args], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return output;
}
