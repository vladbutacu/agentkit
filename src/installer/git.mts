import { existsSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnOnHost } from "../../hooks/runtime/process.mjs";

export function run(command: string, args: readonly string[]): string {
  const result = spawnOnHost(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 600_000,
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Command failed (${result.status ?? "unavailable"}): ${command}`);
  }
  return result.stdout.trim();
}

export function gitCheckout(directory: string): string[] {
  const root = realpathSync(directory);
  const metadata = join(root, ".git");
  if (!existsSync(metadata) || process.env.GIT_COMMON_DIR) throw new Error(`No verified Git checkout at ${root}`);
  const checkout = ["-C", root];
  const [top, discovered, expected, extra] = run("git", [
    ...checkout, "rev-parse", "--show-toplevel", "--absolute-git-dir", "--resolve-git-dir", metadata,
  ]).split(/\r?\n/);
  const samePath = (left: string, right: string) => {
    const a = statSync(left, { bigint: true });
    const b = statSync(right, { bigint: true });
    return a.dev === b.dev && a.ino === b.ino;
  };
  if (!top || !discovered || !expected || extra !== undefined ||
      !samePath(top, root) || !samePath(discovered, expected)) {
    throw new Error(`Git resolved a different checkout for ${root}`);
  }
  return checkout;
}
