// The rule that keeps end-to-end runs away from the real home. It imports no
// product code, so a unit test can load it cheaply.
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";

/** Resolves symlinks in the deepest existing ancestor, so a path that does not exist yet still compares correctly. */
function resolved(path: string): string {
  try { return realpathSync(path); } catch {
    const parent = dirname(path);
    return parent === path ? path : join(resolved(parent), basename(path));
  }
}

function within(path: string, root: string): boolean {
  const suffix = relative(resolved(root), resolved(path));
  return suffix === "" || (!isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`));
}

/** Throws unless every path sits inside `root`, and `root` sits inside the system temp folder. */
export function refuseOutside(root: string, paths: Readonly<Record<string, string>>): void {
  if (!within(root, tmpdir()) || resolved(root) === resolved(tmpdir())) {
    throw new Error(`Refusing to start: the test folder ${root} is not inside the temporary folder.`);
  }
  for (const [name, path] of Object.entries(paths)) {
    if (!path || !within(path, root)) {
      throw new Error(`Refusing to start: ${name} (${path || "unset"}) is not inside the test's temporary folder.`);
    }
  }
}

