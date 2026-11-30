import { run, runStatus, verifiedGitDirectoryArgs } from "../installer-commands.mts";

export type Version = [number, number, number];
export type Release = { tag: string; commit: string; version: Version };

export function version(value: string): Version | undefined {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
  if (!match) return undefined;
  const parsed: Version = [Number(match[1]), Number(match[2]), Number(match[3])];
  return parsed.every(Number.isSafeInteger) ? parsed : undefined;
}

export function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function describe(checkout: string[], ...args: string[]): string | undefined {
  const result = runStatus("git", [...checkout, "describe", "--tags", ...args]);
  if (result.status === 0) return result.stdout.trim();
  const diagnostic = result.diagnostic ?? `git exited ${result.status}`;
  if ((args.includes("--exact-match") || args.includes("--abbrev=0")) &&
      /no tag exactly matches|no names found/i.test(diagnostic)) return undefined;
  throw new Error(`Git describe failed (${result.status}): ${diagnostic}`, { cause: result.error });
}

export function exactTag(repo: string): string | undefined {
  return describe(verifiedGitDirectoryArgs(repo), "--exact-match", "HEAD");
}

export function exactCheckoutTag(checkout: string[]): string | undefined {
  return describe(checkout, "--exact-match", "HEAD");
}

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function isGitAncestor(git: string[], ancestor: string, descendant: string, context: string): boolean {
  const result = runStatus("git", [...git, "merge-base", "--is-ancestor", ancestor, descendant]);
  if (result.status === 0) return true;
  if (result.status === 1) return false;
  throw new Error(`${context} (${result.status}): ${result.diagnostic ?? "unknown error"}`, { cause: result.error });
}

export function publishedReleases(git: string[]): Release[] {
  const releases = new Map<string, Release>();
  for (const line of run("git", [...git, "ls-remote", "--tags", "origin"]).split(/\r?\n/)) {
    const match = /^([a-f0-9]{40}|[a-f0-9]{64})\s+refs\/tags\/(v\d+\.\d+\.\d+)(\^\{\})?$/.exec(line);
    const commit = match?.[1];
    const tag = match?.[2];
    if (!commit || !tag) continue;
    const parsed = version(tag.slice(1));
    if (parsed && (match?.[3] || !releases.has(tag))) releases.set(tag, { tag, commit, version: parsed });
  }
  return [...releases.values()].sort((a, b) => compareVersions(b.version, a.version));
}

export function latestPublishedRelease(git: string[], releases = publishedReleases(git)): Release | undefined {
  return releases.find(({ commit }) => isGitAncestor(git, commit, "refs/remotes/origin/main",
    `Could not check whether ${commit} is on origin/main`));
}
