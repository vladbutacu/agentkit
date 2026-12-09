import { createRequire as requireForBundle } from "node:module"; const require = requireForBundle(import.meta.url);

// .typescript-build/src/engineering/ticket-preflight.mjs
import { lstatSync, readFileSync as readFileSync3, realpathSync, statSync as statSync2 } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

// .typescript-build/src/engineering/ticket-execution-record.mjs
import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

// .typescript-build/hooks/runtime/value.mjs
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var maxErrorDepth = 4;
var maxErrorEntries = 8;
var maxErrorMessageLength = 500;
function safeErrorMessage(message) {
  const redacted = message.replace(/\b(https?:\/\/)[^/\s@]+@/gi, "$1[redacted]@").replace(/([?&](?:access_token|token|password|passwd|secret|key)=)[^&\s]+/gi, "$1[redacted]").replace(/((?:^|\s)(?:access_token|token|password|passwd|secret|authorization)=)[^\s&]+/gi, "$1[redacted]");
  return redacted.length > maxErrorMessageLength ? `${redacted.slice(0, maxErrorMessageLength)}\u2026` : redacted;
}
function errorText(error) {
  const lines = [];
  const seen = /* @__PURE__ */ new Set();
  let entries = 0;
  let omitted = false;
  const visit = (value, depth, label) => {
    if (entries >= maxErrorEntries) {
      omitted = true;
      return;
    }
    entries++;
    if (!(value instanceof Error)) {
      const message = typeof value === "string" ? value : "Unknown error";
      lines.push(`${"  ".repeat(depth)}${label}${safeErrorMessage(message)}`);
      return;
    }
    if (seen.has(value)) {
      lines.push(`${"  ".repeat(depth)}${label}Repeated error omitted.`);
      return;
    }
    seen.add(value);
    lines.push(`${"  ".repeat(depth)}${label}${safeErrorMessage(value.message)}`);
    if (depth >= maxErrorDepth - 1) {
      if (value instanceof AggregateError && value.errors.length || value.cause !== void 0)
        omitted = true;
      return;
    }
    if (value instanceof AggregateError) {
      for (const nested of value.errors)
        visit(nested, depth + 1, "Related failure: ");
    }
    if (value.cause !== void 0)
      visit(value.cause, depth + 1, "Caused by: ");
  };
  visit(error, 0, "");
  if (omitted)
    lines.push("Additional error details omitted.");
  return lines.join("\n");
}
function throwCombinedCleanupError(operationError, cleanupError, context) {
  throw new AggregateError([operationError, cleanupError], `Operation and cleanup failed at ${context}`);
}
function cleanupAfterFailure(operationError, context, cleanup) {
  try {
    cleanup();
  } catch (cleanupError) {
    throwCombinedCleanupError(operationError, cleanupError, context);
  }
  throw operationError;
}
function withCleanup(context, operation, cleanup) {
  let result;
  try {
    result = operation();
  } catch (error) {
    return cleanupAfterFailure(error, context, cleanup);
  }
  cleanup();
  return result;
}

