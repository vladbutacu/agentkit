import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { gitCheckout, run } from "./git.mjs";

function version(value: string): [number, number, number] | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

export function supportsNode(required: string): boolean {
  const target = version(required);
  const current = version(process.versions.node);
  return !!target && !!current && current[0] === target[0] &&
    (current[1] > target[1] || current[1] === target[1] && current[2] >= target[2]);
}

function tagFile(checkout: string[], tag: string, file: string): string | undefined {
  try {
    return run("git", [...checkout, "show", `${tag}:${file}`]);
  } catch {
    return undefined;
  }
}

export function update(repo: string): number {
  const git = gitCheckout(repo);
  run("git", [...git, "fetch", "--tags", "origin"]);
  const tag = run("git", [...git, "describe", "--tags", "--abbrev=0", "origin/main"]);
  const entry = "hooks/runtime/install.mjs";
  const native = tagFile(git, tag, entry) !== undefined;
  if (native) {
    const required = tagFile(git, tag, ".node-version");
    if (!required || !version(required)) throw new Error(`Missing or invalid Node.js requirement for ${tag}`);
    if (!supportsNode(required)) throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
  }
  run("git", [...git, "checkout", "--detach", tag]);
  const result = spawnSync(
    native ? process.execPath : "sh",
    [join(repo, native ? entry : "install.sh")],
    { cwd: repo, stdio: "inherit", windowsHide: true },
  );
  if (result.error) throw result.error;
  return result.status ?? 1;
}
