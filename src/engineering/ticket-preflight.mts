import { lstatSync, readFileSync, realpathSync, statSync, type Stats } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { ExecutionRecord } from "./ticket-execution-record.mjs";
import { errorText } from "../../hooks/runtime/value.mts";
import { fingerprint, readTickets } from "./ticket-execution-tickets.mjs";
import { runCommand } from "./ticket-execution-command.mjs";

type Receipt = {
  version: 1;
  feature: string;
  repository: string;
  repository_identity: string;
  design_fingerprint: string;
  plan_fingerprint: string;
  ticket_directory: string;
  ticket_fingerprint: string;
};

type Snapshot = Omit<Receipt, "version" | "repository" | "repository_identity">;
type Approval = { design: string; tickets: string };
type PreflightInput = { snapshot: Snapshot; approval: Approval };

const RECEIPT = ".preflight.json";
const isReceipt = (value: unknown): value is Receipt => typeof value === "object" && value !== null &&
  !Array.isArray(value) && (value as Receipt).version === 1 &&
  ["feature", "repository", "repository_identity", "design_fingerprint", "plan_fingerprint", "ticket_directory", "ticket_fingerprint"]
    .every((key) => typeof (value as Record<string, unknown>)[key] === "string");

function inside(root: string, path: string): string | undefined {
  const relativePath = relative(root, path);
  if (!relativePath || relativePath === ".." || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) return undefined;
  return relativePath.split(sep).join("/");
}

function ticketScope(directory: string): string {
  const { tickets, problems } = readTickets(directory);
  if (problems.length) throw new Error(`ticket graph is invalid: ${problems.join("; ")}`);
  for (const ticket of tickets) {
    if (!lstatSync(resolve(directory, ticket.file)).isFile()) {
      throw new Error(`${ticket.file}: ticket must be a regular file`);
    }
  }
  const scope = tickets.map((ticket) => {
    const lines = ticket.body.split("\n");
    const done = lines.findIndex((line) => /^\*\*Done:\*\*/.test(line));
    const approvedText = lines.slice(0, done < 0 ? lines.length : done)
      .filter((line) => !/^\*\*Status:\*\*/.test(line))
      .map((line) => line.replace(/^([ \t]*[-*+][ \t]+)\[[ xX]\]/, "$1[ ]"))
      .join("\n");
    return { file: ticket.file, text: approvedText };
  });
  return fingerprint(JSON.stringify(scope));
}

function regularText(path: string, label: string): string {
  try {
    if (lstatSync(path).isFile()) return readFileSync(path, "utf8").replace(/\r\n?/g, "\n");
  } catch (error) {
    throw new Error(`cannot read ${label}: ${errorText(error)}`);
  }
  throw new Error(`${label} must be a regular file`);
}

function approval(status: string, name: "Design approval" | "Ticket approval"): string {
  const pattern = new RegExp(`^\\*\\*${name}:\\*\\*[ \\t]*([^\\r\\n]*?)[ \\t]*$`, "gm");
  const matches = [...status.matchAll(pattern)];
  if (!matches.length) throw new Error(`status.md is missing **${name}:**`);
  if (matches.length !== 1) throw new Error(`status.md must contain exactly one **${name}:** marker`);
  return matches[0]?.[1]?.trim() ?? "";
}

function snapshot(repository: string, featureArgument: string): PreflightInput {
  const repositoryPath = realpathSync(repository);
  const featurePath = realpathSync(isAbsolute(featureArgument) ? featureArgument : resolve(repositoryPath, featureArgument));
  const feature = inside(repositoryPath, featurePath);
  if (!feature || !/^\.scratch\/[^/]+$/.test(feature) || !statSync(featurePath).isDirectory()) {
    throw new Error("feature folder must be a canonical .scratch/<feature> directory inside the current checkout");
  }

  const status = regularText(resolve(featurePath, "status.md"), "status.md");
  const approvals = { design: approval(status, "Design approval"), tickets: approval(status, "Ticket approval") };

  const design = regularText(resolve(featurePath, "design.md"), "design.md");
  if (!design.trim()) throw new Error("design.md is empty");
  const plan = regularText(resolve(featurePath, "plan.md"), "plan.md");
  if (!/^Run mode: tickets\.$/m.test(plan)) throw new Error("plan.md must declare `Run mode: tickets.`");

  const ticketDirectories = ["issues", "tasks"].filter((name) =>
    statSync(resolve(featurePath, name), { throwIfNoEntry: false })?.isDirectory() ?? false);
  if (ticketDirectories.length !== 1) {
    throw new Error(ticketDirectories.length ? "feature folder has ambiguous ticket directories: issues and tasks" :
      "feature folder must contain an issues/ or tasks/ ticket directory");
  }
  const ticketPath = realpathSync(resolve(featurePath, ticketDirectories[0]!));
  if (!inside(featurePath, ticketPath) || !statSync(ticketPath).isDirectory()) {
    throw new Error("ticket directory must resolve inside the feature folder");
  }
  const ticketFingerprint = ticketScope(ticketPath);
  return {
    approval: approvals,
    snapshot: {
      feature,
      design_fingerprint: fingerprint(design),
      plan_fingerprint: fingerprint(plan),
      ticket_directory: ticketDirectories[0]!,
      ticket_fingerprint: ticketFingerprint,
    },
  };
}