// .typescript-build/src/engineering/ticket-execution-record.mjs
var wait = new Int32Array(new SharedArrayBuffer(4));
var unavailable = (error, code) => isRecord(error) && error.code === code;
var pendingDelete = (error) => process.platform === "win32" && (unavailable(error, "EPERM") || unavailable(error, "EBUSY"));
function readIfPresent(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (!unavailable(error, "ENOENT") && !pendingDelete(error))
      throw error;
    return void 0;
  }
}
function lockOwnerLiveness(content) {
  const [, pid] = content?.match(/^([1-9][0-9]*) [a-f0-9-]+$/) ?? [];
  if (!pid)
    return "unknown";
  try {
    process.kill(Number(pid), 0);
    return "alive";
  } catch (error) {
    return unavailable(error, "ESRCH") ? "dead" : "alive";
  }
}
function reclaimDeadOwner(lock, owner) {
  const content = readIfPresent(lock);
  if (lockOwnerLiveness(content) !== "dead")
    return;
  const recovery = `${lock}.reap`;
  const claim = readIfPresent(owner);
  if (!claim)
    return;
  try {
    linkSync(owner, recovery);
  } catch (error) {
    if (!unavailable(error, "EEXIST")) {
      if (unavailable(error, "ENOENT") || pendingDelete(error))
        return;
      throw error;
    }
    const existing = readIfPresent(recovery);
    if (lockOwnerLiveness(existing) === "dead" && readIfPresent(recovery) === existing) {
      try {
        unlinkSync(recovery);
      } catch (unlinkError) {
        if (!unavailable(unlinkError, "ENOENT") && !pendingDelete(unlinkError))
          throw unlinkError;
      }
    }
    return;
  }
  withCleanup(`ticket execution record reaper at ${recovery}`, () => {
    if (readIfPresent(recovery) === claim && readIfPresent(lock) === content)
      unlinkSync(lock);
  }, () => {
    if (readIfPresent(recovery) === claim)
      unlinkSync(recovery);
  });
}
var ExecutionRecord = class {
  path;
  readRecord;
  constructor(path, readRecord) {
    this.path = path;
    this.readRecord = readRecord;
  }
  load() {
    return this.readRecord(this.path);
  }
  locked(action) {
    mkdirSync(dirname(this.path), { recursive: true });
    const lock = `${this.path}.node-lock`;
    const token = randomUUID();
    const owner = `${lock}.${token}`;
    writeFileSync(owner, `${process.pid} ${token}`, { flag: "wx", mode: 384 });
    let acquired = false;
    let result;
    let operationFailure;
    let operationFailed = false;
    try {
      const cutoff = Date.now() + 3e4;
      for (; ; ) {
        try {
          linkSync(owner, lock);
          acquired = true;
          break;
        } catch (error) {
          if (!unavailable(error, "EEXIST") && !pendingDelete(error))
            throw error;
          reclaimDeadOwner(lock, owner);
          if (Date.now() >= cutoff)
            throw new Error(`Ticket execution record is locked: ${this.path}`);
          Atomics.wait(wait, 0, 0, 25);
        }
      }
      result = action(this.load());
    } catch (error) {
      operationFailed = true;
      operationFailure = error;
    }
    const cleanupFailures = [];
    if (acquired) {
      try {
        unlinkSync(lock);
      } catch (error) {
        cleanupFailures.push(error);
      }
    }
    try {
      rmSync(owner, { force: true });
    } catch (error) {
      cleanupFailures.push(error);
    }
    if (operationFailed && cleanupFailures.length) {
      throw new AggregateError([operationFailure, ...cleanupFailures], `Ticket execution record operation and lock cleanup failed at ${this.path}`);
    }
    if (operationFailed)
      throw operationFailure;
    if (cleanupFailures.length)
      throw new AggregateError(cleanupFailures, `Ticket execution record lock cleanup failed at ${this.path}`);
    return result;
  }
  save(record) {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${randomUUID()}.tmp`;
    let descriptor;
    let operationFailure;
    try {
      descriptor = openSync(temporary, "wx", 384);
      writeFileSync(descriptor, JSON.stringify(record, null, 2) + "\n");
      fsyncSync(descriptor);
      closeSync(descriptor);
      descriptor = void 0;
      renameSync(temporary, this.path);
    } catch (error) {
      operationFailure = error;
    }
    const cleanupFailures = [];
    if (descriptor !== void 0) {
      try {
        closeSync(descriptor);
      } catch (error) {
        cleanupFailures.push(error);
      }
    }
    try {
      rmSync(temporary, { force: true });
    } catch (error) {
      cleanupFailures.push(error);
    }
    if (operationFailure !== void 0 && cleanupFailures.length) {
      throw new AggregateError([operationFailure, ...cleanupFailures], `Ticket execution record write and cleanup failed at ${this.path}`);
    }
    if (operationFailure !== void 0)
      throw operationFailure;
    if (cleanupFailures.length)
      throw new AggregateError(cleanupFailures, `Ticket execution record cleanup failed at ${this.path}`);
  }
};

// .typescript-build/src/engineering/ticket-execution-tickets.mjs
import { createHash } from "node:crypto";

// .typescript-build/src/engineering/ticket-schema.mjs
import { readFileSync as readFileSync2, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
var NONE = "None (can start immediately)";
var FILE_NAME = /^(\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
var HEADING = /(?:^|\n)# (\d{2}): \S/;
var BLOCKED_BY = /(?:^|\n)\*\*Blocked by:\*\* ([^\n]+)/;
var STATUS = /(?:^|\n)\*\*Status:\*\* \S/;
var CRITERION = /(?:^|\n)- \[[ xX]\] \S/;
var FENCE = /(?:^|\n)\s*```/;
var PATH = /(?<![\p{L}\p{N}_.])(?:\.{1,2}\/|\/)?[\p{L}\p{N}_.-]+(?:\/[\p{L}\p{N}_.-]+)+\.[A-Za-z0-9]{1,5}(?![\p{L}\p{N}_])/u;
var BLOCKER_SEPARATOR = /,|;|\band\b/;
var BLOCKER_NUMBER = /^[0-9]{2}$/;
function ticketBody(text) {
  const lines = text.split("\n");
  const done = lines.findIndex((line) => /^\*\*Done:\*\*/.test(line));
  return lines.slice(0, done < 0 ? lines.length : done).join("\n");
}
function ticketProblems(number, text, body) {
  if (text === null)
    return ["could not read as UTF-8"];
  if (text.includes("\0"))
    return ["contains a NUL character"];
  if (body === null)
    return ["could not read as UTF-8"];
  const problems = [];
  const heading = HEADING.exec(body)?.[1];
  if (heading === void 0) {
    problems.push("heading must be '# NN: title'");
  } else if (Number(heading) !== number) {
    problems.push(`heading number ${heading} does not match file number ${String(number).padStart(2, "0")}`);
  }
  if (!STATUS.test(body))
    problems.push("missing **Status:** line");
  if (!CRITERION.test(body))
    problems.push("needs at least one acceptance criterion as '- [ ] ...'");
  const path = PATH.exec(text)?.[0];
  if (path !== void 0)
    problems.push(`contains a file path: ${path}`);
  if (FENCE.test(text))
    problems.push("contains a code fence; tickets describe behaviour, not code");
  return problems;
}
function validateTickets(texts) {
  const tickets = Object.entries(texts).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).flatMap(([name, text]) => {
    const number = FILE_NAME.exec(name)?.[1];
    return number === void 0 ? [] : [{ name, text, number: Number(number) }];
  });
  if (!tickets.length)
    return { problems: ["no tickets found"], tickets: [] };
  const parsed = tickets.map((ticket) => ({ ...ticket, body: ticket.text === null ? null : ticketBody(ticket.text) }));
  const problems = parsed.flatMap(({ name, number, text, body }) => ticketProblems(number, text, body).map((problem) => `${name}: ${problem}`));
  const numbers = tickets.map(({ number }) => number);
  if (numbers.some((number, index) => number !== index + 1)) {
    problems.push("ticket numbers must be consecutive from 01");
  }
  const known = new Set(numbers);
  const validated = [];
  for (const { name, number, text, body } of parsed) {
    if (text === null)
      continue;
    if (body === null)
      continue;
    const field = BLOCKED_BY.exec(body)?.[1];
    if (field === void 0) {
      problems.push(`${name}: missing **Blocked by:** line`);
      continue;
    }
    const blockers = field.trim() === NONE ? [] : field.split(BLOCKER_SEPARATOR).map((piece) => piece.trim());
    for (const blocker of blockers) {
      if (!BLOCKER_NUMBER.test(blocker)) {
        problems.push(`${name}: blocker '${blocker}' must be a two-digit ticket number`);
      } else if (!known.has(Number(blocker))) {
        problems.push(`${name}: blocker ${blocker} does not exist`);
      } else if (Number(blocker) >= number) {
        problems.push(`${name}: blocker ${blocker} must come before ticket ${String(number).padStart(2, "0")}`);
      }
    }
    validated.push({ name, body, blockers });
  }
  return { problems, tickets: problems.length ? [] : validated };
}
function readTicketMarkdown(folder, onSkip) {
  let names;
  try {
    names = readdirSync(folder).sort();
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT" && error.code !== "ENOTDIR") {
      throw error;
    }
    return {};
  }
  const texts = {};
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (const name of names) {
    if (!name.endsWith(".md"))
      continue;
    if (FILE_NAME.test(name)) {
      try {
        const path = join(folder, name);
        texts[name] = statSync(path).isFile() ? decoder.decode(readFileSync2(path)).replace(/\r\n?/g, "\n") : null;
      } catch {
        texts[name] = null;
      }
    } else {
      onSkip?.(name);
    }
  }
  return texts;
}

