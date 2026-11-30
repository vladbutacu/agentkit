import { existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnOnHost } from "../../hooks/runtime/process.mts";

function shellQuote(part: string): string {
  return /^[a-zA-Z0-9_@%+=:,./-]+$/.test(part) ? part : `'${part.replaceAll("'", "'\"'\"'")}'`;
}

export function commandLine(args: readonly string[]): string {
  return args.map((part) => process.platform === "win32" ? `"${part}"` : shellQuote(part)).join(" ");
}

export function run(command: string, args: readonly string[]): string {
  const result = runStatus(command, args);
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${command}${result.diagnostic ? `: ${result.diagnostic}` : ""}`, {
      cause: result.error,
    });
  }
  return result.stdout.trim();
}

export function runStatus(command: string, args: readonly string[]): { status: number; stdout: string; diagnostic?: string; error?: Error } {
  const result = spawnOnHost(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 600_000,
    windowsHide: true,
  });
  const diagnostic = result.error
      ? `spawn error ${"code" in result.error ? String(result.error.code) : "unknown"}`
      : result.stderr.trim().replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@")
        .replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
  return { status: result.status ?? -1, stdout: result.stdout ?? "", diagnostic, error: result.error };
}

export function verifiedGitDirectoryArgs(directory: string): ["-C", string] {
  const root = realpathSync(directory);
  const metadata = join(root, ".git");
  if (!existsSync(metadata) || process.env.GIT_COMMON_DIR) throw new Error(`No verified Git checkout at ${root}`);
  const checkout: ["-C", string] = ["-C", root];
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

export function gitOrigin(directory: string): string | undefined {
  const root = realpathSync(directory);
  if (!lstatSync(join(root, ".git"), { throwIfNoEntry: false })) return undefined;
  const result = runStatus("git", [...verifiedGitDirectoryArgs(directory), "config", "--get", "remote.origin.url"]);
  if (result.status === 0) return result.stdout.trim() || undefined;
  if (result.status === 1 && !result.diagnostic && !result.error) return undefined;
  throw new Error(`Could not read Git origin for ${directory} (exit ${result.status})${result.diagnostic ? `: ${result.diagnostic}` : ""}`, {
    cause: result.error,
  });
}