function readReceipt(path: string): Receipt | undefined {
  const metadata = receiptStat(path);
  if (!metadata) return undefined;
  const owner = typeof process.getuid === "function" ? metadata.uid === process.getuid() : true;
  if (!metadata.isFile() || metadata.nlink !== 1 || !owner) {
    throw new Error("preflight receipt must be a regular file owned by the current user");
  }
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`preflight receipt is unreadable: ${errorText(error)}`);
  }
  if (!isReceipt(value)) throw new Error("preflight receipt has an unsupported format");
  return value;
}

function receiptStat(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

function compareReceipt(previous: Receipt, current: Snapshot): void {
  if (previous.feature !== current.feature) throw new Error("feature folder moved within the checkout; use its recorded location");
  if (previous.design_fingerprint !== current.design_fingerprint) throw new Error("approved design changed since preflight");
  if (previous.plan_fingerprint !== current.plan_fingerprint) throw new Error("approved plan changed since preflight");
  if (previous.ticket_directory !== current.ticket_directory) throw new Error("approved ticket directory changed since preflight");
  if (previous.ticket_fingerprint !== current.ticket_fingerprint) throw new Error("approved ticket scope changed since preflight");
}

export type PreflightMode = "capture" | "verify";

export function runFeaturePreflight(featureArgument: string, mode: PreflightMode = "verify", cwd = process.cwd()): { feature: string; created: boolean } {
  const rootResult = runCommand(["git", "rev-parse", "--show-toplevel"], { cwd });
  if (rootResult.exitCode !== 0) throw new Error(`cannot find the current Git checkout: ${rootResult.stderr.trim()}`);
  const repository = realpathSync(rootResult.stdout.trim());
  const commonResult = runCommand(["git", "rev-parse", "--git-common-dir"], { cwd: repository });
  if (commonResult.exitCode !== 0) throw new Error(`cannot identify the current Git repository: ${commonResult.stderr.trim()}`);
  const repositoryIdentity = realpathSync(resolve(repository, commonResult.stdout.trim()));
  const { snapshot: current, approval: approvals } = snapshot(repository, featureArgument);
  const featurePath = resolve(repository, current.feature);
  const receiptPath = resolve(featurePath, RECEIPT);
  const receipt: Receipt = { version: 1, ...current, repository, repository_identity: repositoryIdentity };
  const record = new ExecutionRecord<Receipt>(receiptPath, readReceipt);
  const created = record.locked((previous) => {
    if (mode === "capture") {
      if (approvals.design !== "approved") throw new Error("status.md must record design approval before snapshot capture");
      if (previous) {
        if (previous.repository_identity !== repositoryIdentity) throw new Error("preflight receipt belongs to a different Git repository");
        try {
          compareReceipt(previous, current);
        } catch (error) {
          throw new Error(`existing preflight snapshot does not match; after renewed approval, archive ${current.feature}/${RECEIPT} before capturing a revised scope (${errorText(error)})`);
        }
        return false;
      }
      if (approvals.tickets !== "pending") {
        throw new Error("a new snapshot requires **Ticket approval:** pending before the tickets are presented for approval");
      }
      record.save(receipt);
      return true;
    }
    if (!previous) throw new Error(`preflight snapshot is missing; capture it before presenting tickets with: ticket-execution.mjs preflight ${current.feature} --snapshot`);
    if (previous.repository_identity !== repositoryIdentity) throw new Error("preflight receipt belongs to a different Git repository");
    compareReceipt(previous, current);
    if (approvals.design !== "approved") throw new Error("status.md must record **Design approval:** approved");
    if (approvals.tickets !== "approved") throw new Error("status.md must record **Ticket approval:** approved");
    return false;
  });
  return { feature: current.feature, created };
}

function main(args: string[]): number {
  if (args[0] !== "preflight" || (args.length !== 2 && args.length !== 3) ||
      (args.length === 3 && args[2] !== "--snapshot")) {
    console.error("usage: ticket-execution.mjs preflight <feature-folder> [--snapshot]");
    return 2;
  }
  try {
    const snapshot = args[2] === "--snapshot";
    const result = runFeaturePreflight(args[1]!, snapshot ? "capture" : "verify");
    if (snapshot) console.log(`Feature preflight snapshot ${result.created ? "captured" : "matches"}: ${result.feature}`);
    else console.log(`Feature preflight passed: ${result.feature}`);
    return 0;
  } catch (error) {
    console.error(`Feature preflight blocked: ${errorText(error)}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