// .typescript-build/src/engineering/ticket-execution-tickets.mjs
function fingerprint(value) {
  return createHash("sha256").update(value).digest("hex");
}
function readTickets(directory) {
  const texts = readTicketMarkdown(directory);
  const { problems, tickets: validated } = validateTickets(texts);
  const tickets = validated.map(({ name, body, blockers }) => ({ file: name, body, blockers }));
  return { tickets, problems };
}

// .typescript-build/src/engineering/ticket-execution-command.mjs
import { spawnSync } from "node:child_process";
var runCommand = ([binary, ...args], options) => {
  if (!binary)
    throw new Error("Command is required");
  const result = spawnSync(binary, args, {
    cwd: options.cwd,
    input: options.input,
    stdio: ["pipe", options.stdout ?? "pipe", options.stderr ?? "pipe"],
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024
  });
  if (result.error)
    throw result.error;
  if (result.status === null)
    throw new Error(`Command interrupted by ${result.signal ?? "an unknown signal"}`);
  return { exitCode: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
};

// .typescript-build/src/engineering/ticket-preflight.mjs
var RECEIPT = ".preflight.json";
var isReceipt = (value) => typeof value === "object" && value !== null && !Array.isArray(value) && value.version === 1 && ["feature", "repository", "repository_identity", "design_fingerprint", "plan_fingerprint", "ticket_directory", "ticket_fingerprint"].every((key) => typeof value[key] === "string");
function inside(root, path) {
  const relativePath = relative(root, path);
  if (!relativePath || relativePath === ".." || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath))
    return void 0;
  return relativePath.split(sep).join("/");
}
function ticketScope(directory) {
  const { tickets, problems } = readTickets(directory);
  if (problems.length)
    throw new Error(`ticket graph is invalid: ${problems.join("; ")}`);
  for (const ticket of tickets) {
    if (!lstatSync(resolve(directory, ticket.file)).isFile()) {
      throw new Error(`${ticket.file}: ticket must be a regular file`);
    }
  }
  const scope = tickets.map((ticket) => {
    const lines = ticket.body.split("\n");
    const done = lines.findIndex((line) => /^\*\*Done:\*\*/.test(line));
    const approvedText = lines.slice(0, done < 0 ? lines.length : done).filter((line) => !/^\*\*Status:\*\*/.test(line)).map((line) => line.replace(/^([ \t]*[-*+][ \t]+)\[[ xX]\]/, "$1[ ]")).join("\n");
    return { file: ticket.file, text: approvedText };
  });
  return fingerprint(JSON.stringify(scope));
}
function regularText(path, label) {
  try {
    if (lstatSync(path).isFile())
      return readFileSync3(path, "utf8").replace(/\r\n?/g, "\n");
  } catch (error) {
    throw new Error(`cannot read ${label}: ${errorText(error)}`);
  }
  throw new Error(`${label} must be a regular file`);
}
function approval(status, name) {
  const pattern = new RegExp(`^\\*\\*${name}:\\*\\*[ \\t]*([^\\r\\n]*?)[ \\t]*$`, "gm");
  const matches = [...status.matchAll(pattern)];
  if (!matches.length)
    throw new Error(`status.md is missing **${name}:**`);
  if (matches.length !== 1)
    throw new Error(`status.md must contain exactly one **${name}:** marker`);
  return matches[0]?.[1]?.trim() ?? "";
}
function snapshot(repository, featureArgument) {
  const repositoryPath = realpathSync(repository);
  const featurePath = realpathSync(isAbsolute(featureArgument) ? featureArgument : resolve(repositoryPath, featureArgument));
  const feature = inside(repositoryPath, featurePath);
  if (!feature || !/^\.scratch\/[^/]+$/.test(feature) || !statSync2(featurePath).isDirectory()) {
    throw new Error("feature folder must be a canonical .scratch/<feature> directory inside the current checkout");
  }
  const status = regularText(resolve(featurePath, "status.md"), "status.md");
  const approvals = { design: approval(status, "Design approval"), tickets: approval(status, "Ticket approval") };
  const design = regularText(resolve(featurePath, "design.md"), "design.md");
  if (!design.trim())
    throw new Error("design.md is empty");
  const plan = regularText(resolve(featurePath, "plan.md"), "plan.md");
  if (!/^Run mode: tickets\.$/m.test(plan))
    throw new Error("plan.md must declare `Run mode: tickets.`");
  const ticketDirectories = ["issues", "tasks"].filter((name) => statSync2(resolve(featurePath, name), { throwIfNoEntry: false })?.isDirectory() ?? false);
  if (ticketDirectories.length !== 1) {
    throw new Error(ticketDirectories.length ? "feature folder has ambiguous ticket directories: issues and tasks" : "feature folder must contain an issues/ or tasks/ ticket directory");
  }
  const ticketPath = realpathSync(resolve(featurePath, ticketDirectories[0]));
  if (!inside(featurePath, ticketPath) || !statSync2(ticketPath).isDirectory()) {
    throw new Error("ticket directory must resolve inside the feature folder");
  }
  const ticketFingerprint = ticketScope(ticketPath);
  return {
    approval: approvals,
    snapshot: {
      feature,
      design_fingerprint: fingerprint(design),
      plan_fingerprint: fingerprint(plan),
      ticket_directory: ticketDirectories[0],
      ticket_fingerprint: ticketFingerprint
    }
  };
}
function readReceipt(path) {
  const metadata = receiptStat(path);
  if (!metadata)
    return void 0;
  const owner = typeof process.getuid === "function" ? metadata.uid === process.getuid() : true;
  if (!metadata.isFile() || metadata.nlink !== 1 || !owner) {
    throw new Error("preflight receipt must be a regular file owned by the current user");
  }
  let value;
  try {
    value = JSON.parse(readFileSync3(path, "utf8"));
  } catch (error) {
    throw new Error(`preflight receipt is unreadable: ${errorText(error)}`);
  }
  if (!isReceipt(value))
    throw new Error("preflight receipt has an unsupported format");
  return value;
}
function receiptStat(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")
      return void 0;
    throw error;
  }
}
function compareReceipt(previous, current) {
  if (previous.feature !== current.feature)
    throw new Error("feature folder moved within the checkout; use its recorded location");
  if (previous.design_fingerprint !== current.design_fingerprint)
    throw new Error("approved design changed since preflight");
  if (previous.plan_fingerprint !== current.plan_fingerprint)
    throw new Error("approved plan changed since preflight");
  if (previous.ticket_directory !== current.ticket_directory)
    throw new Error("approved ticket directory changed since preflight");
  if (previous.ticket_fingerprint !== current.ticket_fingerprint)
    throw new Error("approved ticket scope changed since preflight");
}
function runFeaturePreflight(featureArgument, mode = "verify", cwd = process.cwd()) {
  const rootResult = runCommand(["git", "rev-parse", "--show-toplevel"], { cwd });
  if (rootResult.exitCode !== 0)
    throw new Error(`cannot find the current Git checkout: ${rootResult.stderr.trim()}`);
  const repository = realpathSync(rootResult.stdout.trim());
  const commonResult = runCommand(["git", "rev-parse", "--git-common-dir"], { cwd: repository });
  if (commonResult.exitCode !== 0)
    throw new Error(`cannot identify the current Git repository: ${commonResult.stderr.trim()}`);
  const repositoryIdentity = realpathSync(resolve(repository, commonResult.stdout.trim()));
  const { snapshot: current, approval: approvals } = snapshot(repository, featureArgument);
  const featurePath = resolve(repository, current.feature);
  const receiptPath = resolve(featurePath, RECEIPT);
  const receipt = { version: 1, ...current, repository, repository_identity: repositoryIdentity };
  const record = new ExecutionRecord(receiptPath, readReceipt);
  const created = record.locked((previous) => {
    if (mode === "capture") {
      if (approvals.design !== "approved")
        throw new Error("status.md must record design approval before snapshot capture");
      if (previous) {
        if (previous.repository_identity !== repositoryIdentity)
          throw new Error("preflight receipt belongs to a different Git repository");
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
    if (!previous)
      throw new Error(`preflight snapshot is missing; capture it before presenting tickets with: ticket-execution.mjs preflight ${current.feature} --snapshot`);
    if (previous.repository_identity !== repositoryIdentity)
      throw new Error("preflight receipt belongs to a different Git repository");
    compareReceipt(previous, current);
    if (approvals.design !== "approved")
      throw new Error("status.md must record **Design approval:** approved");
    if (approvals.tickets !== "approved")
      throw new Error("status.md must record **Ticket approval:** approved");
    return false;
  });
  return { feature: current.feature, created };
}
function main(args) {
  if (args[0] !== "preflight" || args.length !== 2 && args.length !== 3 || args.length === 3 && args[2] !== "--snapshot") {
    console.error("usage: ticket-execution.mjs preflight <feature-folder> [--snapshot]");
    return 2;
  }
  try {
    const snapshot2 = args[2] === "--snapshot";
    const result = runFeaturePreflight(args[1], snapshot2 ? "capture" : "verify");
    if (snapshot2)
      console.log(`Feature preflight snapshot ${result.created ? "captured" : "matches"}: ${result.feature}`);
    else
      console.log(`Feature preflight passed: ${result.feature}`);
    return 0;
  } catch (error) {
    console.error(`Feature preflight blocked: ${errorText(error)}`);
    return 1;
  }
}
if (import.meta.main)
  process.exitCode = main(process.argv.slice(2));
export {
  runFeaturePreflight
};
