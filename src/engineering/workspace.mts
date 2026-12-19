import { realpathSync } from "node:fs";
import { errorText } from "../../hooks/runtime/value.mts";
import { runCommand } from "./ticket-execution-command.mts";
import { evidenceDigest } from "./ticket-execution-record.mts";

function git(...args: string[]) {
  const result = runCommand(["git", "--no-optional-locks", "-c", "core.fsmonitor=false", ...args], { cwd: process.cwd() });
  if (result.exitCode) throw new Error(result.stderr.trim());
  return result.stdout.trimEnd();
}

function changes() {
  const records = git("status", "--porcelain=v1", "--no-renames", "--untracked-files=all", "--ignore-submodules=none", "-z")
    .split("\0").filter(Boolean);
  return {
    branch: git("branch", "--show-current"),
    staged: records.filter(line => ![" ", "?"].includes(line[0]!)).length,
    unstaged: records.filter(line => ![" ", "?"].includes(line[1]!)).length,
    untracked: records.filter(line => line.startsWith("??")).length,
    tests: records.filter(line => /(?:^|\/)(?:__tests__|tests?)\/|[._](?:test|spec)\.|(?:^|\/)test_/i.test(line.slice(3))).length,
  };
}

function workspace([action, target, input, ...paths]: string[]) {
  if (action === "review" && !target) return JSON.stringify(changes());
  if (action === "ship" && target && !paths.length) {
    const state = changes();
    if (!state.branch || state.branch === target) throw new Error("Use a named branch other than the default branch");
    if (state.unstaged || state.untracked || (input !== undefined && state.staged)) {
      throw new Error("Unexpected checkout changes: " + JSON.stringify(state));
    }
    const tree = git("write-tree");
    if (input !== undefined && (tree !== input || git("rev-parse", "HEAD^{tree}") !== input)) {
      throw new Error("The committed tree differs from the checked tree");
    }
    return JSON.stringify({ ...state, tree });
  }
  if (action === "evidence" && target && input && paths.length) {
    const root = realpathSync(process.cwd());
    if (git("rev-parse", "--show-prefix")) throw new Error("Run evidence from the checkout root");
    const digest = evidenceDigest(root, root, "workspace", input, paths);
    if (target !== "record" && target !== digest) throw new Error("Verification inputs changed");
    return digest;
  }
  throw new Error("Expected review, ship <default-branch> [checked-tree], or evidence <record|digest> <inputs> <files...>");
}

try {
  console.log(workspace(process.argv.slice(2)));
} catch (error) {
  console.error(errorText(error));
  process.exitCode = 1;
}
