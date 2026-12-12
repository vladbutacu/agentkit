import { createRequire as requireForBundle } from "node:module"; const require = requireForBundle(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/shebang-regex/index.js
var require_shebang_regex = __commonJS({
  "node_modules/shebang-regex/index.js"(exports, module) {
    "use strict";
    module.exports = /^#!(.*)/;
  }
});

// node_modules/shebang-command/index.js
var require_shebang_command = __commonJS({
  "node_modules/shebang-command/index.js"(exports, module) {
    "use strict";
    var shebangRegex = require_shebang_regex();
    module.exports = (string = "") => {
      const match = string.match(shebangRegex);
      if (!match) {
        return null;
      }
      const [path3, argument] = match[0].replace(/#! ?/, "").split(" ");
      const binary = path3.split("/").pop();
      if (binary === "env") {
        return argument;
      }
      return argument ? `${binary} ${argument}` : binary;
    };
  }
});

// .typescript-build/src/installer/install.mjs
import { existsSync as existsSync20, readdirSync as readdirSync11, statSync as statSync11 } from "node:fs";
import { dirname as dirname14, join as join43 } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import { parseArgs } from "node:util";

// .typescript-build/src/installer/updates/archive-update.mjs
import { createHash as createHash3 } from "node:crypto";
import { chmodSync as chmodSync2, lstatSync as lstatSync4, mkdirSync as mkdirSync2, mkdtempSync as mkdtempSync2, readFileSync as readFileSync3, readdirSync as readdirSync4, realpathSync as realpathSync4, renameSync as renameSync2, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { basename as basename2, dirname as dirname2, join as join6 } from "node:path";

// .typescript-build/src/installer/updates/archive-assets.mjs
import { createHash } from "node:crypto";
import { lstatSync as lstatSync2, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join as join2, resolve as resolve2 } from "node:path";
import { gunzipSync } from "node:zlib";

// .typescript-build/hooks/runtime/process.mjs
import { spawnSync as spawnSync2 } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";

// node_modules/cross-spawn/src/index.js
import cp from "child_process";

// node_modules/cross-spawn/src/parse.js
import path2 from "path";

// node_modules/cross-spawn/src/util/command.js
import fs from "fs";
import path from "path";
import url from "url";

// node_modules/path-key/index.js
function pathKey(options2 = {}) {
  const {
    env = process.env,
    platform = process.platform
  } = options2;
  if (platform !== "win32") {
    return "PATH";
  }
  return Object.keys(env).reverse().find((key) => key.toUpperCase() === "PATH") || "Path";
}

// node_modules/cross-spawn/src/util/command.js
var isWin = process.platform === "win32";
var pathSeparatorRegExp = isWin ? /[\\/]/ : /\//;
var defaultPathExt = ".EXE;.CMD;.BAT;.COM";
function isUrl(value) {
  return value != null && typeof value === "object" && typeof value.href === "string" && typeof value.protocol === "string";
}
function getCwd(options2) {
  if (isUrl(options2.cwd)) {
    return options2.cwd.protocol === "file:" ? url.fileURLToPath(options2.cwd.href) : null;
  }
  return options2.cwd ?? process.cwd();
}
function getSearchDirs(command, cwd, env) {
  if (pathSeparatorRegExp.test(command)) {
    return [""];
  }
  const pathEnv = env[pathKey({ env })] || process.env[pathKey()] || "";
  const pathEntries = pathEnv.split(path.delimiter);
  return isWin ? [cwd, ...pathEntries] : pathEntries;
}
function getPathExt(env) {
  const key = Object.keys(env).find((name) => name.toUpperCase() === "PATHEXT");
  return (key && env[key] || process.env.PATHEXT || defaultPathExt).split(path.delimiter);
}
function getExtensions(command, pathExt, withoutPathExt) {
  if (!isWin || withoutPathExt) {
    return [""];
  }
  return path.basename(command).includes(".") && pathExt[0] !== "" ? ["", ...pathExt] : pathExt;
}
function isExecutable(file2, pathExt, withoutPathExt) {
  const stat3 = fs.statSync(file2, { throwIfNoEntry: false });
  if (!stat3 || !stat3.isFile()) {
    return false;
  }
  if (!isWin) {
    try {
      fs.accessSync(file2, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  return withoutPathExt || pathExt.some((ext) => ext === "" || file2.toLowerCase().endsWith(ext.toLowerCase()));
}
function resolveCommandAttempt(parsed, withoutPathExt) {
  const cwd = getCwd(parsed.options);
  if (cwd == null) {
    return void 0;
  }
  const env = parsed.options.env || process.env;
  const pathExt = getPathExt(env);
  const extensions = getExtensions(parsed.command, pathExt, withoutPathExt);
  for (const dir of getSearchDirs(parsed.command, cwd, env)) {
    const base = path.resolve(cwd, dir.replace(/^"(.*)"$/, "$1"), parsed.command);
    const file2 = extensions.map((ext) => base + ext).find((candidate) => isExecutable(candidate, pathExt, withoutPathExt));
    if (file2) {
      return file2;
    }
  }
  return void 0;
}
function resolveCommand(parsed) {
  return resolveCommandAttempt(parsed) || resolveCommandAttempt(parsed, true);
}

// node_modules/cross-spawn/src/util/escape.js
var metaCharsRegExp = /([()\][!^"`<>&|;, *?])/g;
function escapePercent(arg) {
  return arg.replace(/%/g, "%%cd:~,%");
}
function quoteArgument(arg, escapedQuote) {
  let quoted = '"';
  let backslashes = 0;
  for (const char of arg) {
    if (char === "\\") {
      backslashes += 1;
      continue;
    }
    if (char === '"') {
      quoted += "\\".repeat(backslashes * 2) + escapedQuote;
    } else {
      quoted += "\\".repeat(backslashes) + char;
    }
    backslashes = 0;
  }
  return `${quoted}${"\\".repeat(backslashes * 2)}"`;
}
function escapeCommand(arg) {
  return `"${arg}"`;
}
function escapeArgument(arg) {
  arg = `${arg}`;
  arg = quoteArgument(arg, '\\"');
  arg = arg.replace(metaCharsRegExp, "^$1");
  arg = escapePercent(arg);
  return arg;
}
function escapeBatchArgument(arg) {
  arg = `${arg}`;
  arg = quoteArgument(arg, '""');
  arg = escapePercent(arg);
  return arg;
}

// node_modules/cross-spawn/src/util/validate.js
var lineBreakRegExp = /[\r\n]/;
var doubleQuoteRegExp = /"/;
var caretOrPercentRegExp = /[\^%]/;
var trailingDotOrWhitespaceRegExp = /[.\s]$/;
function createInvalidValueError(message) {
  return Object.assign(new TypeError(message), { code: "ERR_INVALID_ARG_VALUE" });
}
function assertValidCommand(command) {
  if (lineBreakRegExp.test(command)) {
    throw createInvalidValueError("The command cannot contain line breaks on Windows");
  }
  if (doubleQuoteRegExp.test(command)) {
    throw createInvalidValueError("The command cannot contain double quotes on Windows, pass its path without quotes");
  }
  if (caretOrPercentRegExp.test(command)) {
    throw createInvalidValueError("The command and the file it resolves to cannot contain ^ or % on Windows");
  }
  if (trailingDotOrWhitespaceRegExp.test(command)) {
    throw createInvalidValueError("The command cannot end with a dot or whitespace on Windows");
  }
}
function assertValidArgument(arg) {
  if (lineBreakRegExp.test(`${arg}`)) {
    throw createInvalidValueError("Arguments cannot contain line breaks when executed through cmd.exe");
  }
}

// node_modules/cross-spawn/src/util/shebang.js
var import_shebang_command = __toESM(require_shebang_command(), 1);
import fs2 from "fs";
function readShebang(command) {
  const size = 150;
  const buffer = Buffer.alloc(size);
  let fd;
  let bytesRead = 0;
  try {
    fd = fs2.openSync(command, "r");
    bytesRead = fs2.readSync(fd, buffer, 0, size, 0);
  } catch (e) {
  } finally {
    if (fd !== void 0) {
      try {
        fs2.closeSync(fd);
      } catch (e) {
      }
    }
  }
  return (0, import_shebang_command.default)(buffer.subarray(0, bytesRead).toString());
}

// node_modules/cross-spawn/src/parse.js
var isWin2 = process.platform === "win32";
var isExecutableRegExp = /\.(?:com|exe)$/i;
var isBatchFileRegExp = /\.(?:bat|cmd)$/i;
function resolveFiles(parsed) {
  parsed.commandFile = resolveCommand(parsed);
  parsed.executableFile = parsed.commandFile;
  const shebang = parsed.commandFile && readShebang(parsed.commandFile);
  if (shebang) {
    parsed.args.unshift(parsed.commandFile);
    parsed.command = shebang;
    parsed.executableFile = resolveCommand(parsed);
  }
}
function isBatchFile(file2) {
  return Boolean(file2) && isBatchFileRegExp.test(file2);
}
function parseNonShell(parsed) {
  if (!isWin2) {
    return parsed;
  }
  assertValidCommand(parsed.command);
  resolveFiles(parsed);
  if (!parsed.commandFile) {
    return parsed;
  }
  [parsed.command, parsed.commandFile, parsed.executableFile].filter(Boolean).forEach((file2) => assertValidCommand(file2));
  const needsShell = !isExecutableRegExp.test(parsed.executableFile);
  if (parsed.options.forceShell || needsShell) {
    parsed.command = path2.normalize(parsed.command);
    parsed.args.forEach((arg) => assertValidArgument(arg));
    if (isBatchFile(parsed.executableFile)) {
      parsed.command = escapeCommand(parsed.executableFile);
      parsed.args = parsed.args.map((arg) => escapeBatchArgument(arg));
    } else {
      parsed.command = escapeCommand(parsed.command);
      parsed.args = parsed.args.map((arg) => escapeArgument(arg));
    }
    const shellCommand = [parsed.command].concat(parsed.args).join(" ");
    parsed.args = ["/d", "/q", "/e:on", "/v:off", "/s", "/c", `"${shellCommand}"`];
    parsed.command = process.env.comspec || "cmd.exe";
    parsed.options.windowsVerbatimArguments = true;
  }
  return parsed;
}
function parse(command, args2, options2) {
  if (args2 && !Array.isArray(args2)) {
    options2 = args2;
    args2 = null;
  }
  args2 = args2 ? args2.slice(0) : [];
  options2 = Object.assign({}, options2);
  const parsed = {
    command,
    args: args2,
    options: options2,
    commandFile: void 0,
    executableFile: void 0,
    original: {
      command,
      args: args2
    }
  };
  return options2.shell ? parsed : parseNonShell(parsed);
}

// node_modules/cross-spawn/src/index.js
function spawn(command, args2, options2) {
  const parsed = parse(command, args2, options2);
  return cp.spawn(parsed.command, parsed.args, parsed.options);
}
function spawnSync(command, args2, options2) {
  const parsed = parse(command, args2, options2);
  return cp.spawnSync(parsed.command, parsed.args, parsed.options);
}

// .typescript-build/hooks/runtime/process.mjs
function executable(command, searchPath2 = process.env.PATH) {
  const extensions = process.platform === "win32" && !/\.[^/\\]+$/.test(command) ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  for (const directory of (searchPath2 ?? "").split(delimiter).filter(Boolean)) {
    for (const suffix of extensions) {
      const candidate = resolve(directory, command + suffix);
      try {
        if (statSync(candidate).isFile()) {
          accessSync(candidate, constants.X_OK);
          return candidate;
        }
      } catch {
      }
    }
  }
  return void 0;
}
var isWindowsExecutable = (program) => /\.(?:exe|com)$/i.test(program);
function spawnOnHost(command, args2, options2) {
  if (process.platform !== "win32")
    return spawnSync2(command, args2, options2);
  const program = executable(command) ?? command;
  if (isWindowsExecutable(program))
    return spawnSync2(program, args2, options2);
  if ([program, ...args2].some((argument) => /[\r\n]/.test(argument))) {
    throw new Error("Windows command interpreters cannot safely receive multiline arguments.");
  }
  return spawnSync(program, [...args2], options2);
}
function splitCommand(command, windows = process.platform === "win32") {
  const words = [];
  let quote = "";
  let word = "";
  let started = false;
  for (let index = 0; index < command.length; index++) {
    const character = command[index];
    if (character === void 0)
      break;
    if (character === "\\" && !windows && quote !== "'") {
      const next = command[++index];
      if (next === void 0)
        throw new Error("No escaped character");
      if (quote === '"' && next !== "\\" && next !== '"')
        word += "\\";
      word += next;
    } else if (quote) {
      if (character === quote) {
        quote = "";
      } else
        word += character;
    } else if (/^[ \t\r\n]$/.test(character)) {
      if (started)
        words.push(word);
      word = "";
      started = false;
      continue;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else
      word += character;
    started = true;
  }
  if (quote)
    throw new Error("No closing quotation");
  if (started)
    words.push(word);
  return words;
}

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

// .typescript-build/src/installer/installer-commands.mjs
import { existsSync, lstatSync, realpathSync, statSync as statSync2 } from "node:fs";
import { join } from "node:path";
function shellQuote(part) {
  return /^[a-zA-Z0-9_@%+=:,./-]+$/.test(part) ? part : `'${part.replaceAll("'", `'"'"'`)}'`;
}
function commandLine(args2) {
  return args2.map((part) => process.platform === "win32" ? `"${part}"` : shellQuote(part)).join(" ");
}
function run(command, args2) {
  const result = runStatus(command, args2);
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${command}${result.diagnostic ? `: ${result.diagnostic}` : ""}`, {
      cause: result.error
    });
  }
  return result.stdout.trim();
}
function runStatus(command, args2) {
  const result = spawnOnHost(command, args2, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 6e5,
    windowsHide: true
  });
  const diagnostic = result.error ? `spawn error ${"code" in result.error ? String(result.error.code) : "unknown"}` : result.stderr.trim().replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@").replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
  return { status: result.status ?? -1, stdout: result.stdout ?? "", diagnostic, error: result.error };
}
function verifiedGitDirectoryArgs(directory) {
  const root = realpathSync(directory);
  const metadata = join(root, ".git");
  if (!existsSync(metadata) || process.env.GIT_COMMON_DIR)
    throw new Error(`No verified Git checkout at ${root}`);
  const checkout2 = ["-C", root];
  const [top, discovered, expected, extra] = run("git", [
    ...checkout2,
    "rev-parse",
    "--show-toplevel",
    "--absolute-git-dir",
    "--resolve-git-dir",
    metadata
  ]).split(/\r?\n/);
  const samePath = (left, right) => {
    const a = statSync2(left, { bigint: true });
    const b = statSync2(right, { bigint: true });
    return a.dev === b.dev && a.ino === b.ino;
  };
  if (!top || !discovered || !expected || extra !== void 0 || !samePath(top, root) || !samePath(discovered, expected)) {
    throw new Error(`Git resolved a different checkout for ${root}`);
  }
  return checkout2;
}
function gitOrigin(directory) {
  const root = realpathSync(directory);
  if (!lstatSync(join(root, ".git"), { throwIfNoEntry: false }))
    return void 0;
  const result = runStatus("git", [...verifiedGitDirectoryArgs(directory), "config", "--get", "remote.origin.url"]);
  if (result.status === 0)
    return result.stdout.trim() || void 0;
  if (result.status === 1 && !result.diagnostic && !result.error)
    return void 0;
  throw new Error(`Could not read Git origin for ${directory} (exit ${result.status})${result.diagnostic ? `: ${result.diagnostic}` : ""}`, {
    cause: result.error
  });
}

// .typescript-build/src/installer/updates/releases.mjs
function version(value) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
  if (!match)
    return void 0;
  const parsed = [Number(match[1]), Number(match[2]), Number(match[3])];
  return parsed.every(Number.isSafeInteger) ? parsed : void 0;
}
function compareVersions(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}
function describe(checkout2, ...args2) {
  const result = runStatus("git", [...checkout2, "describe", "--tags", ...args2]);
  if (result.status === 0)
    return result.stdout.trim();
  const diagnostic = result.diagnostic ?? `git exited ${result.status}`;
  if ((args2.includes("--exact-match") || args2.includes("--abbrev=0")) && /no tag exactly matches|no names found/i.test(diagnostic))
    return void 0;
  throw new Error(`Git describe failed (${result.status}): ${diagnostic}`, { cause: result.error });
}
function exactTag(repo) {
  return describe(verifiedGitDirectoryArgs(repo), "--exact-match", "HEAD");
}
function exactCheckoutTag(checkout2) {
  return describe(checkout2, "--exact-match", "HEAD");
}
function shellQuote2(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}
function isGitAncestor(git, ancestor, descendant, context) {
  const result = runStatus("git", [...git, "merge-base", "--is-ancestor", ancestor, descendant]);
  if (result.status === 0)
    return true;
  if (result.status === 1)
    return false;
  throw new Error(`${context} (${result.status}): ${result.diagnostic ?? "unknown error"}`, { cause: result.error });
}
function publishedReleases(git) {
  const releases2 = /* @__PURE__ */ new Map();
  for (const line of run("git", [...git, "ls-remote", "--tags", "origin"]).split(/\r?\n/)) {
    const match = /^([a-f0-9]{40}|[a-f0-9]{64})\s+refs\/tags\/(v\d+\.\d+\.\d+)(\^\{\})?$/.exec(line);
    const commit = match?.[1];
    const tag = match?.[2];
    if (!commit || !tag)
      continue;
    const parsed = version(tag.slice(1));
    if (parsed && (match?.[3] || !releases2.has(tag)))
      releases2.set(tag, { tag, commit, version: parsed });
  }
  return [...releases2.values()].sort((a, b) => compareVersions(b.version, a.version));
}
function latestPublishedRelease(git, releases2 = publishedReleases(git)) {
  return releases2.find(({ commit }) => isGitAncestor(git, commit, "refs/remotes/origin/main", `Could not check whether ${commit} is on origin/main`));
}

// .typescript-build/src/installer/updates/archive-assets.mjs
var repository = "VladButacu/agentkit";
var releases = `https://api.github.com/repos/${repository}/releases`;
var archive = "agentkit.tar.gz";
var digestPattern = /^sha256:[a-f0-9]{64}$/;
var maxArchiveSize = 32 * 1024 * 1024;
var maxTarSize = 64 * 1024 * 1024;
var assetHosts = /* @__PURE__ */ new Set(["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"]);
function validSize(size) {
  return typeof size === "number" && Number.isSafeInteger(size) && size > 0 && size <= maxArchiveSize;
}
async function fetchReleaseFile(url2, fetcher, asset = false) {
  const signal = AbortSignal.timeout(3e4);
  const headers = asset ? { "User-Agent": "Agentkit" } : {
    "User-Agent": "Agentkit",
    Accept: "application/vnd.github+json"
  };
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await fetcher(url2, { redirect: "manual", signal, headers });
    if (response.ok)
      return response;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (response.status < 300 || response.status >= 400 || !location) {
      throw new Error(`GitHub returned HTTP ${response.status} while reading the Agentkit release.`);
    }
    url2 = new URL(location, url2);
    if (!asset || url2.protocol !== "https:" || url2.port || url2.username || url2.password || !assetHosts.has(url2.hostname)) {
      throw new Error("Unexpected redirect while reading the Agentkit release.");
    }
  }
  throw new Error("Too many redirects while reading the Agentkit release.");
}
async function bytes(response, limit) {
  const reader = response.body?.getReader();
  if (!reader)
    throw new Error("The Agentkit release response was empty.");
  const chunks = [];
  let size = 0;
  try {
    for (; ; ) {
      const chunk = await reader.read();
      if (chunk.done)
        return Buffer.concat(chunks, size);
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error("The Agentkit release response exceeded its size limit.");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
}
async function releaseMetadata(url2, fetcher, expected) {
  const release = JSON.parse((await bytes(await fetchReleaseFile(url2, fetcher), 2 * 1024 * 1024)).toString());
  const version2 = isRecord(release) && typeof release.tag_name === "string" && release.tag_name.startsWith("v") ? release.tag_name.slice(1) : "";
  if (!isRecord(release) || release.draft !== false || release.prerelease !== false || release.immutable !== true || !version(version2) || expected !== void 0 && version2 !== expected) {
    throw new Error(`GitHub did not return an immutable stable Agentkit release${expected ? ` for v${expected}` : ""}.`);
  }
  const assets = Array.isArray(release.assets) ? release.assets.filter((value) => isRecord(value) && value.name === archive) : [];
  const asset = assets[0];
  if (assets.length !== 1 || !isRecord(asset) || asset.state !== "uploaded" || !validSize(asset.size) || typeof asset.digest !== "string" || !digestPattern.test(asset.digest)) {
    throw new Error(`Agentkit v${version2} does not have a verifiable ${archive} asset.`);
  }
  return { version: version2, digest: asset.digest, size: asset.size };
}
function latestArchive(fetcher = fetch) {
  return releaseMetadata(new URL(`${releases}/latest`), fetcher);
}
async function publishedArchive(version2, fetcher = fetch) {
  if (!version(version2))
    throw new Error("Invalid Agentkit release version.");
  return releaseMetadata(new URL(`${releases}/tags/v${version2}`), fetcher, version2);
}
function tar(directory, args2) {
  const result = spawnOnHost("tar", args2, {
    cwd: directory,
    encoding: "utf8",
    timeout: 3e4,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
    env: { ...process.env, TAR_OPTIONS: "", LC_ALL: "C", COPYFILE_DISABLE: "1" }
  });
  if (result.error && "code" in result.error && result.error.code === "ENOENT") {
    throw new Error("Install tar before updating an extracted Agentkit archive.");
  }
  if (result.error || result.status !== 0 || result.stderr.trim()) {
    const operation = args2.some((argument) => argument.startsWith("-t")) ? "list" : "extract";
    const diagnostic = result.error ? `spawn error ${"code" in result.error ? String(result.error.code) : "unknown"}` : result.stderr.trim().replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@").replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
    throw new Error(`Could not ${operation} the verified Agentkit archive (exit ${result.status ?? -1}): ${diagnostic || "tar reported an error"}.`, {
      cause: result.error
    });
  }
  return result.stdout.replace(/\r?\n$/, "");
}
function checkTar(directory, file2) {
  const names3 = tar(directory, ["-tf", file2]).split(/\r?\n/);
  const entries = tar(directory, ["-tvf", file2]).split(/\r?\n/);
  const seen = /* @__PURE__ */ new Set();
  if (names3.length !== entries.length)
    throw new Error("The Agentkit archive directory listing is invalid.");
  for (const [index, name] of names3.entries()) {
    const relative5 = name.replace(/\/$/, "");
    const parts = relative5.split("/");
    if (parts[0] !== "agentkit" || parts.some((part) => !/^[a-zA-Z0-9._-][a-zA-Z0-9._ -]*$/.test(part) || /[. ]$/.test(part) || /^(?:\.git|(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\..*)?)$/i.test(part)) || seen.has(relative5.toLowerCase())) {
      throw new Error("The Agentkit archive contains an unsafe or duplicate path.");
    }
    const entry2 = entries[index] ?? "";
    const kind = name.endsWith("/") ? "d" : "-";
    if (entry2[0] !== kind || !entry2.endsWith(` ${name}`) || !/^[drwx-]+$/.test(entry2.slice(0, 10)) || relative5 === "agentkit" && kind !== "d") {
      throw new Error("The Agentkit archive must contain only regular files and directories.");
    }
    seen.add(relative5.toLowerCase());
  }
  if (!seen.has("agentkit"))
    throw new Error("The Agentkit archive package root is missing.");
}
async function stageArchive(release, directory, fetcher = fetch) {
  if (!version(release.version) || !digestPattern.test(release.digest) || !validSize(release.size)) {
    throw new Error("The Agentkit archive metadata is invalid.");
  }
  const stage = resolve2(directory);
  if (!lstatSync2(stage, { throwIfNoEntry: false })?.isDirectory() || readdirSync(stage).length) {
    throw new Error("The Agentkit archive needs an empty staging directory.");
  }
  const asset = new URL(`https://github.com/${repository}/releases/download/v${release.version}/${archive}`);
  const contents = await bytes(await fetchReleaseFile(asset, fetcher, true), release.size);
  if (contents.length !== release.size)
    throw new Error("The downloaded Agentkit archive had the wrong size.");
  if (`sha256:${createHash("sha256").update(contents).digest("hex")}` !== release.digest) {
    throw new Error("The downloaded Agentkit archive did not match its SHA-256 digest.");
  }
  const file2 = join2(stage, "verified.tar");
  writeFileSync(file2, gunzipSync(contents, { maxOutputLength: maxTarSize }), { flag: "wx", mode: 384 });
  const root = join2(stage, "agentkit");
  let stagingError;
  try {
    checkTar(stage, file2);
    tar(stage, ["--no-same-owner", "--no-same-permissions", "--no-xattrs", "--no-acls", "-xkf", file2]);
    const manifest = JSON.parse(readFileSync(join2(root, ".codex-plugin", "plugin.json"), "utf8"));
    if (readFileSync(join2(root, ".agentkit-package"), "utf8").trim() !== "agentkit" || !isRecord(manifest) || manifest.name !== "agentkit" || manifest.version !== release.version) {
      throw new Error("The archive package version did not match the Agentkit release.");
    }
    return root;
  } catch (error) {
    stagingError = error;
    throw error;
  } finally {
    try {
      rmSync(file2, { force: true });
    } catch (cleanupError) {
      const path3 = `Could not remove staged Agentkit archive ${file2}`;
      if (stagingError === void 0)
        throw new Error(`${path3}.`, { cause: cleanupError });
      const detail = (error) => error instanceof Error ? error.message : String(error);
      throw new AggregateError([stagingError, cleanupError], `Could not stage the verified Agentkit archive: ${detail(stagingError)}. ${path3}: ${detail(cleanupError)}.`);
    }
  }
}

// .typescript-build/src/installer/files.mjs
import { chmodSync, copyFileSync, cpSync, existsSync as existsSync2, lstatSync as lstatSync3, mkdirSync, mkdtempSync, readdirSync as readdirSync2, readFileSync as readFileSync2, readlinkSync, realpathSync as realpathSync2, renameSync, rmSync as rmSync2, statSync as statSync3, symlinkSync, unlinkSync, writeFileSync as writeFileSync2 } from "node:fs";
import { createHash as createHash2 } from "node:crypto";
import { basename, dirname, isAbsolute, join as join3, relative, resolve as resolve3, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
var marker = ".agentkit-source";
var InvalidJsonContentError = class extends Error {
  constructor(path3, cause) {
    super(`Invalid JSON object: ${path3}`, { cause });
    this.name = "InvalidJsonContentError";
  }
};
function readJson(path3) {
  let text;
  try {
    text = readFileSync2(path3, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      return {};
    throw error;
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new InvalidJsonContentError(path3, error);
  }
  if (!isRecord(value))
    throw new InvalidJsonContentError(path3, new TypeError("Expected a JSON object"));
  return value;
}
function readText(path3) {
  return readFileSync2(path3, "utf8").replace(/\r\n?/g, "\n");
}
function isLink(path3) {
  return lstatSync3(path3, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}
function present(path3) {
  return lstatSync3(path3, { throwIfNoEntry: false }) !== void 0;
}
function resolved(path3) {
  try {
    return realpathSync2(path3);
  } catch {
    return resolve3(path3);
  }
}
function resolvedWithMissing(path3) {
  let current = resolve3(path3);
  const missing = [];
  while (!lstatSync3(current, { throwIfNoEntry: false })) {
    const parent = dirname(current);
    if (parent === current)
      throw new Error(`Cannot resolve path: ${path3}`);
    missing.unshift(basename(current));
    current = parent;
  }
  return resolve3(realpathSync2(current), ...missing);
}
function within(path3, root) {
  const suffix = relative(root, path3);
  return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`);
}
function filterHookGroups(groups, remove) {
  return groups.flatMap((group) => {
    if (!isRecord(group) || !Array.isArray(group.hooks))
      return [group];
    const hooks2 = group.hooks.filter((hook) => !remove(hook));
    if (hooks2.length === group.hooks.length)
      return [group];
    return hooks2.length ? [{ ...group, hooks: hooks2 }] : [];
  });
}
function readTargetSource(target) {
  if (isLink(target))
    return resolved(resolve3(dirname(target), readlinkSync(target)));
  const origin = join3(target, marker);
  if (statSync3(origin, { throwIfNoEntry: false })?.isFile())
    return resolved(readText(origin).trim());
  return void 0;
}
function removeManagedTarget(target) {
  if (isLink(target))
    unlinkSync(target);
  else
    rmSync2(target, { recursive: true });
}
function skills(root) {
  if (!statSync3(root, { throwIfNoEntry: false })?.isDirectory())
    return {};
  return Object.fromEntries(readdirSync2(root).sort().flatMap((name) => {
    const directory = join3(root, name);
    return statSync3(join3(directory, "SKILL.md"), { throwIfNoEntry: false })?.isFile() ? [[name, directory]] : [];
  }));
}
var linkFallbackCodes = /* @__PURE__ */ new Set(["EACCES", "EPERM", "ENOSYS", "ENOTSUP", "EOPNOTSUPP"]);
function unavailableLink(error) {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" && linkFallbackCodes.has(error.code);
}
var ReportableError = class extends Error {
};
var ManagedTargetConflict = class extends ReportableError {
  constructor(target) {
    super(`Refusing to replace existing content: ${target}`);
  }
};
var InstallerFiles = class {
  backup;
  home;
  repo;
  state;
  data;
  dryRun;
  constructor(home, repo, state, data, dryRun = false) {
    this.home = home;
    this.repo = repo;
    this.state = state;
    this.data = data;
    this.dryRun = dryRun;
    this.backup = join3(state, "backups", `${(/* @__PURE__ */ new Date()).toISOString().replaceAll(/[:.]/g, "-")}-${process.pid}`);
  }
  writeJson(path3, value, hostRoot) {
    this.validateNativePath(path3, hostRoot);
    if (!isLink(path3) && existsSync2(path3) && isDeepStrictEqual(readJson(path3), value))
      return;
    this.writeText(path3, JSON.stringify(value, null, 2) + "\n", hostRoot);
  }
  writeStateJson(name, value) {
    if (this.dryRun)
      return;
    if (!/^[a-z][a-z0-9-]*\.json(?![\s\S])/u.test(name))
      throw new Error(`Invalid installer state file: ${name}`);
    this.writeFile(join3(this.state, name), JSON.stringify(value, null, 2) + "\n", false);
  }
  writeText(path3, text, hostRoot) {
    this.writeFile(path3, text, true, hostRoot);
  }
  validateNativePath(path3, hostRoot) {
    this.validateNativeParent(path3, hostRoot);
    if (hostRoot && isLink(path3))
      throw new Error(`Refusing to rewrite symlinked native configuration: ${path3}`);
  }
  validateNativeParent(path3, hostRoot) {
    if (!hostRoot)
      return;
    const target = resolve3(path3);
    const lexicalRoot = resolve3(hostRoot);
    if (!within(target, lexicalRoot))
      throw new Error(`Native configuration is outside its configured root: ${path3}`);
    const canonicalRoot = resolvedWithMissing(lexicalRoot);
    const canonicalParent = resolvedWithMissing(dirname(target));
    if (!within(canonicalParent, canonicalRoot)) {
      throw new Error(`Native configuration parent escapes its configured root: ${path3}`);
    }
  }
  writeFile(path3, text, backup, hostRoot) {
    if (backup)
      this.validateNativePath(path3, hostRoot);
    const old = lstatSync3(path3, { throwIfNoEntry: false });
    const kind = backup ? "native configuration" : "installer state";
    if (old?.isSymbolicLink())
      throw new Error(`Refusing to rewrite symlinked ${kind}: ${path3}`);
    if (old && !old.isFile())
      throw new Error(`Expected a regular ${kind} file: ${path3}`);
    if (old && readText(path3) === text)
      return;
    if (backup)
      console.log(`Update ${path3}`);
    if (this.dryRun)
      return;
    if (backup && old) {
      const suffix = within(resolve3(path3), resolve3(this.home)) ? relative(resolve3(this.home), resolve3(path3)) : this.externalBackupSuffix(path3, hostRoot);
      const destination = join3(this.backup, suffix);
      mkdirSync(dirname(destination), { mode: 448, recursive: true });
      if (!existsSync2(destination)) {
        copyFileSync(path3, destination);
        chmodSync(destination, 384);
      }
    }
    mkdirSync(dirname(path3), { recursive: true });
    const temporary = mkdtempSync(join3(dirname(path3), ".agentkit-"));
    let operationFailure;
    let operationFailed = false;
    try {
      const pending = join3(temporary, basename(path3));
      writeFileSync2(pending, text, { encoding: "utf8", mode: old ? old.mode & 511 : 384 });
      renameSync(pending, path3);
    } catch (error) {
      operationFailed = true;
      operationFailure = error;
    }
    try {
      rmSync2(temporary, { recursive: true, force: true });
    } catch (cleanupError) {
      if (operationFailed) {
        throw new AggregateError([operationFailure, cleanupError], `Could not publish ${path3} or clean its staging directory ${temporary}`);
      }
      throw new Error(`Could not clean staging directory ${temporary} after publishing ${path3}`, { cause: cleanupError });
    }
    if (operationFailed)
      throw operationFailure;
  }
  externalBackupSuffix(path3, hostRoot) {
    if (!hostRoot)
      throw new Error(`Cannot back up native configuration outside the home: ${path3}`);
    const root = resolve3(hostRoot);
    const target = resolve3(path3);
    const suffix = relative(root, target);
    if (!within(target, root) || !suffix || isAbsolute(suffix)) {
      throw new Error(`Native configuration is outside its configured root: ${path3}`);
    }
    const canonicalRoot = resolvedWithMissing(root);
    const key = createHash2("sha256").update(canonicalRoot).digest("hex");
    return join3("external", key, suffix);
  }
  removeFile(path3, hostRoot) {
    this.validateNativeParent(path3, hostRoot);
    console.log(`Remove ${path3}`);
    if (!this.dryRun)
      unlinkSync(path3);
  }
  owned(target) {
    const origin = readTargetSource(target);
    return origin !== void 0 && [this.repo, join3(this.data, "plugins")].some((root) => within(origin, resolved(root)));
  }
  removeOwned(target) {
    if (!this.owned(target))
      return;
    console.log(`Remove ${target}`);
    if (!this.dryRun)
      removeManagedTarget(target);
  }
  syncManagedTargets(root, sources) {
    for (const name of Object.keys(sources)) {
      const target = join3(root, name);
      if (present(target) && !this.owned(target))
        throw new ManagedTargetConflict(target);
    }
    const keep = new Set(Object.keys(sources));
    if (existsSync2(root)) {
      for (const name of readdirSync2(root).sort()) {
        const target = join3(root, name);
        if (!keep.has(name))
          this.removeOwned(target);
      }
    }
    for (const [name, source] of Object.entries(sources)) {
      this.syncManagedTarget(join3(root, name), source);
    }
  }
  syncManagedTarget(target, source, delivery = "link") {
    if (present(target) && !this.owned(target))
      throw new ManagedTargetConflict(target);
    if (delivery === "link" && isLink(target) && readTargetSource(target) === resolved(source))
      return;
    console.log(`${delivery === "link" ? "Link" : "Copy"} ${target}`);
    if (this.dryRun)
      return;
    const root = dirname(target);
    mkdirSync(root, { recursive: true });
    const temporary = mkdtempSync(join3(root, ".agentkit-"));
    let removeTemporary = true;
    let operationFailure;
    let operationFailed = false;
    try {
      const pending = join3(temporary, "link");
      let copy = delivery === "copy";
      if (!copy) {
        try {
          symlinkSync(resolve3(source), pending, process.platform === "win32" ? "junction" : "dir");
        } catch (linkError) {
          if (!unavailableLink(linkError))
            throw linkError;
          copy = true;
          console.log(`PENDING: links are unavailable here, so ${target} is a copy; rerun the installer after each update`);
          try {
            cpSync(source, pending, { dereference: true, recursive: true, errorOnExist: true });
            writeFileSync2(join3(pending, marker), `${resolved(source)}
`, "utf8");
          } catch (copyError) {
            throw new AggregateError([linkError, copyError], `Could not link or copy managed content at ${target}`);
          }
        }
      }
      if (copy) {
        if (delivery === "copy") {
          cpSync(source, pending, { dereference: true, recursive: true, errorOnExist: true });
          writeFileSync2(join3(pending, marker), `${resolved(source)}
`, "utf8");
        }
      }
      const previous = join3(temporary, "previous");
      if (present(target)) {
        if (!this.owned(target))
          throw new ManagedTargetConflict(target);
        renameSync(target, previous);
      }
      try {
        renameSync(pending, target);
      } catch (publishError) {
        try {
          if (present(previous))
            renameSync(previous, target);
        } catch (restoreError) {
          removeTemporary = false;
          throw new AggregateError([publishError, restoreError], `Could not publish ${target} or restore its previous content. The backup remains at ${previous}`);
        }
        throw publishError;
      }
    } catch (error) {
      operationFailed = true;
      operationFailure = error;
    }
    if (removeTemporary) {
      try {
        rmSync2(temporary, { recursive: true, force: true });
      } catch (cleanupError) {
        if (operationFailed) {
          throw new AggregateError([operationFailure, cleanupError], `Could not publish ${target} or clean staging directory ${temporary}`);
        }
        throw new Error(`Could not clean staging directory ${temporary} after publishing ${target}`, { cause: cleanupError });
      }
    }
    if (operationFailed)
      throw operationFailure;
  }
};

// .typescript-build/src/installer/paths.mjs
import { tmpdir } from "node:os";
import { join as join5 } from "node:path";

// .typescript-build/hooks/runtime/tool-paths.mjs
import { existsSync as existsSync3, realpathSync as realpathSync3, readdirSync as readdirSync3, statSync as statSync4 } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute as isAbsolute2, join as join4, parse as parse2, relative as relative2, resolve as resolve4, sep as sep2 } from "node:path";
function resolved2(path3) {
  try {
    return realpathSync3(path3);
  } catch {
    return resolve4(path3);
  }
}
function within2(path3, root) {
  const suffix = relative2(root, path3);
  return !isAbsolute2(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep2}`);
}
function customKiroProfile(home, configured) {
  if (!configured || !isAbsolute2(configured))
    return void 0;
  const profile = resolved2(configured);
  if (profile === parse2(profile).root || within2(resolved2(home), profile) || profile === resolved2(join4(home, ".kiro")))
    return void 0;
  return profile;
}
function profileHome(home, value, fallback) {
  if (!value)
    return fallback;
  if (value === "~")
    return home;
  if (value.startsWith("~/") || value.startsWith(`~${sep2}`))
    return resolve4(home + value.slice(1));
  return resolve4(value);
}
var tools = ["codex", "claude", "kiro-ide", "kiro-cli", "crew", "cursor", "kilo", "opencode", "vibe", "freehand", "pi"];
function installPaths(repo) {
  const home = homedir();
  const env = process.env;
  const config = resolve4(env.XDG_CONFIG_HOME ?? join4(home, ".config"));
  const state = join4(resolve4(env.XDG_STATE_HOME ?? join4(home, ".local", "state")), "agentkit");
  const data = join4(resolve4(env.XDG_DATA_HOME ?? join4(home, ".local", "share")), "agentkit");
  const codex = resolve4(env.CODEX_HOME ?? join4(home, ".codex"));
  const claude = resolve4(env.CLAUDE_CONFIG_DIR ?? join4(home, ".claude"));
  const vibe = profileHome(home, env.VIBE_HOME, join4(home, ".vibe"));
  const toolPaths = {
    codex,
    claude,
    "kiro-ide": join4(home, ".kiro"),
    "kiro-cli": join4(home, ".kiro"),
    crew: join4(home, ".kiro", "crew"),
    cursor: join4(home, ".cursor"),
    kilo: join4(home, ".kilo"),
    opencode: join4(config, "opencode"),
    vibe,
    freehand: resolve4(env.FREEHAND_HOME || join4(home, ".freehand")),
    pi: profileHome(home, env.PI_CODING_AGENT_DIR, join4(home, ".pi", "agent"))
  };
  const kiroCliProfile = customKiroProfile(home, env.KIRO_HOME);
  return { repo, home, config, state, data, tools: toolPaths, ...kiroCliProfile ? { kiroCliProfile } : {} };
}
function isTool(value) {
  return typeof value === "string" && tools.includes(value);
}
function detectTools(paths, kiroApps = ["/Applications/Kiro.app", join4(paths.home, "Applications", "Kiro.app")]) {
  const selected = /* @__PURE__ */ new Set();
  for (const tool of Object.keys(paths.tools)) {
    if (tool === "kilo") {
      const editors = [".vscode", ".vscode-insiders", ".cursor", ".windsurf"];
      const extensions = editors.some((editor) => {
        const folder = join4(paths.home, editor, "extensions");
        return statSync4(folder, { throwIfNoEntry: false })?.isDirectory() && readdirSync3(folder).some((name) => name.startsWith("kilocode.kilo-code-"));
      });
      if (executable("kilo") || existsSync3(join4(paths.home, ".kilo")) || existsSync3(join4(paths.config, "kilo")) || extensions)
        selected.add(tool);
    } else if (tool === "kiro-ide") {
      if (executable("kiro") || kiroApps.some(existsSync3))
        selected.add(tool);
    } else if (tool === "kiro-cli") {
      if (executable(tool))
        selected.add(tool);
    } else if (executable(tool === "crew" ? "kirocrew" : tool) || existsSync3(paths.tools[tool]))
      selected.add(tool);
  }
  return selected;
}

// .typescript-build/src/installer/paths.mjs
function profileEnvironment({ tools: tools2 }) {
  return { VIBE_HOME: tools2.vibe, FREEHAND_HOME: tools2.freehand, PI_CODING_AGENT_DIR: tools2.pi };
}
function validToolSelection(value) {
  return Array.isArray(value) && value.length > 0 && value.every(isTool) && new Set(value).size === value.length;
}
function requirePermanentSource({ repo, home }) {
  const source = resolved(repo);
  const userHome = resolved(home);
  const temporaryRoots = process.platform === "win32" ? [tmpdir()] : [tmpdir(), "/tmp", "/var/tmp"];
  for (const root of temporaryRoots.map(resolved)) {
    const insideTemporaryHome = userHome !== root && within(userHome, root) && within(source, userHome);
    if (within(source, root) && !insideTemporaryHome) {
      throw new Error(`Agentkit is in a temporary directory: ${source}. Set up the release in an unused permanent directory such as ${join5(home, ".agentkit")}, then rerun from there.`);
    }
  }
}
var sharedReaders = /* @__PURE__ */ new Set(["codex", "cursor", "kilo", "opencode", "vibe", "freehand", "pi"]);

// .typescript-build/src/installer/diagnostics.mjs
function recoveryDiagnostic(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@").replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
}

// .typescript-build/src/installer/updates/archive-update.mjs
var marker2 = ".agentkit-package";
var archiveEntry = join6("hooks", "runtime", "install.mjs");
var official = { latest: latestArchive, published: publishedArchive, stage: stageArchive };
function stat(path3) {
  return lstatSync4(path3, { throwIfNoEntry: false });
}
function isArchiveInstall(repo) {
  const file2 = join6(repo, marker2);
  return stat(repo)?.isDirectory() === true && !stat(join6(repo, ".git")) && stat(file2)?.isFile() === true && readFileSync3(file2, "utf8") === "agentkit\n";
}
function archiveBackup(repo) {
  return repo + ".agentkit-previous";
}
function newer(candidate, current) {
  const candidateVersion = version(candidate);
  const currentVersion = version(current);
  if (!candidateVersion || !currentVersion)
    throw new Error("Invalid Agentkit archive version");
  return compareVersions(candidateVersion, currentVersion) > 0;
}
function installedVersion(root) {
  if (!isArchiveInstall(root))
    throw new Error(`Not an Agentkit release archive: ${root}`);
  const manifest = join6(root, ".codex-plugin", "plugin.json");
  if (realpathSync4(manifest) !== manifest)
    throw new Error("Agentkit archive manifest must be a regular file");
  const value = JSON.parse(readFileSync3(manifest, "utf8"));
  if (!isRecord(value))
    throw new Error("Invalid Agentkit archive manifest");
  const { name, version: version2 } = value;
  if (name !== "agentkit" || typeof version2 !== "string")
    throw new Error("Invalid Agentkit archive manifest");
  if (!version(version2))
    throw new Error("Invalid Agentkit archive manifest");
  return version2;
}
async function checkArchiveForUpdate(repo, source = official) {
  const current = installedVersion(repo);
  const latest = await source.latest();
  return newer(latest.version, current) ? `agentkit v${latest.version} available (running v${current}). Run: node ${shellQuote2(join6(repo, archiveEntry))} --update` : "";
}
function treeHash(root) {
  const hash = createHash3("sha256");
  let size = 0;
  let count = 0;
  for (const item of readdirSync4(root, { recursive: true, encoding: "utf8" }).sort()) {
    const path3 = join6(root, item);
    const info = lstatSync4(path3);
    if (++count > 1e4 || !info.isDirectory() && !info.isFile())
      return "";
    size += info.isFile() ? info.size : 0;
    if (size > 128 * 1024 * 1024)
      return "";
    const ownerMode = process.platform === "win32" ? 0 : info.mode & 448;
    hash.update(JSON.stringify([item, info.isDirectory() ? "directory" : info.size, ownerMode]));
    if (info.isFile())
      hash.update(readFileSync3(path3));
  }
  return hash.digest("hex");
}
function archiveJournal(state, repo) {
  return join6(state, `archive-update-${createHash3("sha256").update(repo).digest("hex")}.json`);
}
function readJournal(path3) {
  const info = stat(path3);
  if (!info)
    return void 0;
  if (!info.isFile() || info.size > 1024)
    throw new Error(`Invalid Agentkit archive recovery record: ${path3}`);
  const text = readFileSync3(path3, "utf8");
  let value;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    throw new Error(`Invalid Agentkit archive recovery record: ${path3}`, { cause });
  }
  if (!isRecord(value))
    throw new Error(`Invalid Agentkit archive recovery record: ${path3}`);
  const { version: version2, before, after, installer } = value;
  const tools2 = value.tools;
  if (typeof version2 !== "string" || typeof before !== "string" || typeof after !== "string" || typeof installer !== "string" || ![before, after, installer].every((entry2) => /^[a-f0-9]{64}$/.test(entry2)) || tools2 !== void 0 && !validToolSelection(tools2)) {
    throw new Error(`Invalid Agentkit archive recovery record: ${path3}`);
  }
  try {
    if (!version(version2))
      throw new Error("Invalid Agentkit archive version");
  } catch (cause) {
    throw new Error(`Invalid Agentkit archive recovery record version: ${path3}`, { cause });
  }
  return { version: version2, before, after, installer, ...tools2 ? { tools: tools2 } : {} };
}
function rollbackPublication(previous, repo, journalFile, publication) {
  const failures = [];
  try {
    renameSync2(previous, repo);
  } catch (error) {
    failures.push(error);
  }
  if (!failures.length) {
    try {
      rmSync3(journalFile);
    } catch (error) {
      failures.push(error);
    }
  }
  const cause = publication instanceof Error ? publication : new Error(recoveryDiagnostic(publication));
  return failures.length ? new AggregateError([cause, ...failures], "Archive publication failed and rollback was incomplete. Recovery artifacts remain for inspection.") : new Error(`Archive publication failed and the previous release was restored: ${recoveryDiagnostic(cause)}`, { cause });
}
function writeJournal(path3, record2) {
  const folder = mkdtempSync2(join6(dirname2(path3), ".archive-recovery-"));
  withCleanup(`archive recovery journal at ${path3}`, () => {
    const pending = join6(folder, "recovery.json");
    writeFileSync3(pending, JSON.stringify(record2), { flag: "wx", mode: 384 });
    if (stat(path3))
      throw new Error("An Agentkit archive recovery record already exists");
    renameSync2(pending, path3);
  }, () => rmSync3(folder, { recursive: true, force: true }));
}
function finishArchive(previous, journalFile, before) {
  if (treeHash(previous) !== before)
    throw new Error(`Agentkit was updated. A locally modified backup remains at ${previous}`);
  const cleanup = mkdtempSync2(join6(dirname2(previous), ".agentkit-cleanup-"));
  const staged = join6(cleanup, "previous");
  renameSync2(previous, staged);
  try {
    rmSync3(journalFile);
  } catch (error) {
    try {
      renameSync2(staged, previous);
    } catch (restoreError) {
      throw new AggregateError([error, restoreError], `Could not remove the archive recovery journal or restore its backup at ${previous}`);
    }
    throw error;
  }
  rmSync3(cleanup, { recursive: true, force: true });
}
async function refreshAndFinalize(previous, journalFile, before, refresh, afterRefresh) {
  const status = refresh();
  if (status === 0) {
    await afterRefresh?.();
    finishArchive(previous, journalFile, before);
  }
  return status;
}
async function updateArchive(repo, state, options2) {
  repo = join6(realpathSync4(dirname2(repo)), basename2(repo));
  const previous = archiveBackup(repo);
  if (within(resolved(process.cwd()), repo) || within(resolved(process.cwd()), previous)) {
    throw new Error("Run the Agentkit archive updater from outside the installation directory.");
  }
  const stateRoot = resolved(state);
  const overlap = (root) => within(stateRoot, root);
  if (overlap(repo) || overlap(previous))
    throw new Error("Agentkit archive update state must be outside the installation");
  const journalFile = archiveJournal(state, repo);
  const journal = readJournal(journalFile);
  if (options2.target && journal && journal.version !== options2.target) {
    throw new Error("Finish the pending Agentkit update before selecting another release.");
  }
  const effectiveTools = journal?.tools ?? (options2.tools?.length ? options2.tools : void 0);
  if (effectiveTools?.length && !validToolSelection([...effectiveTools])) {
    throw new Error("Invalid Agentkit archive host selection");
  }
  let publicationFailure;
  if (options2.requireTools && !effectiveTools?.length) {
    throw new Error("Automatic update requires valid saved Agentkit host selections");
  }
  if (stat(previous)) {
    if (!journal || !isArchiveInstall(previous))
      throw new Error(`Refusing to replace existing archive backup: ${previous}`);
    if (!stat(repo)) {
      if (treeHash(previous) !== journal.before)
        throw new Error("Agentkit archive backup was locally modified");
      renameSync2(previous, repo);
    } else {
      if (installedVersion(repo) !== journal.version || treeHash(repo) !== journal.after) {
        throw new Error("Pending Agentkit archive update was locally modified");
      }
      await options2.beforeApply?.();
      return refreshAndFinalize(previous, journalFile, journal.before, () => options2.refresh(effectiveTools), options2.afterRefresh);
    }
  }
  if (journal)
    rmSync3(journalFile);
  const current = installedVersion(repo);
  const source = options2.source ?? official;
  const latest = await (options2.target ? source.published(options2.target) : source.latest());
  if (options2.target && latest.version !== options2.target)
    throw new Error("Release does not match the reviewed version.");
  if (!newer(latest.version, current))
    return 0;
  const scratch = mkdtempSync2(join6(dirname2(repo), ".agentkit-update-"));
  try {
    const beforeDir = join6(scratch, "current");
    const afterDir = join6(scratch, "next");
    mkdirSync2(beforeDir);
    mkdirSync2(afterDir);
    const beforePackage = await source.stage(await source.published(current), beforeDir);
    const before = treeHash(beforePackage);
    if (!before || treeHash(repo) !== before)
      throw new Error("Agentkit archive is locally modified. Move your changes out before updating.");
    const afterPackage = await source.stage(latest, afterDir);
    if (installedVersion(afterPackage) !== latest.version)
      throw new Error("Agentkit archive version does not match the release");
    const after = treeHash(afterPackage);
    if (!after)
      throw new Error("Unexpected files in Agentkit release archive");
    await options2.validate(afterPackage, `v${latest.version}`);
    await options2.beforeApply?.();
    const installer = createHash3("sha256").update(readFileSync3(join6(beforePackage, archiveEntry))).digest("hex");
    writeJournal(journalFile, {
      version: latest.version,
      before,
      after,
      installer,
      ...effectiveTools?.length ? { tools: [...effectiveTools] } : {}
    });
    const installed = stat(repo);
    if (!installed?.isDirectory() || treeHash(repo) !== before || stat(previous)) {
      throw new Error("Agentkit archive changed while preparing the update");
    }
    if (process.platform !== "win32")
      chmodSync2(afterPackage, installed.mode & 511);
    renameSync2(repo, previous);
    try {
      renameSync2(afterPackage, repo);
    } catch (error) {
      throw rollbackPublication(previous, repo, journalFile, error);
    }
    const status = await refreshAndFinalize(previous, journalFile, before, () => options2.refresh(effectiveTools), options2.afterRefresh);
    if (status !== 0)
      publicationFailure = new Error(`Agentkit archive host refresh failed with exit status ${status}`);
    return status;
  } catch (error) {
    publicationFailure = error;
    throw error;
  } finally {
    try {
      rmSync3(scratch, { recursive: true, force: true });
    } catch (cleanupError) {
      const message = `Could not remove Agentkit archive update scratch directory ${scratch}`;
      if (publicationFailure !== void 0)
        throw new AggregateError([publicationFailure, cleanupError], message);
      throw new Error(message, { cause: cleanupError });
    }
  }
}

// .typescript-build/src/installer/choices.mjs
import { existsSync as existsSync4, lstatSync as lstatSync5, readFileSync as readFileSync4 } from "node:fs";
import { join as join7 } from "node:path";

// .typescript-build/src/installer/instructions.mjs
import { statSync as statSync5 } from "node:fs";
var begin = "<!-- agentkit:begin";
var end = "<!-- agentkit:end -->";
function block(source, body) {
  const portable3 = source.replaceAll("\\", "/");
  return `${begin} from ${portable3}. Install replaces everything up to the end marker. -->
${body.trimEnd()}
${end}
`;
}
function split(text) {
  const start = text.indexOf(begin);
  const finish = start < 0 ? -1 : text.indexOf(end, start);
  if (finish < 0)
    return void 0;
  return [text.slice(0, start), text.slice(finish + end.length).replace(/^\n+/, "")];
}
function renderInstructions(existing, source, body, mode) {
  const replacement = block(source, body);
  const parts = existing === void 0 ? void 0 : split(existing);
  if (existing === void 0 || mode === "replace" && !parts)
    return replacement;
  if (parts)
    return parts[0] + replacement + (parts[1] ? `
${parts[1]}` : "");
  if (mode === "append")
    return existing.trim() ? `${existing.trimEnd()}

${replacement}` : replacement;
  return void 0;
}
function stripInstructions(existing) {
  const parts = split(existing);
  if (!parts)
    return void 0;
  const kept = parts.filter((part) => part.trim()).map((part) => part.replace(/^\n+|\n+$/g, ""));
  return kept.length ? `${kept.join("\n\n")}
` : "";
}
function isFile(path3) {
  return statSync5(path3, { throwIfNoEntry: false })?.isFile() ?? false;
}
function foreignInstructions(path3, writer, hostRoot) {
  writer?.validateNativeParent(path3, hostRoot);
  return !isLink(path3) && isFile(path3) && !split(readText(path3));
}
function syncInstructions(writer, path3, source, body, mode, former = source, hostRoot) {
  writer.validateNativeParent(path3, hostRoot);
  const legacy = isLink(path3) && resolved(path3) === resolved(former);
  if (legacy)
    writer.removeFile(path3, hostRoot);
  else if (isLink(path3)) {
    console.log(`PENDING: ${path3} is a symlink you manage; agentkit leaves it alone`);
    return;
  }
  const text = renderInstructions(!legacy && isFile(path3) ? readText(path3) : void 0, source, body, mode);
  if (text === void 0)
    console.log(`Keep your ${path3}; rerun with --instructions append or replace to change it`);
  else if (legacy && writer.dryRun)
    console.log(`Update ${path3}`);
  else
    writer.writeText(path3, text, hostRoot);
}
function removeInstructions(writer, path3, former, hostRoot) {
  writer.validateNativeParent(path3, hostRoot);
  if (isLink(path3)) {
    if (resolved(path3) === resolved(former))
      writer.removeFile(path3, hostRoot);
  } else if (isFile(path3)) {
    const rest = stripInstructions(readText(path3));
    if (rest === "")
      writer.removeFile(path3, hostRoot);
    else if (rest !== void 0)
      writer.writeText(path3, rest, hostRoot);
  }
}

// .typescript-build/src/installer/choices.mjs
var manifestFields = /* @__PURE__ */ new Set(["repository", "marketplace", "skills", "opencode", "cli", "description", "ref"]);
var instructionModes = ["keep", "append", "replace"];
var DREAM_TIME = "03:00";
function validateManifest(value) {
  if (!isRecord(value))
    throw new Error("Plugin manifest must be a JSON object");
  const entries = [];
  for (const [name, entry2] of Object.entries(value)) {
    if (name === "$schema") {
      if (typeof entry2 !== "string")
        throw new Error("Manifest $schema must be a string");
      continue;
    }
    if (!/^[a-z][a-z0-9-]*$(?![\s\S])/.test(name))
      throw new Error(`Invalid plugin name in manifest: ${name}`);
    if (!isRecord(entry2))
      throw new Error(`Manifest entry must be an object: ${name}`);
    const unknown = Object.keys(entry2).filter((field) => !manifestFields.has(field)).sort();
    if (unknown.length)
      throw new Error(`Unknown manifest fields for ${name}: ${unknown.join(", ")}`);
    const { repository: repository2, ref, marketplace: marketplace3, skills: skills2, opencode, cli, description } = entry2;
    if (typeof repository2 !== "string" || !/^https:\/\/[^/\s]+\/[^\s]+\.git$(?![\s\S])/.test(repository2)) {
      throw new Error(`Invalid repository URL for ${name}: ${String(repository2)}`);
    }
    if (ref !== void 0 && ref !== null && (typeof ref !== "string" || !/^[^\s-][^\s]*$(?![\s\S])/.test(ref))) {
      throw new Error(`Invalid ref for ${name}: ${JSON.stringify(ref)}`);
    }
    if (marketplace3 !== void 0 && (typeof marketplace3 !== "string" || !/^[a-z0-9][a-z0-9-]*$(?![\s\S])/.test(marketplace3))) {
      throw new Error(`Invalid marketplace for ${name}`);
    }
    for (const [key, path3] of [["skills", skills2], ["opencode", opencode]]) {
      if (path3 !== void 0 && (typeof path3 !== "string" || !path3 || path3.startsWith("/") || /[\\:\r\n\0]/.test(path3) || path3.split("/").includes(".."))) {
        throw new Error(`Invalid ${key} path for ${name}`);
      }
    }
    if (cli !== void 0 && typeof cli !== "boolean")
      throw new Error(`Invalid cli for ${name}`);
    if (description !== void 0 && typeof description !== "string")
      throw new Error(`Invalid description for ${name}`);
    entries.push([name, {
      repository: repository2,
      ...typeof ref === "string" ? { ref } : {},
      ...typeof marketplace3 === "string" ? { marketplace: marketplace3 } : {},
      ...typeof skills2 === "string" ? { skills: skills2 } : {},
      ...typeof opencode === "string" ? { opencode } : {},
      ...typeof cli === "boolean" ? { cli } : {},
      ...typeof description === "string" ? { description } : {}
    }]);
  }
  return Object.fromEntries(entries);
}
function loadManifest(paths) {
  return {
    ...validateManifest(JSON.parse(readFileSync4(join7(paths.repo, "hooks", "runtime", "plugins", "manifest.json"), "utf8"))),
    obsidian: {
      feature: "features/obsidian",
      description: "an Obsidian knowledge vault agents share with you: agentkit's vault skill, with setup, capture, recall, lint, prune and a nightly dream"
    }
  };
}
function strings(value) {
  return Array.isArray(value) && value.every((entry2) => typeof entry2 === "string") ? value : void 0;
}
function storedSelection(state, strict = false) {
  const path3 = join7(state, "plugins.json");
  const file2 = lstatSync5(path3, { throwIfNoEntry: false });
  if (!file2)
    return void 0;
  if (strict && !file2.isFile())
    throw new Error(`Invalid saved plugin selection: ${path3}`);
  let saved;
  try {
    saved = readJson(path3);
  } catch (error) {
    if (!strict && error instanceof InvalidJsonContentError)
      return void 0;
    throw error;
  }
  const selected = strings(saved.selected);
  const offered = strings(saved.offered);
  if (strict && (!selected || saved.offered !== void 0 && !offered)) {
    throw new Error(`Invalid saved plugin selection: ${path3}`);
  }
  return { selected: new Set(selected), offered: new Set(offered ?? selected) };
}
function catalog(manifest, names3) {
  return [...names3].sort().map((name) => `${name} (${manifest[name]?.description ?? "no description"})`).join(", ");
}
function requestedPlugins(manifest, requested) {
  const names3 = new Set(Object.keys(manifest));
  const wanted = new Set(requested.split(",").map((name) => name.trim()).filter(Boolean));
  if (wanted.size === 1 && wanted.has("all"))
    return names3;
  if (wanted.size === 1 && wanted.has("none"))
    return /* @__PURE__ */ new Set();
  const unknown = [...wanted].filter((name) => !names3.has(name)).sort();
  if (unknown.length)
    throw new Error(`Unknown plugins: ${unknown.join(", ")}. Available: ${catalog(manifest, names3)}`);
  return wanted;
}
async function selectPlugins(manifest, requested, files2, prompt, defaults, validate) {
  const names3 = new Set(Object.keys(manifest));
  const decided = (plugins, offered2) => {
    validate?.(plugins);
    return { selected: plugins, preference: { selected: [...plugins].sort(), offered: [...offered2].sort() } };
  };
  if (requested)
    return decided(requestedPlugins(manifest, requested), names3);
  const saved = storedSelection(files2.state, defaults === "core");
  const selected = new Set([...saved?.selected ?? []].filter((name) => names3.has(name)));
  const offered = saved?.offered ?? /* @__PURE__ */ new Set();
  if (defaults === "core" && !saved)
    return decided(selected, offered);
  const unasked = [...names3].filter((name) => !offered.has(name)).sort();
  if (!unasked.length || defaults && saved) {
    validate?.(selected);
    return { selected };
  }
  if (prompt) {
    console.log("Select the plugins and features to install:");
    for (const name of unasked) {
      const answer = await prompt(`  ${name} (${manifest[name]?.description ?? ""}) [Y/n] `);
      if (!["n", "no"].includes(answer.trim().toLowerCase()))
        selected.add(name);
    }
    return decided(selected, /* @__PURE__ */ new Set([...offered, ...names3]));
  }
  if (!saved) {
    throw new Error(`Choose the plugins and features to install. Available: ${catalog(manifest, names3)}. Ask the user, then rerun with --plugins <comma-separated-names>, --plugins all or --plugins none.`);
  }
  const add = [.../* @__PURE__ */ new Set([...selected, ...unasked])].sort().join(",");
  const keep = [...selected].sort().join(",") || "none";
  throw new Error(`New plugins to choose: ${catalog(manifest, unasked)}. Ask the user, then rerun with --plugins ${add} to add them, or --plugins ${keep} to skip them.`);
}
function persistPluginSelection(files2, manifest, selected, offered = Object.keys(manifest)) {
  const previous = storedSelection(files2.state);
  files2.writeStateJson("plugins.json", {
    selected: [...selected].sort(),
    offered: [.../* @__PURE__ */ new Set([...previous?.offered ?? [], ...offered])].sort()
  });
}
function keptInstructionFiles(state) {
  return new Set(strings(readJson(join7(state, "instructions.json")).keep) ?? []);
}
async function chooseInstructionModes(paths, requested, files2, prompt, hostRootFor) {
  const modes = /* @__PURE__ */ new Map();
  const kept = keptInstructionFiles(files2.state);
  for (const path3 of paths.filter((path4) => foreignInstructions(path4, files2, hostRootFor?.(path4)))) {
    if (requested)
      modes.set(path3, requested);
    else if (kept.has(path3))
      modes.set(path3, "keep");
    else if (prompt) {
      console.log(`WARNING: ${path3} already holds your own instructions.
  keep     leave it as it is, without agentkit's instructions
  append   add agentkit's instructions below yours
  replace  use only agentkit's instructions; yours are backed up first`);
      const answer = (await prompt("Choose keep, append or replace [keep]: ")).trim().toLowerCase() || "keep";
      const mode = instructionModes.find((choice) => choice === answer);
      if (!mode)
        throw new Error(`Unknown choice for ${path3}: ${answer}`);
      modes.set(path3, mode);
    } else {
      throw new Error(`${path3} already holds your own instructions. Ask the user, then rerun with --instructions keep (leave it), --instructions append (add agentkit's below yours) or --instructions replace (yours are backed up first).`);
    }
  }
  return modes;
}
function persistInstructionModes(files2, modes) {
  if (files2.dryRun || !modes.size)
    return;
  const kept = keptInstructionFiles(files2.state);
  for (const [path3, mode] of modes) {
    if (mode === "keep")
      kept.add(path3);
    else
      kept.delete(path3);
  }
  files2.writeStateJson("instructions.json", { keep: [...kept].sort() });
}
function dreamQuestion(available) {
  const names3 = Object.keys(available).sort();
  const found = names3.join(", ") || "none of the supported agent CLIs";
  const example = names3[0] ?? "<cli>";
  return `Ask the user how the nightly vault dream runs: which agent CLI, which model and when. Found here: ${found}. Rerun with --dream ${example} (or another found CLI), optionally --dream-model <model id> (default: the CLI's own default) and --dream-time HH:MM (default ${DREAM_TIME}). Use --dream-command '<command>' to run any other agent CLI, which gets the prompt as its last argument or in place of {prompt}. Use --dream none to skip it.`;
}
function validateDream(requested, available) {
  const { runner, model, command } = requested;
  if (runner === "none") {
    if (model != null || requested.time != null || command != null) {
      throw new Error("--dream none cannot be combined with dream model, time or command options");
    }
    return { runner };
  }
  const time = requested.time || DREAM_TIME;
  if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$(?![\s\S])/.test(time))
    throw new Error(`Dream time must be HH:MM in 24-hour time: ${time}`);
  if (runner === "command") {
    if (model != null)
      throw new Error("--dream command cannot be combined with --dream-model");
    if (!command)
      throw new Error("--dream command needs the command itself: pass --dream-command '<command>'");
    return { runner, command, time };
  }
  if (command != null)
    throw new Error("--dream-command requires --dream command");
  if (!runner || !Object.hasOwn(available, runner)) {
    throw new Error(`No ${runner ?? "None"} agent CLI found on this machine. ${dreamQuestion(available)}`);
  }
  return { runner, model: !model || model === "default" ? null : model, time };
}
function savedDream(state, available) {
  const store = join7(state, "dream.json");
  if (!existsSync4(store))
    return void 0;
  const saved = readJson(store);
  const runner = typeof saved.runner === "string" ? saved.runner : void 0;
  if (!runner || ["model", "time", "command"].some((key) => saved[key] != null && typeof saved[key] !== "string")) {
    throw new Error(`Invalid saved dream selection: ${store}`);
  }
  return validateDream({
    runner,
    model: typeof saved.model === "string" ? saved.model : null,
    time: typeof saved.time === "string" ? saved.time : void 0,
    command: typeof saved.command === "string" ? saved.command : void 0
  }, available);
}
async function chooseDream(requested, available, files2, prompt) {
  if (!requested) {
    const saved = savedDream(files2.state, available);
    if (saved)
      return saved;
  }
  if (!requested) {
    if (!prompt)
      throw new Error(dreamQuestion(available));
    const names3 = [...Object.keys(available).sort(), "command", "none"].join("/");
    const runner = (await prompt(`Run the nightly vault dream with [${names3}] (none): `)).trim().toLowerCase() || "none";
    requested = { runner };
    if (runner !== "none") {
      if (runner === "command")
        requested.command = (await prompt("Command that runs your agent headless: ")).trim();
      else
        requested.model = (await prompt("Model id (blank for the CLI's default): ")).trim() || null;
      requested.time = (await prompt(`Time of day, HH:MM (${DREAM_TIME}): `)).trim() || DREAM_TIME;
    }
  }
  const dream = validateDream(requested, available);
  return dream;
}
function persistDream(files2, dream) {
  files2.writeStateJson("dream.json", dream);
}

// .typescript-build/src/installer/codex-models.mjs
import { mkdtempSync as mkdtempSync3, rmSync as rmSync4 } from "node:fs";
import { tmpdir as tmpdir2 } from "node:os";
import { join as join9 } from "node:path";

// .typescript-build/src/installer/subagent-preferences.mjs
import { join as join8 } from "node:path";
var standardCodexEfforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
var preferenceFilename = "subagent-preferences.json";
function resolveCodexSubagentRecord(saved, requested, models, askForMissing) {
  if (saved === null || typeof saved !== "object" || Array.isArray(saved))
    throw new Error("Invalid saved Codex preferences");
  const savedRecord = saved;
  const savedModel = savedRecord.model;
  const savedEffort = savedRecord.reasoningEffort;
  if (savedModel !== void 0 && savedModel !== null && typeof savedModel !== "string") {
    throw new Error("Invalid saved Codex model id");
  }
  if (savedEffort !== void 0 && savedEffort !== null && typeof savedEffort !== "string") {
    throw new Error("Invalid saved Codex reasoning effort");
  }
  const modelAnswer = requested?.model ?? (Object.hasOwn(savedRecord, "model") ? savedModel === null ? "inherit" : savedModel : void 0);
  const effortAnswer = requested?.reasoningEffort ?? (Object.hasOwn(savedRecord, "reasoningEffort") ? savedEffort === null ? "inherit" : savedEffort : void 0);
  if (askForMissing && modelAnswer === void 0)
    return { step: "model" };
  if (modelAnswer !== void 0 && typeof modelAnswer !== "string")
    throw new Error("Invalid saved Codex model id");
  if (effortAnswer !== void 0 && typeof effortAnswer !== "string")
    throw new Error("Invalid saved Codex reasoning effort");
  const modelId = modelAnswer === void 0 || modelAnswer === "inherit" ? null : modelAnswer;
  const model = models.find((entry2) => entry2.id === modelId);
  validateCodexSubagentPreferences({ model: modelId, reasoningEffort: null }, models);
  const savedEffortIsUnsupported = requested?.reasoningEffort === void 0 && effortAnswer !== void 0 && effortAnswer !== "inherit" && model !== void 0 && modelAnswer !== (savedModel ?? "inherit") && (!isCodexReasoningEffort(effortAnswer) || !model.efforts.includes(effortAnswer));
  if (askForMissing && (effortAnswer === void 0 || savedEffortIsUnsupported)) {
    return { step: "effort", efforts: model?.efforts ?? [...standardCodexEfforts] };
  }
  const reasoningEffort = effortAnswer === void 0 || effortAnswer === "inherit" ? null : validateCodexEffort(effortAnswer, model);
  const preferences = validateCodexSubagentPreferences({ model: modelId, reasoningEffort }, models);
  return { step: "done", preferences };
}
function resolveCodexSubagentChoice(stateDirectory, requested, models, askForMissing) {
  return resolveCodexSubagentRecord(readJson(join8(stateDirectory, preferenceFilename)), requested, models, askForMissing);
}
function isCodexReasoningEffort(value) {
  return typeof value === "string" && standardCodexEfforts.includes(value);
}
function selectedCodexSubagentPreferences(files2, requested, models = []) {
  const choice = resolveCodexSubagentChoice(files2.state, requested, models, false);
  if (choice.step !== "done")
    throw new Error("Codex subagent preferences are incomplete");
  return choice.preferences;
}
function validateRequestedCodexSubagentPreferences(requested, models = []) {
  const model = requested.model === void 0 || requested.model === "inherit" ? null : requested.model;
  const reasoningEffort = requested.reasoningEffort === void 0 || requested.reasoningEffort === "inherit" ? null : validateCodexEffort(requested.reasoningEffort);
  validateCodexSubagentPreferences({ model, reasoningEffort }, models);
}
function saveCodexSubagentPreferences(files2, preferences) {
  files2.writeStateJson(preferenceFilename, {
    model: preferences.model ?? null,
    reasoningEffort: preferences.reasoningEffort ?? null
  });
}
function validateCodexModelId(value) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(value))
    throw new Error("Invalid Codex model id");
  return value;
}
function validateCodexEffort(value, model) {
  if (!isCodexReasoningEffort(value) || model && !model.efforts.includes(value)) {
    throw new Error(`Unsupported reasoning effort: ${value}`);
  }
  return value;
}
function validateCodexSubagentPreferences(preferences, models) {
  const modelId = preferences.model == null ? null : validateCodexModelId(preferences.model);
  const model = modelId === null ? void 0 : models.find((entry2) => entry2.id === modelId);
  if (modelId !== null && models.length > 0 && model === void 0)
    throw new Error(`Unsupported Codex model: ${modelId}`);
  const reasoningEffort = preferences.reasoningEffort == null ? null : validateCodexEffort(preferences.reasoningEffort, model);
  return { model: modelId, reasoningEffort };
}

// .typescript-build/src/installer/codex-models.mjs
var timeoutMs = 3e3;
var maxOutputChars = 2 * 1024 * 1024;
function readModels(value) {
  if (!isRecord(value) || !isRecord(value.result) || !Array.isArray(value.result.data))
    return [];
  return value.result.data.slice(0, 100).flatMap((entry2) => {
    if (!isRecord(entry2) || typeof entry2.id !== "string" || typeof entry2.model !== "string" || entry2.id !== entry2.model || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(entry2.id) || entry2.hidden !== false || !Array.isArray(entry2.supportedReasoningEfforts))
      return [];
    const efforts = entry2.supportedReasoningEfforts.flatMap((effort) => {
      if (!isRecord(effort) || !isCodexReasoningEffort(effort.reasoningEffort))
        return [];
      return [effort.reasoningEffort];
    });
    if (!efforts.length)
      return [];
    const label = typeof entry2.displayName === "string" && entry2.displayName.length > 0 && entry2.displayName.length <= 200 ? entry2.displayName : entry2.id;
    return [{ id: entry2.id, label, efforts: [...new Set(efforts)] }];
  });
}
async function listCodexModels() {
  const isolatedHome = mkdtempSync3(join9(tmpdir2(), "agentkit-codex-models-"));
  const cleanup = () => {
    try {
      rmSync4(isolatedHome, { recursive: true, force: true });
    } catch {
      console.error("Agentkit could not remove its temporary Codex model directory.");
    }
  };
  return new Promise((resolve14) => {
    let output = "";
    let receivedChars = 0;
    let requestedModels = false;
    let result;
    let timer;
    let forceTimer;
    const child = (() => {
      try {
        return spawn("codex", ["app-server"], {
          env: { ...process.env, CODEX_HOME: isolatedHome },
          stdio: ["pipe", "pipe", "ignore"]
        });
      } catch {
        cleanup();
        return void 0;
      }
    })();
    if (!child) {
      resolve14([]);
      return;
    }
    const finish = (models) => {
      if (result !== void 0)
        return;
      result = models;
      child.stdin.end();
      child.kill();
      forceTimer = setTimeout(() => {
        if (child.exitCode === null)
          child.kill("SIGKILL");
      }, 250);
    };
    timer = setTimeout(() => finish([]), timeoutMs);
    child.on("error", () => finish([]));
    child.once("close", () => {
      clearTimeout(timer);
      if (forceTimer)
        clearTimeout(forceTimer);
      cleanup();
      resolve14(result ?? []);
    });
    child.stdin.on("error", () => finish([]));
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (result !== void 0)
        return;
      receivedChars += chunk.length;
      if (receivedChars > maxOutputChars) {
        finish([]);
        return;
      }
      output += chunk;
      for (; ; ) {
        const end3 = output.indexOf("\n");
        if (end3 < 0)
          break;
        const line = output.slice(0, end3);
        output = output.slice(end3 + 1);
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (!isRecord(message))
          continue;
        if (message.id === 1 && !requestedModels) {
          requestedModels = true;
          child.stdin.write(`${JSON.stringify({ method: "initialized" })}
`);
          child.stdin.write(`${JSON.stringify({ id: 2, method: "model/list", params: {} })}
`);
        } else if (message.id === 2) {
          finish(readModels(message));
          return;
        }
      }
    });
    child.stdin.write(`${JSON.stringify({
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "agentkit", version: "1" } }
    })}
`);
  });
}

// .typescript-build/src/installer/delivery.mjs
import { existsSync as existsSync8, lstatSync as lstatSync6, readdirSync as readdirSync5, statSync as statSync6 } from "node:fs";
import { join as join14 } from "node:path";

// node_modules/smol-toml/dist/error.js
function getLineColFromPtr(string, ptr) {
  let lines = string.slice(0, ptr).split(/\r?\n/);
  return [lines.length, lines.pop().length + 1];
}
function makeCodeBlock(string, line, column) {
  let lines = string.split(/\r?\n/);
  let codeblock = "";
  let numberLen = (Math.log10(line + 1) | 0) + 1;
  for (let i = line - 1; i <= line + 1; i++) {
    let l = lines[i - 1];
    if (!l)
      continue;
    codeblock += i.toString().padEnd(numberLen, " ");
    codeblock += ":  ";
    codeblock += l;
    codeblock += "\n";
    if (i === line) {
      codeblock += " ".repeat(numberLen + column + 2);
      codeblock += "^\n";
    }
  }
  return codeblock;
}
var TomlError = class _TomlError extends Error {
  line;
  column;
  codeblock;
  constructor(message, options2) {
    const [line, column] = getLineColFromPtr(options2.toml, options2.ptr);
    const codeblock = makeCodeBlock(options2.toml, line, column);
    super(`Invalid TOML document: ${message}

${codeblock}`, options2);
    this.line = line;
    this.column = column;
    this.codeblock = codeblock;
  }
  /** @internal */
  static x(message, ctx, ptr) {
    throw new _TomlError(message, { toml: ctx.s, ptr: ptr ?? ctx.p });
  }
};

// node_modules/smol-toml/dist/primitive.js
function parseString(ctx) {
  let startPtr = ctx.p;
  let c = ctx.s.charCodeAt(ctx.p++);
  let first = c;
  let isLiteral = c === 39;
  let isMultiline = c === ctx.s.charCodeAt(ctx.p) && c === ctx.s.charCodeAt(ctx.p + 1);
  if (isMultiline) {
    if ((c = ctx.s.charCodeAt(ctx.p += 2)) === 10)
      ctx.p++;
    else if (c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)
      ctx.p += 2;
  }
  let parsed = "";
  let sliceStart = ctx.p;
  let state = 0;
  for (; ctx.p < ctx.s.length; ctx.p++) {
    c = ctx.s.charCodeAt(ctx.p);
    if (isMultiline && (c === 10 || c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)) {
      state = state && 3;
    } else if (c < 32 && c !== 9 || c === 127) {
      TomlError.x("control characters are not allowed in strings", ctx);
    } else if ((!state || state === 3) && c === first && (!isMultiline || ctx.s.charCodeAt(ctx.p + 1) === first && ctx.s.charCodeAt(ctx.p + 2) === first)) {
      if (isMultiline) {
        if (ctx.s.charCodeAt(ctx.p + 3) === first)
          ctx.p++;
        if (ctx.s.charCodeAt(ctx.p + 3) === first)
          ctx.p++;
      }
      if (!state) {
        let s = ctx.s.slice(sliceStart, ctx.p);
        parsed = parsed ? parsed + s : s;
      }
      ctx.p += isMultiline ? 3 : 1;
      return parsed;
    } else if (!state) {
      if (!isLiteral && c === 92) {
        parsed += ctx.s.slice(sliceStart, sliceStart = ctx.p);
        state = 1;
      }
    } else if (state === 1) {
      if (c === 120 || c === 117 || c === 85) {
        let errPtr = ctx.p++ - 1;
        let value = 0;
        let len = c === 120 ? 2 : c === 117 ? 4 : 8;
        for (let j = 0; j < len; j++, ctx.p++) {
          let hex = ctx.s.charCodeAt(ctx.p);
          let digit = (
            /* 0-9 */
            hex >= 48 && hex <= 57 ? hex - 48 : (
              /* A-F */
              hex >= 65 && hex <= 70 ? hex - 65 + 10 : (
                /* a-f */
                hex >= 97 && hex <= 102 ? hex - 97 + 10 : -1
              )
            )
          );
          if (digit < 0)
            TomlError.x("invalid non-hex character in unicode escape", ctx);
          value = value << 4 | digit;
        }
        if (value < 0 || value > 1114111 || value >= 55296 && value <= 57343) {
          TomlError.x("invalid unicode escape", ctx, errPtr);
        }
        parsed += String.fromCodePoint(value);
        sliceStart = ctx.p--;
        state = 0;
      } else if (isMultiline && (c === 32 || c === 9)) {
        state = 2;
      } else {
        if (c === 98)
          parsed += "\b";
        else if (c === 116)
          parsed += "	";
        else if (c === 110)
          parsed += "\n";
        else if (c === 102)
          parsed += "\f";
        else if (c === 114)
          parsed += "\r";
        else if (c === 101)
          parsed += "\x1B";
        else if (c === 34)
          parsed += '"';
        else if (c === 92)
          parsed += "\\";
        else
          TomlError.x("unrecognised escape sequence", ctx);
        sliceStart = ctx.p + 1;
        state = 0;
      }
    } else if (c !== 32 && c !== 9) {
      if (state === 2)
        TomlError.x("invalid escape: only line-ending whitespace may be escaped", ctx, sliceStart);
      state = !isLiteral && c === 92 ? 1 : 0;
      sliceStart = ctx.p;
    }
  }
  TomlError.x("unfinished string", ctx, startPtr);
}

// node_modules/smol-toml/dist/date.js
var DATE_TIME_RE = /^(\d{4}-\d{2}-\d{2})?[Tt ]?(?:(\d{2}):\d{2}(?::\d{2}(?:\.\d+)?)?)?(Z|z|[-+]\d{2}:\d{2})?$/i;
var TomlDate = class _TomlDate extends Date {
  #hasDate = false;
  #hasTime = false;
  #offset = null;
  constructor(date, fasttype, unsafeDelim) {
    let hasDate = true;
    let hasTime = true;
    let offset = "Z";
    let c;
    if (typeof date === "string") {
      if (fasttype)
        prep: {
          if (fasttype < 3) {
            if (+date.slice(11, 13) > 23) {
              date = "";
              break prep;
            }
            if (fasttype === 2) {
              offset = null;
              date += "Z";
            } else if ((c = date.charCodeAt(date.length - 1)) !== 90 && c !== 122) {
              offset = date.slice(date.length - 6);
            }
            if (unsafeDelim)
              date = date.slice(0, 10) + "T" + date.slice(11);
          } else if (fasttype === 4) {
            date = +date.slice(0, 2) > 23 ? "" : `0000-01-01T${date}Z`;
          }
          hasDate = fasttype !== 4;
          hasTime = fasttype !== 3;
        }
      else {
        let match = date.match(DATE_TIME_RE);
        if (match) {
          if (!match[1]) {
            hasDate = false;
            date = `0000-01-01T${date}`;
          }
          hasTime = !!match[2];
          hasTime && date[10] === " " && (date = date.replace(" ", "T"));
          if (match[2] && +match[2] > 23) {
            date = "";
          } else {
            offset = match[3] || null;
            if (!offset && hasTime)
              date += "Z";
          }
        } else {
          date = "";
        }
      }
    }
    super(date);
    if (!isNaN(this.getTime())) {
      this.#hasDate = hasDate;
      this.#hasTime = hasTime;
      this.#offset = offset;
    }
  }
  isDateTime() {
    return this.#hasDate && this.#hasTime;
  }
  isLocal() {
    return !this.#hasDate || !this.#hasTime || !this.#offset;
  }
  isDate() {
    return this.#hasDate && !this.#hasTime;
  }
  isTime() {
    return this.#hasTime && !this.#hasDate;
  }
  isValid() {
    return this.#hasDate || this.#hasTime;
  }
  toISOString() {
    let iso = super.toISOString();
    if (this.isDate())
      return iso.slice(0, 10);
    if (this.isTime())
      return iso.slice(11, 23);
    if (this.#offset === null)
      return iso.slice(0, -1);
    if (this.#offset === "Z" || this.#offset === "z")
      return iso;
    let offset = +this.#offset.slice(1, 3) * 60 + +this.#offset.slice(4, 6);
    offset = this.#offset[0] === "-" ? offset : -offset;
    let offsetDate = new Date(this.getTime() - offset * 6e4);
    return offsetDate.toISOString().slice(0, -1) + this.#offset;
  }
  static wrapAsOffsetDateTime(jsDate, offset = "Z") {
    let date = new _TomlDate(jsDate);
    date.#offset = offset;
    return date;
  }
  static wrapAsLocalDateTime(jsDate) {
    let date = new _TomlDate(jsDate);
    date.#offset = null;
    return date;
  }
  static wrapAsLocalDate(jsDate) {
    let date = new _TomlDate(jsDate);
    date.#hasTime = false;
    date.#offset = null;
    return date;
  }
  static wrapAsLocalTime(jsDate) {
    let date = new _TomlDate(jsDate);
    date.#hasDate = false;
    date.#offset = null;
    return date;
  }
};

// node_modules/smol-toml/dist/extract.js
function isDigit(char, base = 10) {
  return base === 16 ? char > 47 && char < 58 || char > 64 && char < 71 || char > 96 && char < 103 : char > 47 && char < 48 + base;
}
function isEndOfValue(char, delim) {
  return char === 32 || char === 9 || char === 10 || char === 13 || // Structure end or next value delimiter
  delim && (char === delim || char === 44) || // Comment
  char === 35;
}
function extractValue(ctx, end3) {
  let errPtr = ctx.p;
  let c = ctx.s.charCodeAt(ctx.p);
  if (c === 91 || c === 123) {
    ctx.d-- || TomlError.x("document contains excessively nested structures. aborting.", ctx);
    let value = c === 91 ? parseArray(ctx) : parseInlineTable(ctx);
    ctx.d++;
    return value;
  }
  if (c === 34 || c === 39) {
    return parseString(ctx);
  }
  if (c === 116) {
    if (ctx.s.charCodeAt(++ctx.p) !== 114 || ctx.s.charCodeAt(++ctx.p) !== 117 || ctx.s.charCodeAt(++ctx.p) !== 101)
      TomlError.x("invalid value", ctx, errPtr);
    return ctx.p++, true;
  }
  if (c === 102) {
    if (ctx.s.charCodeAt(++ctx.p) !== 97 || ctx.s.charCodeAt(++ctx.p) !== 108 || ctx.s.charCodeAt(++ctx.p) !== 115 || ctx.s.charCodeAt(++ctx.p) !== 101)
      TomlError.x("invalid value", ctx, errPtr);
    return ctx.p++, false;
  }
  if (c === 43 || c === 45) {
    return parseNumber(ctx, ctx.p, ctx.s.charCodeAt(++ctx.p), 44 - c, end3);
  }
  if (ctx.s.charCodeAt(ctx.p + 4) === 45 && ctx.s.charCodeAt(ctx.p + 7) === 45) {
    return parseDate(ctx, c, end3);
  }
  if (ctx.s.charCodeAt(ctx.p + 2) === 58) {
    return parseTime(ctx, c, end3);
  }
  return parseNumber(ctx, ctx.p, c, 0, end3);
}
function parseNumber(ctx, startPtr, startChr, sign, endChr) {
  let c = startChr;
  let state = 0;
  let hasUnderscores = false;
  if (c === 105) {
    if (ctx.s.charCodeAt(++ctx.p) !== 110 || ctx.s.charCodeAt(++ctx.p) !== 102)
      TomlError.x("invalid value", ctx, startPtr);
    return ctx.p++, (sign || 1) / 0;
  }
  if (c === 110) {
    if (ctx.s.charCodeAt(++ctx.p) !== 97 || ctx.s.charCodeAt(++ctx.p) !== 110)
      TomlError.x("invalid value", ctx, startPtr);
    return ctx.p++, NaN;
  }
  if (c === 48) {
    if (++ctx.p >= ctx.s.length || isEndOfValue(c = ctx.s.charCodeAt(ctx.p), endChr))
      return ctx.bi === true ? 0n : 0;
    if (!sign) {
      if (c === 120)
        return parseIntegerBaseN(ctx, startPtr, 16, endChr);
      else if (c === 98)
        return parseIntegerBaseN(ctx, startPtr, 2, endChr);
      else if (c === 111)
        return parseIntegerBaseN(ctx, startPtr, 8, endChr);
    }
    if (c === 46)
      state = 2;
    else if (c === 101 || c === 69)
      state = 4;
    else
      TomlError.x("illegal leading zero", ctx, startPtr);
  } else if (!isDigit(c))
    TomlError.x("invalid value", ctx, startPtr);
  while (++ctx.p < ctx.s.length && (c = ctx.s.charCodeAt(ctx.p), !isEndOfValue(c, endChr))) {
    if (!state)
      state = 1;
    if (c === 95) {
      if (!(state & 1))
        TomlError.x("illegal underscore", ctx);
      state += 11;
      hasUnderscores = true;
    } else if (state === 1 && c === 46)
      state = 2;
    else if ((state === 1 || state === 3) && (c === 101 || c === 69))
      state = 4;
    else if (state === 4 && (c === 43 || c === 45)) {
      state = 6;
    } else if (!isDigit(c))
      TomlError.x(`illegal character in numeric literal`, ctx);
    else if (state > 9)
      state -= 11;
    else if (!(state & 1))
      state++;
  }
  if (!state) {
    let val = (startChr - 48) * (sign || 1);
    return ctx.bi === true ? BigInt(val) : val;
  }
  if (!(state & 1))
    TomlError.x("unfinished numeric value", ctx, startPtr);
  let str = ctx.s.slice(startPtr, ctx.p);
  if (hasUnderscores)
    str = str.replaceAll("_", "");
  return state > 1 ? parseFloat(str) : parseInteger(ctx, str, 10, startPtr);
}
function parseIntegerBaseN(ctx, startPtr, base, endChr) {
  let c, underscore = 1;
  while (++ctx.p < ctx.s.length && (c = ctx.s.charCodeAt(ctx.p), !isEndOfValue(c, endChr))) {
    if (c === 95) {
      if (underscore & 1)
        TomlError.x("illegal underscore", ctx);
      underscore = 3;
    } else if (!isDigit(c, base))
      TomlError.x(`illegal character in numeric literal`, ctx);
    else if (underscore & 1)
      underscore--;
  }
  if (underscore & 1)
    TomlError.x("unfinished numeric value", ctx);
  let str = ctx.s.slice(startPtr + 2, ctx.p);
  if (underscore)
    str = str.replaceAll("_", "");
  return parseInteger(ctx, str, base, startPtr);
}
function parseInteger(ctx, str, base, startPtr) {
  if (ctx.bi !== true)
    int: {
      let val = parseInt(str, base);
      if (!Number.isSafeInteger(val)) {
        if (ctx.bi)
          break int;
        TomlError.x("integer value cannot be represented losslessly", ctx, startPtr);
      }
      return val;
    }
  return base === 10 ? BigInt(str) : BigInt((base === 2 ? "0b" : base === 8 ? "0o" : "0x") + str);
}
function parseDate(ctx, c, endChr) {
  let startPtr = ctx.p++, unsafeSeparator;
  if (!isDigit(c) || !isDigit(ctx.s.charCodeAt(ctx.p++)) || !isDigit(ctx.s.charCodeAt(ctx.p++)) || !isDigit(ctx.s.charCodeAt(ctx.p++))) {
    return parseNumber(ctx, ctx.p = startPtr, c, 0, endChr);
  }
  ctx.p += 5;
  if (!isDigit(ctx.s.charCodeAt(ctx.p++)))
    TomlError.x("invalid date-time: date part is malformed", ctx, startPtr);
  if (ctx.p >= ctx.s.length || ((c = ctx.s.charCodeAt(ctx.p)) !== 32 || (unsafeSeparator = true, !isDigit(ctx.s.charCodeAt(ctx.p + 1)))) && c !== 84 && c !== 116) {
    let t2 = ctx.s.slice(startPtr, ctx.p);
    return readDate(ctx, t2, 3, false, startPtr);
  }
  if (ctx.s.charCodeAt(ctx.p += 3) !== 58)
    TomlError.x("invalid date-time: time part is malformed", ctx, startPtr);
  if (ctx.s.charCodeAt(ctx.p += 3) === 58)
    ctx.p += 3;
  if (ctx.s.charCodeAt(ctx.p) === 46)
    while (isDigit(ctx.s.charCodeAt(++ctx.p)))
      ;
  if (c = ctx.s.charCodeAt(ctx.p)) {
    if (c === 90 || c === 122) {
      let t2 = ctx.s.slice(startPtr, ++ctx.p);
      return readDate(ctx, t2, 1, unsafeSeparator, startPtr, "[+00:00]");
    }
    if (c === 43 || c === 45) {
      let t2 = ctx.s.slice(startPtr, ctx.p += 6);
      return readDate(ctx, t2, 1, unsafeSeparator, startPtr, !ctx.ld && "[" + ctx.s.slice(ctx.p - 6, ctx.p) + "]");
    }
  }
  let t = ctx.s.slice(startPtr, ctx.p);
  return readDate(ctx, t, 2, unsafeSeparator, startPtr);
}
function parseTime(ctx, c, endChr) {
  let start = ctx.p;
  if (!isDigit(c) || !isDigit(ctx.s.charCodeAt(++ctx.p))) {
    return parseNumber(ctx, --ctx.p, c, 0, endChr);
  }
  if (ctx.s.charCodeAt(ctx.p += 4) === 58)
    ctx.p += 3;
  if (ctx.s.charCodeAt(ctx.p) === 46)
    while (isDigit(ctx.s.charCodeAt(++ctx.p)))
      ;
  let t = ctx.s.slice(start, ctx.p);
  return readDate(ctx, t, 4, false, start);
}
function readDate(ctx, str, type, unsafeDelim, errPtr, temporalSuffix) {
  if (ctx.ld) {
    let date = new TomlDate(str, type, unsafeDelim);
    if (!date.isValid())
      TomlError.x("invalid date", ctx, errPtr);
    return date;
  }
  try {
    if (temporalSuffix)
      str += temporalSuffix;
    switch (type) {
      case 1:
        return Temporal.ZonedDateTime.from(str);
      case 2:
        return Temporal.PlainDateTime.from(str);
      case 3:
        return Temporal.PlainDate.from(str);
      case 4:
        return Temporal.PlainTime.from(str);
    }
  } catch (e) {
    TomlError.x(e instanceof Error ? e.message : "" + e, ctx, errPtr);
  }
}

// node_modules/smol-toml/dist/util.js
function skipComment(ctx) {
  for (; ctx.p < ctx.s.length; ctx.p++) {
    let c = ctx.s.charCodeAt(ctx.p);
    if (c === 10)
      break;
    if (c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10) {
      ctx.p++;
      break;
    }
    if (c < 32 && c !== 9 || c === 127) {
      TomlError.x("control characters are not allowed in comments", ctx);
    }
  }
}
function skipVoid(ctx, banNewLines, banComments) {
  let c;
  while (ctx.p < ctx.s.length) {
    while (ctx.p < ctx.s.length && ((c = ctx.s.charCodeAt(ctx.p)) === 32 || c === 9 || !banNewLines && (c === 10 || c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)))
      ctx.p++;
    if (banComments || c !== 35)
      break;
    skipComment(ctx);
  }
}

// node_modules/smol-toml/dist/struct.js
function parseKey(ctx, end3 = 61) {
  let startPtr;
  let state = 0;
  let parsed = [];
  let sliceStart;
  let c = ctx.s.charCodeAt(startPtr = ctx.p);
  do {
    if (c === end3) {
      if (!state)
        TomlError.x("unexpected end of key", ctx);
      if (state === 1)
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
      return ctx.p++, parsed;
    } else if (c === 46) {
      if (!state)
        TomlError.x("illegal empty bare key", ctx);
      if (state === 1)
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
      state = 0;
    } else if (!state && (c === 34 || c === 39)) {
      if (c === ctx.s.charCodeAt(ctx.p + 1) && c === ctx.s.charCodeAt(ctx.p + 2))
        TomlError.x("illegal quoted key: multiline strings are not allowed", ctx);
      parsed.push(parseString(ctx));
      state = 2;
      ctx.p--;
    } else if (c === 32 || c === 9) {
      if (state === 1) {
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
        state = 2;
      }
    } else if (state === 2 || c < 48 && c !== 45 || c > 57 && c < 65 || c > 90 && c < 97 && c !== 95 || c > 122) {
      TomlError.x("illegal character in key", ctx);
    } else if (!state) {
      state = 1;
      sliceStart = ctx.p;
    }
  } while (c = ctx.s.charCodeAt(++ctx.p));
  TomlError.x("incomplete key-value: cannot find end of key", ctx, startPtr);
}
function parseInlineTable(ctx) {
  let startPtr = ctx.p++;
  let res = /* @__PURE__ */ Object.create(null);
  let seen = /* @__PURE__ */ new Set();
  let c;
  while (ctx.p < ctx.s.length) {
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p)) === 125) {
      ctx.p++;
      return res;
    }
    let k;
    let t = res;
    let hasOwn = false;
    let errPtr = ctx.p;
    let key = parseKey(ctx);
    for (let i = 0; i < key.length; i++) {
      if (i)
        t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
      k = key[i];
      if ((hasOwn = Object.hasOwn(t, k)) && (typeof t[k] !== "object" || seen.has(t[k]))) {
        TomlError.x("trying to redefine an already defined value", ctx, errPtr);
      }
      let unsafe = k === "__proto__";
      if (ctx.uk && (unsafe || k === "constructor")) {
        t = ctx.uk !== 1 && TomlError.x("document contains an unsafe property", ctx, errPtr);
        break;
      }
      if (!hasOwn && unsafe) {
        Object.defineProperty(t, k, { enumerable: true, configurable: true, writable: true });
      }
    }
    if (hasOwn) {
      TomlError.x("trying to redefine an already defined value", ctx, errPtr);
    }
    skipVoid(ctx, true, true);
    let value = extractValue(
      ctx,
      125
      /* } */
    );
    if (t && typeof (t[k] = value) === "object")
      seen.add(value);
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p++)) === 125) {
      return res;
    }
    if (c !== 44)
      TomlError.x("expected comma or end of structure", ctx, ctx.p - 1);
  }
  TomlError.x("unfinished table", ctx, startPtr);
}
function parseArray(ctx) {
  let startPtr = ctx.p++;
  let res = [];
  let c;
  while (ctx.p < ctx.s.length) {
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p)) === 93) {
      ctx.p++;
      return res;
    }
    res.push(extractValue(
      ctx,
      93
      /* ] */
    ));
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p++)) === 93) {
      return res;
    }
    if (c !== 44)
      TomlError.x("expected comma or end of structure", ctx, ctx.p - 1);
  }
  TomlError.x("unfinished array", ctx, startPtr);
}

// node_modules/smol-toml/dist/parse.js
function peekTable(ctx, key, table, meta, type) {
  let t = table;
  let m = meta;
  let k;
  let hasOwn = false;
  let state;
  for (let i = 0; i < key.length; i++) {
    if (i) {
      t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
      m = (state = m[k]).c;
      if (type === 0 && (state.t === 1 || state.t === 2)) {
        return null;
      }
      if (state.t === 2) {
        let l = t.length - 1;
        t = t[l];
        m = m[l].c;
      }
    }
    k = key[i];
    if ((hasOwn = Object.hasOwn(t, k)) && m[k]?.t === 0 && m[k]?.d) {
      return null;
    }
    if (!hasOwn) {
      let unsafe = k === "__proto__";
      if (ctx.uk && (unsafe || k === "constructor"))
        return false;
      if (unsafe) {
        Object.defineProperty(t, k, { enumerable: true, configurable: true, writable: true });
        Object.defineProperty(m, k, { enumerable: true, configurable: true, writable: true });
      }
      m[k] = {
        t: i < key.length - 1 && type === 2 ? 3 : type,
        d: false,
        i: 0,
        c: /* @__PURE__ */ Object.create(null)
      };
    }
  }
  state = m[k];
  if (state.t !== type && !(type === 1 && state.t === 3)) {
    return null;
  }
  if (type === 2) {
    if (!state.d) {
      state.d = true;
      t[k] = [];
    }
    t[k].push(t = /* @__PURE__ */ Object.create(null));
    state.c[state.i++] = state = { t: 1, d: false, i: 0, c: /* @__PURE__ */ Object.create(null) };
  }
  if (state.d) {
    return null;
  }
  state.d = true;
  if (type === 1) {
    t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
  } else if (type === 0 && hasOwn) {
    return null;
  }
  return [k, t, state.c];
}
function validateTablePeek(ctx, peek, ptr) {
  if (peek === null || ctx.uk === 2)
    TomlError.x(peek === null ? "trying to redefine an already defined table or value" : "document contains an unsafe property", ctx, ptr);
}
function parse3(toml, options2 = {}) {
  let ctx = {
    s: toml,
    p: 0,
    d: options2.maxDepth ?? 1e3,
    bi: options2.integersAsBigInt ?? false,
    ld: options2.useLegacyDate ?? true,
    uk: options2.unsafeKeyBehaviour === "throw" ? 2 : options2.unsafeKeyBehaviour === "drop" ? 1 : 0
  };
  let res = /* @__PURE__ */ Object.create(null);
  let meta = /* @__PURE__ */ Object.create(null);
  let tmp;
  let skipping = false;
  let tbl = res;
  let m = meta;
  if (toml.charCodeAt(0) === 65279)
    ctx.p++;
  skipVoid(ctx);
  while (ctx.p < toml.length) {
    if (toml.charCodeAt(ctx.p) === 91) {
      let isTableArray = toml.charCodeAt(++ctx.p) === 91;
      tmp = ctx.p += +isTableArray;
      skipping = false;
      let k = parseKey(
        ctx,
        93
        /* ] */
      );
      if (isTableArray) {
        if (toml.charCodeAt(ctx.p) !== 93) {
          TomlError.x("expected end of table array declaration", ctx);
        }
        ctx.p++;
      }
      let p = peekTable(
        ctx,
        k,
        res,
        meta,
        isTableArray ? 2 : 1
        /* Type.EXPLICIT */
      );
      if (!p) {
        validateTablePeek(ctx, p, tmp);
        skipping = true;
      } else {
        m = p[2];
        tbl = p[1];
      }
    } else {
      tmp = ctx.p;
      let k = parseKey(ctx);
      let p = peekTable(
        ctx,
        k,
        tbl,
        m,
        0
        /* Type.DOTTED */
      );
      if (!p && !skipping)
        validateTablePeek(ctx, p, tmp);
      skipVoid(ctx, true, true);
      let v = extractValue(ctx, void 0);
      if (p && !skipping)
        p[1][p[0]] = v;
    }
    skipVoid(ctx, true);
    if (ctx.p < toml.length && (tmp = toml.charCodeAt(ctx.p)) !== 10 && (tmp !== 13 || toml.charCodeAt(ctx.p + 1) !== 10)) {
      TomlError.x("each key-value declaration must be followed by an end-of-line", ctx);
    }
    skipVoid(ctx);
  }
  return res;
}

// node_modules/smol-toml/dist/stringify.js
var HAS_WELLFORMED = !!"".isWellFormed;

// .typescript-build/src/installer/dependencies.mjs
import { existsSync as existsSync5, mkdirSync as mkdirSync3, mkdtempSync as mkdtempSync4, renameSync as renameSync3, rmSync as rmSync5, symlinkSync as symlinkSync2 } from "node:fs";
import { dirname as dirname3, isAbsolute as isAbsolute3, join as join10, resolve as resolve5 } from "node:path";
function compatiblePython() {
  for (const name of ["python3", "python"]) {
    const candidate = executable(name);
    if (!candidate)
      continue;
    const result = runStatus(candidate, ["--version"]);
    const version2 = result.stdout.match(/^Python (\d+)\.(\d+)/m);
    if (result.status === 0 && version2 && (Number(version2[1]) > 3 || version2[1] === "3" && Number(version2[2]) >= 11)) {
      return candidate;
    }
  }
  return void 0;
}
function checkout(writer, request) {
  const { name, repository: repository2, ref, target, replaceStaleCache, receiptKey } = request;
  if (!repository2.startsWith("https://"))
    throw new Error(`Expected an https repository URL for ${name}`);
  if (isLink(target))
    throw new Error(`Refusing a symlinked dependency checkout: ${target}`);
  if (existsSync5(target) && !existsSync5(join10(target, ".git"))) {
    if (!replaceStaleCache)
      throw new Error(`Refusing to replace existing folder without a Git checkout: ${target}`);
    console.log(`Replace stale cache ${target}`);
    if (writer.dryRun)
      return target;
    rmSync5(target, { recursive: true });
  }
  if (existsSync5(target)) {
    const git = verifiedGitDirectoryArgs(target);
    if (run("git", [...git, "config", "--get", "remote.origin.url"]) !== repository2) {
      throw new Error(`Checkout origin differs from manifest: ${target}`);
    }
    if (run("git", [...git, "status", "--porcelain"])) {
      throw new Error(`Local dependency edits must be resolved first: ${target}`);
    }
    console.log(`Update ${name} from ${repository2}`);
    if (writer.dryRun)
      return target;
    run("git", [...git, "fetch", "--depth", "1", "origin", ref]);
    run("git", [...git, "reset", "--hard", "FETCH_HEAD"]);
  } else {
    console.log(`Fetch ${name} from ${repository2}`);
    if (writer.dryRun)
      return target;
    mkdirSync3(dirname3(target), { recursive: true });
    const temp = mkdtempSync4(join10(dirname3(target), ".agentkit-checkout-"));
    withCleanup(`dependency checkout at ${target}`, () => {
      const source = join10(temp, "source");
      run("git", ["init", "-q", source]);
      run("git", ["-C", source, "remote", "add", "origin", repository2]);
      run("git", ["-C", source, "fetch", "--depth", "1", "origin", ref]);
      run("git", ["-C", source, "reset", "-q", "--hard", "FETCH_HEAD"]);
      renameSync3(source, target);
    }, () => rmSync5(temp, { recursive: true, force: true }));
  }
  const sha = run("git", [...verifiedGitDirectoryArgs(target), "rev-parse", "HEAD"]);
  const marker5 = join10(writer.state, "checkouts.json");
  writer.writeStateJson("checkouts.json", { ...readJson(marker5), [receiptKey]: { ref, sha } });
  return target;
}
function nativeSettings(writer, paths, tool) {
  const config = tool === "codex" ? join10(paths.tools.codex, "config.toml") : join10(paths.tools.claude, "settings.json");
  writer.validateNativePath(config, paths.tools[tool]);
  if (!existsSync5(config))
    return void 0;
  return tool === "codex" ? parse3(readText(config)) : readJson(config);
}
function nativePluginStates(settings, tool) {
  const entries = tool === "codex" ? settings.plugins : settings.enabledPlugins;
  if (!isRecord(entries))
    return {};
  return tool === "claude" ? entries : Object.fromEntries(Object.entries(entries).map(([id, state]) => [id, isRecord(state) ? state.enabled : void 0]));
}
function enabledNativePlugins(writer, paths, tool, name) {
  const settings = nativeSettings(writer, paths, tool);
  if (!settings)
    return void 0;
  return Object.entries(nativePluginStates(settings, tool)).filter(([id, enabled]) => id.split("@")[0] === name && enabled === true).map(([id]) => id);
}
var codexMigration = "codex-marketplace-migration.json";
var agentkitOrigin = /^https:\/\/github\.com\/VladButacu\/agentkit(?:\.git)?\/?$/i;
function ownedGitSource(paths, source) {
  if (agentkitOrigin.test(source))
    return true;
  return gitOrigin(paths.repo) === source;
}
function marketplaceSettings(settings, tool, marketplace3) {
  const entries = tool === "codex" ? settings.marketplaces : settings.extraKnownMarketplaces;
  const entry2 = isRecord(entries) ? entries[marketplace3] : void 0;
  return isRecord(entry2) ? entry2 : void 0;
}
function pinnedMarketplace(writer, paths, settings, tool) {
  const entry2 = marketplaceSettings(settings, tool, "agentkit");
  if (!entry2) {
    if (tool === "claude") {
      const cache = join10(paths.tools.claude, "plugins", "known_marketplaces.json");
      writer.validateNativePath(cache, paths.tools.claude);
      const cached = readJson(cache);
      return Object.hasOwn(cached, "agentkit") ? { kind: "foreign" } : { kind: "unconfigured" };
    }
    const pending = readJson(join10(paths.state, codexMigration));
    if (pending.repo === resolved(paths.repo) && typeof pending.remote === "string" && ownedGitSource(paths, pending.remote)) {
      return { kind: "owned-legacy", remote: pending.remote };
    }
    return { kind: "unconfigured" };
  }
  const source = tool === "codex" ? entry2 : entry2.source;
  if (isRecord(source)) {
    const location = tool === "codex" && source.source_type === "local" ? source.source : source.source === "directory" ? source.path : void 0;
    if (typeof location === "string" && isAbsolute3(location) && resolved(location) === resolved(paths.repo)) {
      return { kind: "owned-local" };
    }
    const remote = tool === "codex" && source.source_type === "git" ? source.source : source.source === "git" ? source.url : void 0;
    if (typeof remote === "string" && !source.ref && !source.sparse_paths && !source.sparsePaths && ownedGitSource(paths, remote)) {
      return { kind: "owned-legacy", remote };
    }
  }
  return { kind: "foreign" };
}
function agentkitMarketplaceOwnership(writer, paths, tool) {
  const source = pinnedMarketplace(writer, paths, nativeSettings(writer, paths, tool) ?? {}, tool);
  if (source.kind === "owned-legacy" || source.kind === "owned-local")
    return "owned";
  return source.kind === "foreign" ? "foreign" : "unconfigured";
}
function repointMarketplace(writer, paths, tool, repository2, legacy) {
  if (tool === "claude") {
    const before = marketplaceSettings(nativeSettings(writer, paths, tool) ?? {}, tool, "agentkit");
    run(tool, ["plugin", "marketplace", "add", repository2, "--scope", "user"]);
    const settings = nativeSettings(writer, paths, tool) ?? {};
    const current = marketplaceSettings(settings, tool, "agentkit");
    if (before && current && isRecord(settings.extraKnownMarketplaces)) {
      writer.writeJson(join10(paths.tools.claude, "settings.json"), {
        ...settings,
        extraKnownMarketplaces: {
          ...settings.extraKnownMarketplaces,
          agentkit: { ...current, ...before, source: current.source }
        }
      }, paths.tools.claude);
    }
    return;
  }
  const marker5 = join10(paths.state, codexMigration);
  writer.writeStateJson(codexMigration, { repo: resolved(paths.repo), remote: legacy });
  if (marketplaceSettings(nativeSettings(writer, paths, tool) ?? {}, tool, "agentkit")) {
    run(tool, ["plugin", "marketplace", "remove", "agentkit"]);
  }
  try {
    run(tool, ["plugin", "marketplace", "add", repository2]);
  } catch (error) {
    try {
      if (!marketplaceSettings(nativeSettings(writer, paths, tool) ?? {}, tool, "agentkit")) {
        run(tool, ["plugin", "marketplace", "add", legacy]);
      }
      if (existsSync5(marker5))
        writer.removeFile(marker5);
    } catch (recoveryError) {
      throw new Error(`Could not register the pinned Codex marketplace (${recoveryDiagnostic(error)}); recovery failed while trying to restore its previous source or clear migration state (${recoveryDiagnostic(recoveryError)}). Retry the install.`, { cause: new AggregateError([error, recoveryError]) });
    }
    throw new Error(`Could not register the pinned Codex marketplace (${recoveryDiagnostic(error)}); the previous marketplace state was restored. Retry the install.`, { cause: error });
  }
  if (existsSync5(marker5))
    writer.removeFile(marker5);
}
function reconcileNativePlugin(writer, paths, tool, install2) {
  const { name, repository: repository2, marketplace: marketplace3 = name, policy } = install2;
  const refresh = policy === "managed-refresh";
  const preserveDisabled = policy !== "install";
  const settings = nativeSettings(writer, paths, tool) ?? {};
  const states = nativePluginStates(settings, tool);
  const id = `${name}@${marketplace3}`;
  const existing = Object.keys(states).filter((key) => key.split("@")[0] === name && states[key] === true);
  if (preserveDisabled && states[id] === false && !existing.length) {
    console.log(`Keep native ${tool} plugin ${id} disabled`);
    return true;
  }
  if (existing.length > 1)
    throw new Error(`Multiple enabled ${name} plugins in ${tool}; choose one native installation`);
  const active = existing[0];
  const pinned = name === "agentkit" && marketplace3 === name && repository2 === paths.repo;
  const source = pinned ? pinnedMarketplace(writer, paths, settings, tool) : { kind: "unconfigured" };
  if (source.kind === "foreign") {
    console.log(`Keep the existing ${tool} marketplace named ${marketplace3}`);
    return !!active;
  }
  const owned2 = source.kind === "owned-legacy" || source.kind === "owned-local";
  if (active && (active !== id || !owned2 && (pinned || !refresh))) {
    console.log(`Keep native ${tool} plugin ${active}; its marketplace owns updates`);
    return true;
  }
  if (!executable(tool)) {
    if (active && source.kind === "owned-legacy")
      throw new Error("Restore the host CLI to finish moving the Agentkit marketplace.");
    if (active)
      return !refresh;
    console.log(`PENDING: ${tool} CLI unavailable; installing ${name} as skills only`);
    return false;
  }
  const location = pinned ? resolve5(repository2) : repository2;
  const installArgs = ["plugin", tool === "codex" ? "add" : "install", id];
  if (owned2 || active) {
    console.log(`Refresh native ${tool} plugin ${id}`);
    if (!writer.dryRun) {
      if (source.kind === "owned-legacy") {
        repointMarketplace(writer, paths, tool, location, source.remote);
      } else if (active && tool === "claude" && source.kind === "unconfigured") {
        run(tool, ["plugin", "marketplace", "update", marketplace3]);
      } else if (active && tool === "codex") {
        const entry2 = marketplaceSettings(settings, tool, marketplace3);
        const marketplaceSource = isRecord(entry2?.source) ? entry2.source : entry2;
        if (source.kind !== "owned-local" && marketplaceSource?.source_type === "git") {
          run(tool, ["plugin", "marketplace", "upgrade", marketplace3]);
        }
      }
      if (active && tool === "claude")
        run(tool, ["plugin", "update", id, "--scope", "user"]);
      else
        run(tool, installArgs);
    }
    return true;
  }
  console.log(`Install native ${tool} plugin ${id} from ${location}`);
  if (!writer.dryRun) {
    try {
      if (tool === "codex")
        mkdirSync3(paths.tools.codex, { recursive: true });
      run(tool, ["plugin", "marketplace", "add", location]);
      run(tool, installArgs);
    } catch (error) {
      console.log(`PENDING: native ${tool} install failed (${error instanceof Error ? error.message : error}); using skills fallback`);
      return false;
    }
  }
  console.log(`PENDING: review native hook trust if prompted, then start a new ${tool} session`);
  return true;
}
function installDesloppify(writer, source, ref = "HEAD") {
  const windows = process.platform === "win32";
  const environment = join10(writer.data, "desloppify");
  const scripts = join10(environment, windows ? "Scripts" : "bin");
  const command = join10(scripts, windows ? "desloppify.exe" : "desloppify");
  const link = join10(writer.home, ".local", "bin", "desloppify");
  const installed = executable("desloppify") ?? (windows ? void 0 : executable("desloppify", dirname3(link)));
  if (installed && resolved(installed) !== resolved(command)) {
    console.log("Keep installed Desloppify CLI; upstream owns its version");
    return;
  }
  const checkout2 = readJson(join10(writer.state, "checkouts.json")).desloppify;
  const sha = isRecord(checkout2) && typeof checkout2.sha === "string" ? checkout2.sha : void 0;
  const installedPin = readJson(join10(writer.state, "desloppify-install.json"));
  if (!windows && present(link) && (!isLink(link) || readTargetSource(link) !== resolve5(command))) {
    throw new Error(`Refusing to replace existing executable: ${link}`);
  }
  if (sha && installedPin.ref === ref && installedPin.sha === sha && existsSync5(command)) {
    if (!windows && !isLink(link)) {
      mkdirSync3(dirname3(link), { recursive: true });
      symlinkSync2(command, link);
    }
    console.log(`Keep managed Desloppify CLI at ${ref}`);
    return;
  }
  console.log(`Install isolated Desloppify CLI from ${ref} at ${source}; no upstream setup or hooks`);
  if (writer.dryRun)
    return;
  if (existsSync5(environment) && !existsSync5(join10(environment, "pyvenv.cfg"))) {
    rmSync5(environment, { recursive: true });
  }
  if (!existsSync5(command)) {
    const python = compatiblePython();
    if (!python)
      throw new Error("Managed Desloppify requires Python 3.11 or newer to create its isolated environment");
    run(python, ["-m", "venv", environment]);
  }
  run(join10(scripts, windows ? "python.exe" : "python"), ["-m", "pip", "install", "--upgrade", `${source}[full]`]);
  run(command, ["--version"]);
  if (sha)
    writer.writeStateJson("desloppify-install.json", { ref, sha });
  if (windows)
    console.log(`PENDING: add ${scripts} to PATH to run desloppify`);
  else if (!isLink(link)) {
    mkdirSync3(dirname3(link), { recursive: true });
    symlinkSync2(command, link);
  }
}

// .typescript-build/src/installer/hosts/cursor/installation.mjs
import { existsSync as existsSync6, mkdirSync as mkdirSync4, renameSync as renameSync4 } from "node:fs";
import { join as join12 } from "node:path";

// .typescript-build/src/installer/hosts/cursor/hooks.mjs
import { join as join11, sep as sep3 } from "node:path";
var engineeringEvents = ["sessionStart", "beforeSubmitPrompt"];
var telemetryEvents = [...engineeringEvents, "sessionEnd", "stop", "postToolUse", "postToolUseFailure", "subagentStart", "subagentStop"];
function syncCursorHooks(writer, paths, enabled) {
  const path3 = join11(paths.tools.cursor, "hooks.json");
  writer.validateNativePath(path3, paths.tools.cursor);
  if (!enabled && !present(path3))
    return;
  const settings = readJson(path3);
  if (settings.hooks !== void 0 && !isRecord(settings.hooks))
    throw new Error("Invalid Cursor hooks configuration");
  const hooks2 = { ...settings.hooks };
  const entry2 = join11("hooks", "engineering", "engineering-mode.mjs");
  const recorder2 = join11("hooks", "telemetry", "record.mjs");
  const args2 = ["cursor", "--agentkit-managed"];
  const command = commandLine([process.execPath, join11(paths.repo, entry2), ...args2]);
  const record2 = commandLine([process.execPath, join11(paths.repo, recorder2), ...args2]);
  const suffix = ` ${commandLine(args2)}`;
  const owns = (hook) => {
    if (!isRecord(hook) || typeof hook.command !== "string" || !hook.command.endsWith(suffix))
      return false;
    const executablePath = hook.command.slice(0, -suffix.length).replace(/["']$/, "");
    return [entry2, recorder2].some((script) => executablePath.endsWith(`${sep3}${script}`));
  };
  let changed = false;
  for (const event of telemetryEvents) {
    const entries = hooks2[event];
    if (entries !== void 0 && !Array.isArray(entries))
      throw new Error(`Invalid Cursor ${event} hooks configuration`);
    const retained = (entries ?? []).filter((hook) => !owns(hook));
    if (!enabled && retained.length === (entries?.length ?? 0))
      continue;
    changed = true;
    if (enabled && engineeringEvents.includes(event))
      retained.push({ command });
    if (enabled)
      retained.push({ command: record2, timeout: 2 });
    if (retained.length)
      hooks2[event] = retained;
    else
      delete hooks2[event];
  }
  if (changed)
    writer.writeJson(path3, { ...settings, version: settings.version ?? 1, hooks: hooks2 }, paths.tools.cursor);
}
function syncCursorDashboard(writer, paths, enabled) {
  const target = join11(paths.tools.cursor, "extensions", "vladbutacu.agentkit-dashboard-1.0.0");
  if (!enabled) {
    writer.removeOwned(target);
    return;
  }
  const source = join11(paths.repo, "hooks", "cursor", "extension");
  if (!present(join11(source, "package.json")))
    return;
  if (present(target) && !writer.owned(target)) {
    console.log(`PENDING: Keeping the existing Cursor extension at ${target}`);
    return;
  }
  writer.syncManagedTarget(target, source);
}

// .typescript-build/src/installer/hosts/cursor/installation.mjs
var marketplace = "agentkit";
function pluginPath(paths) {
  return join12(paths.tools.cursor, "plugins", "local", marketplace);
}
function cursorPluginPresent(paths) {
  return existsSync6(join12(pluginPath(paths), ".cursor-plugin", "plugin.json"));
}
function ownsCursorPlugin(paths, repository2) {
  const target = pluginPath(paths);
  return repository2 !== void 0 && (repository2 === paths.repo && readTargetSource(target) === resolved(paths.repo) || !isLink(target) && existsSync6(join12(target, ".git")) && run("git", [
    ...verifiedGitDirectoryArgs(target),
    "config",
    "--get",
    "remote.origin.url"
  ]) === repository2);
}
function cursorReleaseTag(paths, writer) {
  const pinned = exactTag(paths.repo);
  if (pinned)
    return pinned;
  const git = verifiedGitDirectoryArgs(paths.repo);
  if (!writer.dryRun)
    run("git", [...git, "fetch", "-q", "--tags", "origin"]);
  run("git", [...git, "rev-parse", "--verify", "refs/remotes/origin/main"]);
  const recent = latestPublishedRelease(git)?.tag;
  if (recent)
    console.log(`PENDING: this tree is unreleased, so the Cursor clone pins the newest tag ${recent}`);
  return recent || void 0;
}
function reconcileCursorPlugin(writer, paths, repository2, existing, refreshNative) {
  if (!repository2)
    return false;
  try {
    if (repository2 === paths.repo) {
      writer.syncManagedTarget(pluginPath(paths), paths.repo, "copy");
    } else {
      const tag = cursorReleaseTag(paths, writer);
      if (!tag)
        throw new Error("No release tag is available for the Cursor plugin");
      checkout(writer, {
        name: marketplace,
        repository: repository2,
        ref: tag,
        target: pluginPath(paths),
        replaceStaleCache: false,
        receiptKey: "$cursor:agentkit"
      });
    }
    console.log("Cursor: reload Cursor to load the agentkit plugin");
    return true;
  } catch (error) {
    if (existing || refreshNative && readTargetSource(pluginPath(paths)) !== void 0)
      throw error;
    console.log(`PENDING: Cursor plugin could not be installed (${error instanceof Error ? error.message : error}); using skills fallback`);
    return false;
  }
}
function removeCursorPlugin(writer, paths, repository2) {
  const target = pluginPath(paths);
  if (!existsSync6(target))
    return true;
  if (!ownsCursorPlugin(paths, repository2)) {
    console.log(`PENDING: ${target} is not this repository's clone; move it yourself`);
    return false;
  }
  const backup = join12(writer.backup, "cursor-plugin");
  console.log(`Move ${target} to ${backup}`);
  if (!writer.dryRun) {
    mkdirSync4(writer.backup, { mode: 448, recursive: true });
    renameSync4(target, backup);
  }
  return true;
}
function installCursor(writer, paths, options2) {
  writer.syncManagedTargets(join12(paths.tools.cursor, "skills"), {
    ...options2.pluginSkills,
    ...options2.delivery === "plugin" ? options2.featureSkills : options2.ownSkills
  });
  syncCursorHooks(writer, paths, options2.delivery === "links");
  syncCursorDashboard(writer, paths, true);
}
function uninstallCursor(writer, paths) {
  syncCursorHooks(writer, paths, false);
  syncCursorDashboard(writer, paths, false);
}

// .typescript-build/src/installer/hosts/pi/installation.mjs
import { existsSync as existsSync7 } from "node:fs";
import { join as join13, resolve as resolve6 } from "node:path";
import { pathToFileURL } from "node:url";
function piManifestPresent(paths) {
  const manifest = readJson(join13(paths.repo, "package.json"));
  return isRecord(manifest.pi) && Array.isArray(manifest.pi.skills);
}
function piPackageRegistered(paths) {
  const packages = readJson(join13(paths.tools.pi, "settings.json")).packages;
  if (!Array.isArray(packages))
    return false;
  const root = resolved(paths.repo);
  return packages.some((entry2) => {
    const source = typeof entry2 === "string" ? entry2 : isRecord(entry2) ? entry2.source : void 0;
    if (typeof source !== "string" || /^(npm|git):|^[a-z]+:\/\//i.test(source))
      return false;
    return resolved(resolve6(paths.tools.pi, source)) === root;
  });
}
function reconcilePiPackage(writer, paths) {
  if (!piManifestPresent(paths))
    return false;
  if (piPackageRegistered(paths))
    return true;
  if (!executable("pi")) {
    console.log("PENDING: put the pi CLI on PATH to load Agentkit as a Pi package; using skill links");
    return false;
  }
  console.log(`Install Pi package ${resolved(paths.repo)}`);
  if (writer.dryRun)
    return true;
  try {
    run("pi", ["install", resolved(paths.repo)]);
  } catch (error) {
    console.log(`PENDING: Pi package install failed (${error instanceof Error ? error.message : error}); using skill links`);
    return false;
  }
  return piPackageRegistered(paths);
}
function removePiPackage(writer, paths) {
  if (!piPackageRegistered(paths))
    return true;
  if (!executable("pi")) {
    console.log(`PENDING: restore the pi CLI to PATH or remove ${paths.repo} from the packages in ${join13(paths.tools.pi, "settings.json")}`);
    return false;
  }
  console.log(`Remove Pi package ${resolved(paths.repo)}`);
  if (writer.dryRun)
    return true;
  try {
    run("pi", ["remove", resolved(paths.repo)]);
  } catch (error) {
    console.log(`PENDING: Pi package removal failed (${error instanceof Error ? error.message : error})`);
    return false;
  }
  return !piPackageRegistered(paths);
}
var extensionMarker = "// agentkit: generated Pi extension; install replaces this file";
function syncPiExtension(writer, paths, enabled) {
  const file2 = join13(paths.tools.pi, "extensions", "agentkit.mjs");
  writer.validateNativeParent(file2, paths.tools.pi);
  const present2 = existsSync7(file2) || isLink(file2);
  const owned2 = present2 && !isLink(file2) && readText(file2).startsWith(extensionMarker);
  if (!enabled) {
    if (owned2)
      writer.removeFile(file2, paths.tools.pi);
    return;
  }
  if (present2 && !owned2) {
    console.log(`PENDING: ${file2} is an extension you wrote; agentkit leaves it alone`);
    return;
  }
  const source = pathToFileURL(join13(paths.repo, "hooks", "pi", "extension.mjs")).href;
  writer.writeText(file2, `${extensionMarker}
export { default } from ${JSON.stringify(source)};
`, paths.tools.pi);
}

// .typescript-build/src/installer/delivery.mjs
var nativeChannels = /* @__PURE__ */ new Set(["claude", "codex", "cursor", "pi"]);
var marketplace2 = "agentkit";
var corePlugin = "agentkit@agentkit";
function deliveryState(paths) {
  return join14(paths.state, "delivery.json");
}
function persisted(paths) {
  const saved = readJson(deliveryState(paths));
  const resolved3 = {};
  const preferences = {};
  const preference = saved.preference === "links" ? "links" : "native";
  if (isRecord(saved.resolved)) {
    for (const tool of Object.keys(paths.tools)) {
      const mode = saved.resolved[tool];
      if (mode !== "plugin" && mode !== "links")
        continue;
      resolved3[tool] = mode;
      const setting = isRecord(saved.preferences) ? saved.preferences[tool] : void 0;
      preferences[tool] = setting === "native" || setting === "links" ? setting : preference;
    }
  }
  return { complete: saved.complete !== false, preference, preferences, resolved: resolved3 };
}
function installedDeliveryTools(paths) {
  const saved = persisted(paths);
  return saved.complete ? Object.keys(saved.resolved) : [];
}
function hasCompletedDelivery(paths) {
  return existsSync8(deliveryState(paths)) && persisted(paths).complete;
}
function legacySharedSkills(paths) {
  return join14(paths.home, ".agents", "skills");
}
function packageSource(path3) {
  const origin = lstatSync6(join14(path3, ".git"), { throwIfNoEntry: false }) ? gitOrigin(path3) : void 0;
  return origin ?? (existsSync8(join14(path3, ".agentkit-package")) ? path3 : void 0);
}
function removeNative(writer, paths, tool, repository2) {
  if (tool === "cursor")
    return removeCursorPlugin(writer, paths, repository2);
  if (tool === "pi")
    return removePiPackage(writer, paths);
  if (tool !== "claude" && tool !== "codex")
    return false;
  const installed = enabledNativePlugins(writer, paths, tool, marketplace2);
  const ownership = agentkitMarketplaceOwnership(writer, paths, tool);
  if (ownership === "foreign" || installed?.length && (ownership !== "owned" || !installed.includes(corePlugin)))
    return true;
  const verb = tool === "claude" ? "uninstall" : "remove";
  if (!executable(tool)) {
    if (installed?.length === 0)
      return true;
    const config = tool === "codex" ? join14(paths.tools.codex, "config.toml") : join14(paths.tools.claude, "settings.json");
    console.log(`PENDING: restore the ${tool} CLI to PATH or disable the native agentkit plugin in ${config}`);
    return false;
  }
  console.log(`Remove native ${tool} plugin ${corePlugin}`);
  if (writer.dryRun)
    return true;
  try {
    run(tool, ["plugin", verb, corePlugin]);
    return true;
  } catch (error) {
    console.log(`PENDING: ${tool} plugin removal failed (${error instanceof Error ? error.message : error})`);
    return false;
  }
}
function reconcileTool(writer, paths, tool, wanted, savedMode, repository2, refreshNative, strictNative = false) {
  const existingCursor = tool === "cursor" && cursorPluginPresent(paths);
  if (wanted === "links" || !nativeChannels.has(tool)) {
    const external = tool === "codex" || tool === "claude" ? enabledNativePlugins(writer, paths, tool, marketplace2)?.some((id) => savedMode !== "plugin" || id !== corePlugin || agentkitMarketplaceOwnership(writer, paths, tool) !== "owned") : tool === "pi" ? savedMode !== "plugin" && piPackageRegistered(paths) : existingCursor && savedMode !== "plugin";
    if (external)
      throw new Error(`Disable the existing Agentkit plugin in ${tool} before installing linked skills.`);
    if (savedMode === "plugin" && !removeNative(writer, paths, tool, repository2)) {
      throw new Error(`Retry the install after removing the native Agentkit plugin from ${tool}.`);
    }
    return "links";
  }
  if (tool === "cursor" && existingCursor && !ownsCursorPlugin(paths, repository2)) {
    throw new Error("The existing Cursor Agentkit plugin is managed outside this installer.");
  }
  if (tool === "claude" || tool === "codex") {
    const manifest = tool === "codex" ? ".agents/plugins/marketplace.json" : ".claude-plugin/marketplace.json";
    const source = existsSync8(join14(paths.repo, manifest)) ? paths.repo : repository2;
    const nativeDeliveryHandled = source && reconcileNativePlugin(writer, paths, tool, {
      name: marketplace2,
      repository: source,
      marketplace: marketplace2,
      policy: refreshNative && savedMode === "plugin" ? "managed-refresh" : "install"
    });
    if (refreshNative && savedMode === "plugin" && !nativeDeliveryHandled) {
      throw new Error(`Could not refresh the Agentkit plugin for ${tool}.`);
    }
    if (strictNative && wanted === "native" && !nativeDeliveryHandled)
      throw new Error(`Native Agentkit delivery could not be verified for ${tool}.`);
    return nativeDeliveryHandled ? "plugin" : "links";
  }
  if (tool === "cursor") {
    const installed = reconcileCursorPlugin(writer, paths, repository2, existingCursor, refreshNative);
    if (strictNative && wanted === "native" && !installed)
      throw new Error("Native Agentkit delivery could not be verified for Cursor.");
    return installed ? "plugin" : savedMode ?? "links";
  }
  if (tool === "pi") {
    const installed = reconcilePiPackage(writer, paths);
    if (strictNative && wanted === "native" && !installed)
      throw new Error("Native Agentkit delivery could not be verified for Pi.");
    return installed ? "plugin" : "links";
  }
  return savedMode ?? "links";
}
function applyDeliveryPreferences(writer, paths, selected, override, refreshNative = false, scoped = false, strictNative = false) {
  const saved = persisted(paths);
  const preference = override ?? saved.preference;
  const deliveryTools = new Set(selected);
  const shared = legacySharedSkills(paths);
  if (!scoped && statSync6(shared, { throwIfNoEntry: false })?.isDirectory() && readdirSync5(shared).some((name) => writer.owned(join14(shared, name)))) {
    for (const tool of Object.keys(saved.resolved)) {
      if (sharedReaders.has(tool))
        deliveryTools.add(tool);
    }
  }
  const preferences = { ...saved.preferences };
  const resolved3 = { ...saved.resolved };
  const repository2 = packageSource(paths.repo);
  const desired = new Map([...deliveryTools].map((tool) => [
    tool,
    selected.has(tool) ? override ?? preferences[tool] ?? preference : preferences[tool] ?? preference
  ]));
  for (const [tool, wanted] of desired)
    preferences[tool] = wanted;
  const sorted = (entries) => Object.fromEntries(Object.entries(entries).sort());
  const state = () => ({ preference, preferences: sorted(preferences), resolved: sorted(resolved3) });
  if (!scoped)
    writer.writeStateJson("delivery.json", { ...state(), complete: false });
  for (const tool of deliveryTools) {
    const wanted = desired.get(tool);
    resolved3[tool] = reconcileTool(writer, paths, tool, wanted, resolved3[tool], repository2, refreshNative, strictNative);
    if (!scoped)
      writer.writeStateJson("delivery.json", { ...state(), complete: false });
  }
  const completedState = state();
  return { modes: resolved3, deliveryTools, complete: () => writer.writeStateJson("delivery.json", { ...completedState, complete: true }) };
}
function cleanDelivery(writer, paths) {
  const saved = persisted(paths);
  const repository2 = packageSource(paths.repo);
  const failed = [];
  for (const [tool, mode] of Object.entries(saved.resolved)) {
    if (mode !== "plugin")
      continue;
    const host = tool;
    try {
      if (removeNative(writer, paths, host, repository2)) {
        delete saved.resolved[host];
        continue;
      }
    } catch (error) {
      console.log(`PENDING: ${host} plugin removal failed (${error instanceof Error ? error.message : error})`);
    }
    failed.push(host);
  }
  if (failed.length) {
    writer.writeStateJson("delivery.json", saved);
    throw new Error(`Could not remove the native Agentkit plugin from ${failed.join(", ")}. Retry uninstall after restoring the host CLI.`);
  }
  const state = deliveryState(paths);
  if (existsSync8(state))
    writer.removeFile(state);
}
function removeDeliveryTool(writer, paths, tool) {
  const saved = persisted(paths);
  const mode = saved.resolved[tool];
  if (!mode)
    throw new Error(`No Agentkit delivery is recorded for ${tool}.`);
  if (mode === "plugin") {
    const ownership = tool === "claude" || tool === "codex" ? agentkitMarketplaceOwnership(writer, paths, tool) : "owned";
    if (ownership === "foreign")
      throw new Error(`Open ${tool} to remove its host-managed Agentkit plugin first.`);
    if (!removeNative(writer, paths, tool, packageSource(paths.repo))) {
      throw new Error(`Could not remove the native Agentkit plugin from ${tool}.`);
    }
  }
  delete saved.resolved[tool];
  delete saved.preferences[tool];
  const path3 = deliveryState(paths);
  if (Object.keys(saved.resolved).length) {
    writer.writeStateJson("delivery.json", { ...saved, complete: true });
  } else {
    writer.removeFile(path3);
  }
}

// .typescript-build/src/installer/engineering-wiring.mjs
import { existsSync as existsSync9 } from "node:fs";
import { join as join15 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual2 } from "node:util";

// .typescript-build/hooks/claude-mode.json
var claude_mode_default = {
  hooks: {
    SessionStart: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/engineering/engineering-mode.mjs" claude'
          }
        ]
      },
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/telemetry/record.mjs" claude',
            timeout: 2
          }
        ]
      }
    ],
    UserPromptSubmit: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/engineering/engineering-mode.mjs" claude'
          }
        ]
      },
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/telemetry/record.mjs" claude',
            timeout: 2
          }
        ]
      }
    ],
    SubagentStart: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/engineering/engineering-mode.mjs" claude'
          }
        ]
      },
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/telemetry/record.mjs" claude',
            timeout: 2
          }
        ]
      }
    ],
    SessionEnd: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/telemetry/record.mjs" claude',
            timeout: 2
          }
        ]
      }
    ],
    UserPromptExpansion: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/telemetry/record.mjs" claude',
            timeout: 2
          }
        ]
      }
    ],
    Stop: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/telemetry/record.mjs" claude',
            timeout: 2
          }
        ]
      }
    ],
    StopFailure: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/telemetry/record.mjs" claude',
            timeout: 2
          }
        ]
      }
    ],
    PostToolUse: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/telemetry/record.mjs" claude',
            timeout: 2
          }
        ]
      }
    ],
    PostToolUseFailure: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/telemetry/record.mjs" claude',
            timeout: 2
          }
        ]
      }
    ],
    SubagentStop: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/telemetry/record.mjs" claude',
            timeout: 2
          }
        ]
      }
    ]
  }
};

// .typescript-build/hooks/codex-mode.json
var codex_mode_default = {
  hooks: {
    SessionStart: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/engineering/engineering-mode.mjs" codex',
            statusMessage: "Agentkit \xB7 Load engineering mode"
          }
        ]
      },
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/telemetry/record.mjs" codex',
            timeout: 2
          }
        ]
      }
    ],
    UserPromptSubmit: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/engineering/engineering-mode.mjs" codex',
            statusMessage: "Agentkit \xB7 Handle mode and stats commands"
          }
        ]
      },
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/telemetry/record.mjs" codex',
            timeout: 2
          }
        ]
      }
    ],
    SubagentStart: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/engineering/engineering-mode.mjs" codex',
            statusMessage: "Agentkit \xB7 Load engineering mode for subagent"
          }
        ]
      },
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/telemetry/record.mjs" codex',
            timeout: 2
          }
        ]
      }
    ],
    SessionEnd: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/telemetry/record.mjs" codex',
            timeout: 2
          }
        ]
      }
    ],
    Stop: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/telemetry/record.mjs" codex',
            timeout: 2
          }
        ]
      }
    ],
    Interrupt: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/telemetry/record.mjs" codex',
            timeout: 2
          }
        ]
      }
    ],
    PreToolUse: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/telemetry/record.mjs" codex',
            timeout: 2
          }
        ]
      }
    ],
    PostToolUse: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/telemetry/record.mjs" codex',
            timeout: 2
          }
        ]
      }
    ],
    SubagentStop: [
      {
        hooks: [
          {
            type: "command",
            command: 'node "${PLUGIN_ROOT}/hooks/telemetry/record.mjs" codex',
            timeout: 2
          }
        ]
      }
    ]
  }
};

// .typescript-build/src/installer/engineering-wiring.mjs
function hookPolicy(host) {
  const root = (host === "claude" ? claude_mode_default : codex_mode_default).hooks;
  if (!isRecord(root))
    throw new Error(`Invalid ${host} native hook manifest`);
  const policy = /* @__PURE__ */ new Map();
  for (const [event, groups] of Object.entries(root)) {
    if (!Array.isArray(groups))
      throw new Error(`Invalid ${host} native hook event: ${event}`);
    for (const group of groups) {
      if (!isRecord(group) || !Array.isArray(group.hooks))
        throw new Error(`Invalid ${host} native hook group: ${event}`);
      for (const hook of group.hooks) {
        if (!isRecord(hook) || typeof hook.command !== "string")
          throw new Error(`Invalid ${host} native hook: ${event}`);
        const current = policy.get(event) ?? { telemetry: false };
        if (hook.command.includes("/hooks/engineering/engineering-mode.mjs")) {
          current.engineering = "statusMessage" in hook && typeof hook.statusMessage === "string" ? hook.statusMessage : "";
        } else if (hook.command.includes("/hooks/telemetry/record.mjs"))
          current.telemetry = true;
        policy.set(event, current);
      }
    }
  }
  return policy;
}
function handler(host, executable2, script) {
  const args2 = [script, host];
  return host === "claude" && process.platform !== "win32" ? { type: "command", command: executable2, args: args2 } : { type: "command", command: commandLine([executable2, ...args2]) };
}
function syncHooks(settings, host, enabled, repo, legacyLauncher) {
  if (settings.hooks !== void 0 && !isRecord(settings.hooks))
    throw new Error(`Invalid ${host} hooks configuration`);
  const hooks2 = { ...settings.hooks };
  const script = join15(repo, "hooks", "engineering", "engineering-mode.mjs");
  const recorder2 = join15(repo, "hooks", "telemetry", "record.mjs");
  const policy = hookPolicy(host);
  const events2 = policy.keys();
  const node = enabled && host === "codex" ? executable("node") : void 0;
  const launcher = node && resolved(node) === resolved(process.execPath) ? node : process.execPath;
  const command = handler(host, launcher, script);
  const record2 = { ...handler(host, launcher, recorder2), timeout: 2 };
  const legacyScript = join15(repo, "scripts", "engineering_mode.py");
  const managedArgs = [script, recorder2].map((entry2) => [entry2, host]);
  const matches = (hook) => {
    if (!isRecord(hook) || hook.type !== "command" || typeof hook.command !== "string")
      return false;
    if (hook.command === legacyLauncher && Array.isArray(hook.args) && isDeepStrictEqual2(hook.args, [legacyScript, host]))
      return true;
    if (hook.command === commandLine([legacyLauncher, legacyScript, host]))
      return true;
    const line = hook.command;
    return managedArgs.some((args2) => isDeepStrictEqual2(hook.args, args2) || line.endsWith(` ${commandLine(args2)}`));
  };
  for (const event of events2) {
    const value = hooks2[event];
    if (value === void 0 && !enabled)
      continue;
    if (value !== void 0 && !Array.isArray(value))
      throw new Error(`Invalid ${host} ${event} hooks configuration`);
    const groups = filterHookGroups(value ?? [], matches);
    const eventPolicy = policy.get(event);
    if (enabled && eventPolicy.engineering !== void 0) {
      const hook = host === "codex" && eventPolicy.engineering ? { ...command, statusMessage: eventPolicy.engineering } : command;
      groups.push({ hooks: [hook] });
    }
    if (enabled && eventPolicy.telemetry)
      groups.push({ hooks: [record2] });
    if (groups.length)
      hooks2[event] = groups;
    else
      delete hooks2[event];
  }
  if (Object.keys(hooks2).length)
    settings.hooks = hooks2;
  else
    delete settings.hooks;
}
function syncCodexHooks(writer, paths, enabled, legacyLauncher) {
  const path3 = join15(paths.tools.codex, "hooks.json");
  writer.validateNativePath(path3, paths.tools.codex);
  const settings = readJson(path3);
  const before = settings.hooks;
  syncHooks(settings, "codex", enabled, paths.repo, legacyLauncher);
  if (!enabled && isDeepStrictEqual2(before ?? {}, settings.hooks ?? {}))
    return;
  if (Object.keys(settings).length)
    writer.writeJson(path3, settings, paths.tools.codex);
  else if (existsSync9(path3))
    writer.removeFile(path3, paths.tools.codex);
}
function legacyLauncherReferenced(writer, paths, launcher) {
  const configs = [join15(paths.tools.claude, "settings.json"), join15(paths.tools.codex, "hooks.json")];
  const encoded = JSON.stringify(launcher).slice(1, -1);
  return configs.some((path3, index) => {
    writer.validateNativePath(path3, index === 0 ? paths.tools.claude : paths.tools.codex);
    return existsSync9(path3) && JSON.stringify(readJson(path3)).includes(encoded);
  });
}

// .typescript-build/src/installer/host-settings.mjs
import { cpSync as cpSync2, mkdirSync as mkdirSync5, renameSync as renameSync5, statSync as statSync7, unlinkSync as unlinkSync2 } from "node:fs";
import { dirname as dirname4, join as join16 } from "node:path";

// .typescript-build/hooks/runtime/prose-instruction.mjs
function proseInstruction(rules) {
  return /^## Prose\r?\n\r?\n([^\r\n]+)/m.exec(rules)?.[1]?.trim() ?? "";
}

// .typescript-build/src/installer/host-settings.mjs
var rulesPath = (paths) => join16(paths.repo, "instructions", "global.md");
var formerRules = (paths) => join16(paths.repo, "AGENTS.md");
var portable = (path3) => path3.replaceAll("\\", "/");
function instructionFiles(paths, selected) {
  const found = /* @__PURE__ */ new Map();
  if (selected.has("codex"))
    found.set(join16(paths.tools.codex, "AGENTS.md"), readText(rulesPath(paths)));
  if (selected.has("claude"))
    found.set(join16(paths.tools.claude, "CLAUDE.md"), "@" + portable(rulesPath(paths)).replaceAll(" ", "\\ "));
  for (const tool of ["vibe", "freehand", "pi"]) {
    if (selected.has(tool))
      found.set(join16(paths.tools[tool], "AGENTS.md"), readText(rulesPath(paths)));
  }
  return found;
}
function localNotes(writer, paths) {
  const old = join16(paths.repo, "AGENTS.local.md");
  const target = join16(paths.config, "agentkit", "AGENTS.local.md");
  if (!statSync7(old, { throwIfNoEntry: false })?.isFile())
    return;
  if (present(target)) {
    console.log(`PENDING: merge ${old} into ${target}, then delete ${old}`);
    return;
  }
  console.log(`Move ${old} to ${target}`);
  if (writer.dryRun)
    return;
  mkdirSync5(dirname4(target), { recursive: true });
  try {
    renameSync5(old, target);
  } catch (error) {
    if (error.code !== "EXDEV")
      throw error;
    cpSync2(old, target, { errorOnExist: true, force: false });
    unlinkSync2(old);
  }
}
function ensureChildObject(parent, key) {
  const prior = parent[key];
  if (isRecord(prior))
    return prior;
  if (prior !== void 0)
    throw new Error(`Expected an object for ${key}`);
  const value = {};
  parent[key] = value;
  return value;
}
function childList(value, name) {
  if (value === void 0)
    return [];
  if (Array.isArray(value))
    return value;
  throw new Error(`Expected a list for ${name}`);
}
function updateCommand(hook, paths) {
  if (!isRecord(hook) || typeof hook.command !== "string")
    return false;
  const args2 = Array.isArray(hook.args) ? hook.args : [];
  if (args2[0] === join16(paths.repo, "hooks", "runtime", "release.mjs"))
    return true;
  return args2[0] === join16(paths.repo, "scripts", "install.py") && args2[1] === "--check-update";
}
function syncUpdateHook(settings, paths, enabled) {
  if (settings.hooks === void 0 && !enabled)
    return;
  const hooks2 = ensureChildObject(settings, "hooks");
  const groups = filterHookGroups(childList(hooks2.SessionStart, "SessionStart"), (hook) => updateCommand(hook, paths));
  if (enabled)
    groups.push({
      matcher: "startup",
      hooks: [{
        type: "command",
        command: process.execPath,
        args: [join16(paths.repo, "hooks", "runtime", "release.mjs"), paths.repo, join16(paths.state, "update-check.json")]
      }]
    });
  if (groups.length)
    hooks2.SessionStart = groups;
  else
    delete hooks2.SessionStart;
  if (!Object.keys(hooks2).length)
    delete settings.hooks;
}
function syncProseFile(writer, paths, file2, hostRoot) {
  writer.validateNativeParent(file2, hostRoot);
  const source = rulesPath(paths);
  const prose = proseInstruction(readText(source));
  if (!prose)
    return false;
  if (present(file2) && (isLink(file2) || !statSync7(file2).isFile() || foreignInstructions(file2, writer, hostRoot))) {
    console.log(`PENDING: Keeping unmanaged instructions at ${file2}`);
    return false;
  }
  syncInstructions(writer, file2, source, prose, "keep", source, hostRoot);
  return true;
}
function removeProseFile(writer, file2, source, hostRoot) {
  writer.validateNativePath(file2, hostRoot);
  if (!present(file2))
    return true;
  if (isLink(file2) || !statSync7(file2).isFile())
    return false;
  const current = readText(file2);
  if (source && !current.split("\n").includes(block(source, "").split("\n", 1)[0]))
    return false;
  const remaining = stripInstructions(current);
  if (remaining === void 0)
    return false;
  if (remaining)
    writer.writeText(file2, remaining, hostRoot);
  else
    writer.removeFile(file2, hostRoot);
  return !remaining;
}
function legacyPythonLauncher(paths) {
  return join16(paths.data, "bin", process.platform === "win32" ? "python.cmd" : "python");
}

// .typescript-build/src/installer/hosts/opencode/settings.mjs
import { existsSync as existsSync10, readdirSync as readdirSync6, statSync as statSync8 } from "node:fs";
import { join as join17 } from "node:path";
function opencodeKey(settings) {
  if ("plugin" in settings)
    return "plugin";
  if ("plugins" in settings)
    return "plugins";
  if ("permission" in settings)
    return "plugin";
  if ("permissions" in settings)
    return "plugins";
  const binary = executable("opencode");
  if (!binary)
    throw new Error("OpenCode version unknown; install its CLI before configuring plugins");
  const major = /\bv?(\d+)\.\d+\.\d+/.exec(run(binary, ["--version"]))?.[1];
  if (!major)
    throw new Error("Cannot determine OpenCode configuration version");
  return Number(major) >= 2 ? "plugins" : "plugin";
}
function syncOpenCode(writer, paths, upstreams, remove = false) {
  const root = paths.tools.opencode;
  const path3 = join17(root, "opencode.json");
  const proseFile = join17(root, "agentkit-prose.md");
  writer.validateNativePath(path3, root);
  writer.validateNativePath(proseFile, root);
  const companion = join17(root, "opencode.jsonc");
  writer.validateNativePath(companion, root);
  if (remove && !existsSync10(path3)) {
    removeProseFile(writer, proseFile, void 0, root);
    return;
  }
  if (!remove && existsSync10(companion) && Object.keys(readJson(companion)).some((key2) => key2 !== "$schema")) {
    throw new Error("OpenCode JSONC needs a reviewed structural edit; refusing to guess precedence");
  }
  const settings = readJson(path3);
  const instructions = childList(settings.instructions, "OpenCode instructions");
  if (remove) {
    if (removeProseFile(writer, proseFile, void 0, root) && instructions.includes(proseFile)) {
      const remaining = instructions.filter((entry2) => entry2 !== proseFile);
      if (remaining.length)
        settings.instructions = remaining;
      else
        delete settings.instructions;
    }
    if (!("plugins" in settings) && !("plugin" in settings)) {
      writer.writeJson(path3, settings, root);
      return;
    }
  }
  const key = opencodeKey(settings);
  const core = join17(paths.repo, "hooks", "opencode");
  const pluginRoot = join17(paths.data, "plugins");
  const entries = childList(settings[key], `OpenCode ${key}`).filter((entry2) => typeof entry2 !== "string" || entry2 !== core && !within(entry2, pluginRoot));
  if (!remove) {
    for (const [name, target] of Object.entries(upstreams)) {
      let source = target;
      if (key === "plugin" && statSync8(source, { throwIfNoEntry: false })?.isDirectory()) {
        const script = readdirSync6(source).filter((file2) => file2.endsWith(".mjs")).sort()[0];
        if (script)
          source = join17(source, script);
      }
      if (!entries.some((entry2) => {
        const reference = typeof entry2 === "string" ? entry2 : isRecord(entry2) ? entry2.package : void 0;
        return typeof reference === "string" && reference.includes(name);
      }))
        entries.push(source);
    }
    if (key === "plugins")
      entries.push(core);
    if (syncProseFile(writer, paths, proseFile, root) && !instructions.includes(proseFile)) {
      settings.instructions = [...instructions, proseFile];
    }
  }
  settings[key] = entries;
  writer.writeJson(path3, settings, root);
}

// .typescript-build/src/installer/hosts/claude/settings.mjs
import { existsSync as existsSync11 } from "node:fs";
import { join as join18 } from "node:path";
function syncClaudeSettings(files2, paths, skills2, enabled, linked, refreshNative) {
  const config = join18(paths.tools.claude, "settings.json");
  files2.validateNativePath(config, paths.tools.claude);
  const settings = readJson(config);
  const overrides = settings.skillOverrides;
  if (enabled && !refreshNative && isRecord(overrides)) {
    for (const skill of Object.keys(skills2))
      delete overrides[skill];
  }
  syncUpdateHook(settings, paths, enabled && existsSync11(join18(paths.repo, ".git")));
  syncHooks(settings, "claude", enabled && linked, paths.repo, legacyPythonLauncher(paths));
  files2.writeJson(config, settings, paths.tools.claude);
}

// .typescript-build/src/installer/hosts/freehand/hooks.mjs
import { join as join19, sep as sep4 } from "node:path";
var events = ["on_session_start", "post_bash", "post_turn"];
var recorder = join19("hooks", "telemetry", "record.mjs");
var args = ["freehand", "--agentkit-managed"];
function syncFreehandHooks(writer, paths, enabled) {
  const root = paths.tools.freehand;
  const path3 = join19(root, "config.json");
  writer.validateNativePath(path3, root);
  if (!enabled && !present(path3))
    return;
  const settings = readJson(path3);
  if (settings.hooks !== void 0 && !isRecord(settings.hooks))
    throw new Error("Invalid Freehand hooks configuration");
  const hooks2 = { ...settings.hooks };
  const command = commandLine([process.execPath, join19(paths.repo, recorder), ...args]);
  const suffix = ` ${commandLine(args)}`;
  const owns = (hook) => {
    if (!isRecord(hook) || typeof hook.command !== "string" || !hook.command.endsWith(suffix))
      return false;
    return hook.command.slice(0, -suffix.length).replace(/["']$/, "").endsWith(`${sep4}${recorder}`);
  };
  let changed = false;
  for (const event of events) {
    const saved = hooks2[event];
    const entries = saved === void 0 ? [] : Array.isArray(saved) ? saved : [saved];
    if (saved !== void 0 && !Array.isArray(saved) && typeof saved !== "string" && !isRecord(saved)) {
      throw new Error(`Invalid Freehand ${event} hooks configuration`);
    }
    const retained = entries.filter((hook) => !owns(hook));
    if (!enabled && retained.length === entries.length)
      continue;
    changed = true;
    if (enabled)
      retained.push({ command, timeout_s: 5 });
    if (retained.length)
      hooks2[event] = retained;
    else
      delete hooks2[event];
  }
  if (!changed)
    return;
  const { hooks: _previous, ...rest } = settings;
  const next = { ...rest, ...Object.keys(hooks2).length ? { hooks: hooks2 } : {} };
  if (Object.keys(next).length)
    writer.writeJson(path3, next, root);
  else
    writer.removeFile(path3, root);
}

// .typescript-build/src/installer/hosts/vibe/hooks.mjs
import { join as join20 } from "node:path";
var begin2 = "# agentkit:begin Agentkit Analytics (managed by Agentkit). Install replaces everything up to the end marker.";
var end2 = "# agentkit:end";
var prefix = "agentkit-analytics-";
var hooks = [
  ["session-start", "session_start"],
  ["prompt", "pre_agent"],
  ["tool", "post_tool"],
  ["stop", "post_agent"],
  ["session-end", "session_end"]
];
function block2(command) {
  const entries = hooks.map(([name, type]) => [
    "[[hooks]]",
    `name = "${prefix}${name}"`,
    `type = "${type}"`,
    `command = ${JSON.stringify(command)}`,
    "timeout = 5.0",
    'description = "Agentkit Analytics (managed by Agentkit)"'
  ].join("\n"));
  return `${begin2}
${entries.join("\n\n")}
${end2}
`;
}
function split2(text) {
  const start = text.indexOf(begin2);
  const finish = start < 0 ? -1 : text.indexOf(end2, start);
  return finish < 0 ? void 0 : [text.slice(0, start), text.slice(finish + end2.length).replace(/^\n/, "")];
}
function names(text) {
  const saved = parse3(text).hooks;
  return Array.isArray(saved) ? saved.flatMap((hook) => isRecord(hook) && typeof hook.name === "string" ? [hook.name] : []) : [];
}
function syncVibeHooks(writer, paths, enabled) {
  const root = paths.tools.vibe;
  const path3 = join20(root, "hooks.toml");
  writer.validateNativePath(path3, root);
  if (!enabled && !present(path3))
    return;
  const existing = present(path3) ? readText(path3) : "";
  const parts = split2(existing);
  const others = parts ? [parts[0].replace(/\n+$/, ""), parts[1].replace(/^\n+/, "")].filter(Boolean).join("\n\n") + (parts[0].trim() || parts[1].trim() ? "\n" : "") : existing;
  try {
    if (enabled && existing)
      parse3(existing);
    if (!enabled && !parts)
      return;
    if (names(others).some((name) => name.startsWith(prefix))) {
      if (enabled)
        console.log(`PENDING: Vibe Analytics could not register because ${path3} already has hooks named ${prefix}*`);
      return;
    }
  } catch (error) {
    if (!enabled)
      return;
    throw new Error(`Invalid Vibe hooks file ${path3}: ${error instanceof Error ? error.message : error}`);
  }
  if (!enabled) {
    if (others.trim())
      writer.writeText(path3, others, root);
    else
      writer.removeFile(path3, root);
    return;
  }
  const command = commandLine([process.execPath, join20(paths.repo, "hooks", "telemetry", "record.mjs"), "vibe"]);
  const before = parts ? parts[0] : existing;
  const separator = before && !before.endsWith("\n\n") ? before.endsWith("\n") ? "\n" : "\n\n" : "";
  const next = `${before}${separator}${block2(command)}${parts && parts[1] ? `
${parts[1]}` : ""}`;
  if (next !== existing)
    writer.writeText(path3, next, root);
}

// .typescript-build/src/installer/hosts/kilo/hooks.mjs
import { lstatSync as lstatSync7 } from "node:fs";
import { join as join21 } from "node:path";
import { pathToFileURL as pathToFileURL2 } from "node:url";
var managedEntry = /^\/\/ Generated by the Agentkit installer\.\nexport \{ default \} from "file:[^"\n]*\/hooks\/kilo\/server\.mjs";\n$/;
function syncKiloEngineeringHooks(writer, paths, enabled) {
  const entry2 = join21(paths.config, "kilo", "plugin", "agentkit-engineering-mode.ts");
  writer.validateNativePath(entry2, paths.config);
  const server = pathToFileURL2(join21(paths.repo, "hooks", "kilo", "server.mjs")).href;
  const content = `// Generated by the Agentkit installer.
export { default } from ${JSON.stringify(server)};
`;
  const existing = lstatSync7(entry2, { throwIfNoEntry: false });
  if (existing && (!existing.isFile() || !managedEntry.test(readText(entry2)))) {
    if (enabled)
      console.log(`PENDING: Kilo engineering mode could not register because ${entry2} already exists`);
    return;
  }
  if (enabled)
    writer.writeText(entry2, content, paths.config);
  else if (existing)
    writer.removeFile(entry2, paths.config);
}

// .typescript-build/hooks/telemetry/inventory.mjs
import { closeSync as closeSync2, constants as constants3, existsSync as existsSync13, fstatSync, lstatSync as lstatSync10, openSync as openSync2, readSync, readlinkSync as readlinkSync2, readdirSync as readdirSync7, realpathSync as realpathSync6, statSync as statSync9 } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename as basename4, dirname as dirname6, isAbsolute as isAbsolute5, join as join25, resolve as resolve9 } from "node:path";

// .typescript-build/src/installer/control-service.mjs
import { createHash as createHash5 } from "node:crypto";
import { chmodSync as chmodSync3, existsSync as existsSync12, lstatSync as lstatSync8, mkdirSync as mkdirSync6, readFileSync as readFileSync5, realpathSync as realpathSync5, rmSync as rmSync6, rmdirSync, writeFileSync as writeFileSync4 } from "node:fs";
import { basename as basename3, dirname as dirname5, isAbsolute as isAbsolute4, join as join23, resolve as resolve8 } from "node:path";

// .typescript-build/src/installer/node-runtime.mjs
function stableNode(execPath = process.execPath, onPath = executable("node")) {
  const current = resolved(execPath);
  const cellar = /^(.*)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/.exec(current);
  const candidates = [onPath, cellar ? `${cellar[1]}/opt/${cellar[2]}/bin/node` : void 0];
  return candidates.find((candidate) => Boolean(candidate) && resolved(candidate) === current) ?? execPath;
}

// .typescript-build/src/installer/control-task-xml.mjs
function controlTaskXml(definition, marker5, maintenance) {
  const xml = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const username = process.env.USERNAME ?? process.env.USER;
  if (!username)
    throw new Error("Could not identify the interactive Windows user for Agentkit Control.");
  const user = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${username}` : username;
  const triggers = maintenance === void 0 ? "<LogonTrigger><Enabled>true</Enabled></LogonTrigger>" : "";
  const recovery = maintenance === void 0 ? "<RestartOnFailure><Interval>PT1M</Interval><Count>10</Count></RestartOnFailure>" : "";
  const argumentsText = maintenance ?? `"${definition.launcher}" --service`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<RegistrationInfo><Description>${xml(marker5)}</Description></RegistrationInfo>
<Triggers>${triggers}</Triggers>
<Principals><Principal id="Author"><UserId>${xml(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><ExecutionTimeLimit>PT0S</ExecutionTimeLimit>${recovery}<Enabled>true</Enabled><StartWhenAvailable>true</StartWhenAvailable></Settings>
<Actions Context="Author"><Exec><Command>${xml(definition.program)}</Command><Arguments>${xml(argumentsText).replaceAll('"', "&quot;")}</Arguments></Exec></Actions>
</Task>
`;
}

// .typescript-build/hooks/telemetry/service-transport.mjs
import { constants as constants2 } from "node:fs";
import { chmod, lstat, mkdir, open, rename, rm, stat as stat2 } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { homedir as homedir2 } from "node:os";
import { createHash as createHash4 } from "node:crypto";
import { join as join22, resolve as resolve7 } from "node:path";
var recordName = "dashboard-service.json";
var rememberedBrowserFile = "browser-trust.json";
var keyName = "dashboard-service.key";
function dashboardInstallationStateDirectory(env = process.env) {
  return join22(resolve7(env.XDG_STATE_HOME ?? join22(homedir2(), ".local", "state")), "agentkit");
}
function dashboardServiceDirectory(env = process.env) {
  const installationStateDirectory = dashboardInstallationStateDirectory(env);
  if (process.platform === "win32") {
    const identity = createHash4("sha256").update(resolve7(installationStateDirectory)).digest("hex").slice(0, 16);
    return join22(env.LOCALAPPDATA ?? join22(homedir2(), "AppData", "Local"), "Agentkit", "dashboard-service", identity);
  }
  return join22(installationStateDirectory, "dashboard-service");
}
function endpointFor(directory) {
  const stableDirectory = resolve7(directory);
  const identity = createHash4("sha256").update(`${process.platform}:${stableDirectory}`).digest("hex").slice(0, 32);
  if (process.platform === "win32")
    return `\\\\.\\pipe\\agentkit-dashboard-${identity}`;
  const privatePath = join22(stableDirectory, "dashboard-service.sock");
  return Buffer.byteLength(privatePath) < 100 ? privatePath : join22("/tmp", `agentkit-dashboard-${identity}.sock`);
}
async function readRegularFile(path3, maximumBytes = 2048) {
  const before = await lstat(path3);
  if (!before.isFile() || before.isSymbolicLink())
    throw new Error("Dashboard service state is invalid.");
  const flags = constants2.O_RDONLY | (process.platform === "win32" ? 0 : constants2.O_NOFOLLOW);
  const file2 = await open(path3, flags);
  try {
    const opened = await file2.stat();
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || opened.size > maximumBytes)
      throw new Error("Dashboard service state is invalid.");
    return await file2.readFile();
  } finally {
    await file2.close();
  }
}
async function probeEndpoint(endpoint) {
  return await new Promise((resolveProbe) => {
    const socket = createConnection(endpoint);
    const timer = setTimeout(() => {
      socket.destroy();
      resolveProbe("unknown");
    }, 250);
    socket.once("connect", () => {
      clearTimeout(timer);
      socket.destroy();
      resolveProbe("live");
    });
    socket.once("error", (error) => {
      clearTimeout(timer);
      resolveProbe(["ECONNREFUSED", "ENOENT"].includes(error.code ?? "") ? "stale" : "unknown");
    });
  });
}
async function assertDashboardServiceStopped(stateDirectory = dashboardServiceDirectory()) {
  const directory = resolve7(stateDirectory);
  const directoryInfo = await lstat(directory).catch((error) => {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  });
  if (!directoryInfo)
    return;
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink() || process.platform !== "win32" && directoryInfo.uid !== process.getuid?.())
    throw new Error("Dashboard service state is not owned by this user.");
  const endpoint = endpointFor(directory);
  const probe = await probeEndpoint(endpoint);
  if (probe === "live")
    throw new Error("Dashboard service is still running.");
  if (probe !== "stale")
    throw new Error("Dashboard service endpoint could not be verified as stopped.");
  const metadataPath = join22(directory, recordName);
  const metadata = await readRegularFile(metadataPath).then((value) => JSON.parse(value.toString("utf8"))).catch((error) => {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  });
  if (!metadata)
    return;
  if (!Number.isSafeInteger(metadata.pid) || metadata.pid < 1 || !Number.isSafeInteger(metadata.port) || metadata.port < 1 || metadata.port > 65535 || !/^[a-f0-9]{32}$/.test(metadata.instance) || metadata.endpoint !== endpoint) {
    throw new Error("Dashboard service ownership record is invalid.");
  }
  try {
    process.kill(metadata.pid, 0);
    throw new Error("Dashboard service is still running.");
  } catch (error) {
    if (error.code !== "ESRCH")
      throw error;
  }
}
async function removeDashboardServiceState(stateDirectory = dashboardServiceDirectory()) {
  const directory = resolve7(stateDirectory);
  const directoryInfo = await lstat(directory).catch((error) => {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  });
  if (!directoryInfo)
    return;
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink() || process.platform !== "win32" && directoryInfo.uid !== process.getuid?.()) {
    throw new Error("Dashboard service state is not owned by this user.");
  }
  await assertDashboardServiceStopped(directory);
  const endpoint = endpointFor(directory);
  const metadataPath = join22(directory, recordName);
  const metadata = await readRegularFile(metadataPath).then((value) => JSON.parse(value.toString("utf8"))).catch((error) => {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  });
  const keyPath = join22(directory, keyName);
  const key = await readRegularFile(keyPath, 32).catch((error) => {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  });
  if (key && key.length !== 32)
    throw new Error("Dashboard service authentication is invalid.");
  const rememberedPath = join22(directory, rememberedBrowserFile);
  const remembered = await readRegularFile(rememberedPath, 128).catch((error) => {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  });
  await assertDashboardServiceStopped(directory);
  if (process.platform !== "win32") {
    const socketInfo = await lstat(endpoint).catch((error) => {
      if (error.code === "ENOENT")
        return void 0;
      throw error;
    });
    if (socketInfo) {
      if (!socketInfo.isSocket() || socketInfo.uid !== process.getuid?.())
        throw new Error("Dashboard service endpoint is not owned by this user.");
      await rm(endpoint, { force: true });
    }
  }
  if (metadata)
    await rm(metadataPath, { force: true });
  if (key)
    await rm(keyPath, { force: true });
  if (remembered)
    await rm(rememberedPath, { force: true });
}

// .typescript-build/src/installer/control-service.mjs
function serviceRuntime(paths) {
  const normalizedEnvironment = {
    ...process.env,
    XDG_STATE_HOME: dirname5(paths.state),
    LOCALAPPDATA: process.env.LOCALAPPDATA ?? join23(paths.home, "AppData", "Local")
  };
  const directory = process.platform === "win32" ? dashboardServiceDirectory(normalizedEnvironment) : join23(paths.state, "dashboard-service");
  return {
    assertStopped: () => assertDashboardServiceStopped(directory),
    removeState: () => removeDashboardServiceState(directory)
  };
}
var marker3 = "Agentkit Control managed service";
var quotePlist = (value) => `<string>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</string>`;
var quoteSystemd = (value) => JSON.stringify(value.replaceAll("%", "%%").replaceAll("$", "$$"));
function canonicalPath(path3) {
  try {
    return realpathSync5(path3);
  } catch {
    const parent = dirname5(path3);
    if (parent === path3)
      return resolve8(path3);
    return join23(canonicalPath(parent), basename3(path3));
  }
}
function controlServiceDefinition(paths, platform = process.platform) {
  const directory = join23(paths.state, "control-service");
  const id = createHash5("sha256").update(resolve8(paths.state)).digest("hex").slice(0, 12);
  const label = `io.github.vladbutacu.agentkit.control.${id}`;
  const task = `Agentkit Control ${id}`;
  const unit = `agentkit-control-${id}`;
  let registration;
  let shortcut;
  if (platform === "darwin") {
    registration = join23(paths.home, "Library", "LaunchAgents", `${label}.plist`);
    shortcut = join23(paths.home, "Applications", "Agentkit Control.app");
  } else if (platform === "win32") {
    registration = join23(directory, "task.xml");
    shortcut = join23(paths.home, "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", `Agentkit Control ${id}.cmd`);
  } else {
    registration = join23(paths.config, "systemd", "user", `${unit}.service`);
    shortcut = join23(dirname5(paths.data), "applications", `agentkit-control-${id}.desktop`);
  }
  return {
    platform,
    id,
    label,
    task,
    unit,
    directory,
    launcher: join23(directory, "launcher.mjs"),
    record: join23(directory, "service-registration.json"),
    program: stableNode(),
    args: [join23(directory, "launcher.mjs"), "--service"],
    registration,
    shortcut
  };
}
function writePrivate(path3, value, mode) {
  mkdirSync6(dirname5(path3), { recursive: true, mode: 448 });
  writeFileSync4(path3, value, { mode });
  chmodSync3(path3, mode);
}
function readRecord(definition) {
  const file2 = lstatSync8(definition.record, { throwIfNoEntry: false });
  if (!file2)
    return void 0;
  try {
    if (!file2.isFile() || file2.size > 64 * 1024)
      throw new Error("Invalid ownership file");
    const record2 = JSON.parse(readFileSync5(definition.record, "utf8"));
    if (typeof record2 !== "object" || record2 === null || Array.isArray(record2))
      throw new Error("Invalid ownership record");
    return record2;
  } catch {
    throw new Error("Agentkit Control service ownership record is invalid. Refusing to modify registrations.");
  }
}
function launcherSource(definition) {
  return [
    'import { readFileSync } from "node:fs";',
    'import { spawn } from "node:child_process";',
    'import { join, resolve } from "node:path";',
    `const record = JSON.parse(readFileSync(${JSON.stringify(definition.record)}, "utf8"));`,
    'if (record.owner !== "Agentkit Control managed service" || !record.repo || resolve(record.repo) !== record.repo) process.exit(1);',
    'const entry = join(record.repo, "hooks", "telemetry", "dashboard.mjs");',
    'const mode = process.argv[2] === "--open" ? "--open-control" : "--service";',
    'const child = spawn(record.runtime, [entry, mode], { stdio: "inherit", windowsHide: true, env: { ...process.env, ...record.environment } });',
    'for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));',
    'child.on("error", (error) => { process.stderr.write(`${error.message}\\n`); process.exitCode = 1; });',
    'child.on("exit", (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });',
    ""
  ].join("\n");
}
function ownsControlServiceLauncher(paths) {
  const definition = controlServiceDefinition(paths);
  try {
    const record2 = readRecord(definition);
    if (record2?.owner !== marker3 || record2.id !== definition.id || record2.platform !== definition.platform || record2.repo !== resolved(paths.repo) || typeof record2.runtime !== "string" || !isAbsolute4(record2.runtime) || typeof record2.registration !== "string" || !isAbsolute4(record2.registration) || basename3(record2.registration) !== basename3(definition.registration))
      return false;
    for (const path3 of [definition.record, definition.launcher, record2.registration]) {
      const file2 = lstatSync8(path3);
      if (!file2.isFile() || file2.size > 64 * 1024 || process.platform !== "win32" && (file2.uid !== process.getuid?.() || (file2.mode & 18) !== 0))
        return false;
    }
    if (readFileSync5(definition.launcher, "utf8") !== launcherSource(definition))
      return false;
    const recorded = { ...definition, program: record2.runtime };
    const expected = recorded.platform === "darwin" ? plist(recorded) : recorded.platform === "win32" ? taskXml(recorded) : unitFile(recorded);
    return readFileSync5(record2.registration, "utf8") === expected;
  } catch {
    return false;
  }
}
function taskXml(definition) {
  return controlTaskXml(definition, `${marker3}:${definition.id}`);
}
function plist(definition, runtime = definition.program) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key>${quotePlist(definition.label)}<key>ProgramArguments</key><array>${[runtime, ...definition.args].map(quotePlist).join("")}</array><key>EnvironmentVariables</key><dict><key>AGENTKIT_CONTROL_OWNER</key>${quotePlist(definition.id)}</dict><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key>${quotePlist(join23(dirname5(definition.directory), "control-service.log"))}<key>StandardErrorPath</key>${quotePlist(join23(dirname5(definition.directory), "control-service.log"))}</dict></plist>
`;
}
function unitFile(definition) {
  return `# ${marker3}:${definition.id}
[Unit]
Description=Agentkit Control
After=default.target

[Service]
Type=simple
ExecStart=${[definition.program, ...definition.args].map(quoteSystemd).join(" ")}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
`;
}
function shortcutFiles(definition) {
  const line = `# ${marker3}:${definition.id}`;
  if (definition.platform === "darwin") {
    const app = definition.shortcut;
    const command = [definition.program, definition.launcher, "--open"].map((value) => `'${value.replaceAll("'", "'\\''")}'`).join(" ");
    return [
      { path: join23(app, "Contents", "Info.plist"), content: `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleName</key><string>Agentkit Control</string><key>CFBundleIdentifier</key><string>${definition.label}.shortcut</string><key>CFBundleExecutable</key><string>Agentkit Control</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>
`, mode: 384 },
      { path: join23(app, "Contents", "MacOS", "Agentkit Control"), content: `#!/bin/sh
${line}
exec ${command}
`, mode: 448 }
    ];
  }
  if (definition.platform === "win32") {
    const args3 = [definition.program, definition.launcher, "--open"].map((value) => `"${value}"`).join(" ");
    return [{ path: definition.shortcut, content: `@echo off\r
rem ${marker3}:${definition.id}\r
start "" ${args3}\r
`, mode: 384 }];
  }
  const args2 = [definition.program, definition.launcher, "--open"].map((value) => value.replaceAll("\\", "\\\\").replaceAll(" ", "\\s")).join(" ");
  return [{ path: definition.shortcut, content: `[Desktop Entry]
Type=Application
Name=Agentkit Control
Comment=${line}
Exec=${args2}
Terminal=false
Categories=Utility;
`, mode: 384 }];
}
function prepare(paths, definition, preserveEnvironment) {
  mkdirSync6(definition.directory, { recursive: true, mode: 448 });
  chmodSync3(definition.directory, 448);
  const environment = {
    XDG_STATE_HOME: dirname5(paths.state),
    XDG_CONFIG_HOME: paths.config,
    XDG_DATA_HOME: dirname5(paths.data),
    CODEX_HOME: paths.tools.codex,
    CLAUDE_CONFIG_DIR: paths.tools.claude,
    ...profileEnvironment(paths),
    LOCALAPPDATA: process.env.LOCALAPPDATA ?? join23(paths.home, "AppData", "Local")
  };
  const old = readRecord(definition);
  if (old && (old.owner !== marker3 || old.id !== definition.id || old.platform !== definition.platform)) {
    throw new Error("Agentkit Control service state belongs to another installation.");
  }
  if (preserveEnvironment && isRecord(old?.environment)) {
    for (const [name, value] of Object.entries(old.environment)) {
      if (Object.hasOwn(environment, name) && typeof value === "string" && isAbsolute4(value))
        environment[name] = value;
    }
  }
  if (definition.platform === "darwin") {
    environment.PATH = "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin";
  }
  const record2 = {
    owner: marker3,
    id: definition.id,
    repo: resolved(paths.repo),
    runtime: definition.program,
    environment,
    registration: definition.registration,
    shortcut: definition.shortcut,
    platform: definition.platform
  };
  const source = launcherSource(definition);
  if (existsSync12(definition.launcher) && readFileSync5(definition.launcher, "utf8") !== source) {
    throw new Error("Refusing to replace an unowned Agentkit Control launcher.");
  }
  writePrivate(definition.record, `${JSON.stringify(record2, null, 2)}
`, 384);
  writePrivate(definition.launcher, source, 384);
  if (definition.platform === "win32")
    writePrivate(definition.registration, taskXml(definition), 384);
}
function preflightInstall(paths, definition, command) {
  const record2 = readRecord(definition);
  if (record2 && (record2.owner !== marker3 || record2.id !== definition.id || record2.platform !== definition.platform || record2.registration !== definition.registration || record2.shortcut !== definition.shortcut)) {
    throw new Error("Agentkit Control service state belongs to another installation.");
  }
  const previousRuntime = typeof record2?.runtime === "string" && isAbsolute4(record2.runtime) ? record2.runtime : void 0;
  if (record2 && !previousRuntime)
    throw new Error("Agentkit Control runtime ownership record is invalid.");
  const source = launcherSource(definition);
  if (existsSync12(definition.launcher) && readFileSync5(definition.launcher, "utf8") !== source) {
    throw new Error("Refusing to replace an unowned Agentkit Control launcher.");
  }
  if (definition.platform !== "win32" && existsSync12(definition.registration)) {
    const current = readFileSync5(definition.registration, "utf8");
    const owned2 = definition.platform === "darwin" ? current === plist(definition, previousRuntime ?? definition.program) : current.includes(`${marker3}:${definition.id}`);
    if (!owned2)
      throw new Error("The existing Agentkit Control service definition is not owned by this installation.");
  }
  if (definition.platform === "darwin") {
    try {
      verifyLoadedLaunchAgent(definition, command, previousRuntime ?? definition.program);
    } catch (error) {
      if (!serviceAbsentError(error))
        throw error;
    }
  }
  if (definition.platform === "win32") {
    if (existsSync12(definition.registration) && !readFileSync5(definition.registration, "utf8").includes(`${marker3}:${definition.id}`)) {
      throw new Error("The local Task Scheduler definition is not owned by this installation.");
    }
    const tasks = command("schtasks", ["/Query", "/FO", "CSV", "/NH"]);
    const exists = tasks.split(/\r?\n/).some((line) => {
      const name = /^"?([^",]+)"?,/.exec(line)?.[1]?.replace(/^\\+/, "").toLowerCase();
      return name === definition.task.toLowerCase();
    });
    if (exists) {
      const current = command("schtasks", ["/Query", "/TN", definition.task, "/XML"]);
      if (!current.includes(`${marker3}:${definition.id}`))
        throw new Error("A Windows task with this name is not owned by this Agentkit installation.");
    }
  }
  const shortcuts = shortcutFiles(definition);
  if (definition.platform === "darwin" && existsSync12(definition.shortcut) && !existsSync12(join23(definition.shortcut, "Contents", "Info.plist"))) {
    throw new Error(`Refusing to modify an unowned Agentkit Control shortcut: ${definition.shortcut}`);
  }
  for (const file2 of shortcuts) {
    if (existsSync12(file2.path)) {
      const current = readFileSync5(file2.path, "utf8");
      if (!current.includes(`${marker3}:${definition.id}`) && !current.includes(definition.label)) {
        throw new Error(`Refusing to replace an unowned Agentkit Control shortcut: ${file2.path}`);
      }
    }
  }
  return previousRuntime;
}
function assertOwned(definition, command, strictFiles) {
  const record2 = readRecord(definition);
  if (!record2)
    return false;
  if (record2.owner !== marker3 || record2.id !== definition.id || record2.platform !== definition.platform || record2.registration !== definition.registration || record2.shortcut !== definition.shortcut) {
    throw new Error("Agentkit Control service ownership check failed. Refusing to modify registrations.");
  }
  if (definition.platform !== "win32" && existsSync12(definition.registration)) {
    const content = readFileSync5(definition.registration, "utf8");
    const owned2 = definition.platform === "darwin" ? content === plist(definition, String(record2.runtime)) : content.includes(`${marker3}:${definition.id}`);
    if (!owned2) {
      throw new Error("The existing Agentkit Control service definition is not owned by this installation.");
    }
  }
  if (definition.platform === "win32") {
    const output = command("schtasks", ["/Query", "/TN", definition.task, "/XML"]);
    if (!output.includes(`${marker3}:${definition.id}`))
      throw new Error("The Windows task is not owned by this installation.");
  }
  if (strictFiles && definition.platform === "darwin") {
    try {
      verifyLoadedLaunchAgent(definition, command, String(record2.runtime));
    } catch (error) {
      if (!serviceAbsentError(error))
        throw error;
    }
  }
  if (strictFiles) {
    if (existsSync12(definition.launcher) && !readFileSync5(definition.launcher, "utf8").includes(marker3)) {
      throw new Error("The Agentkit Control launcher is not owned by this installation.");
    }
    if (definition.platform === "win32" && existsSync12(definition.registration) && !readFileSync5(definition.registration, "utf8").includes(`${marker3}:${definition.id}`)) {
      throw new Error("The local Task Scheduler definition is not owned by this installation.");
    }
    for (const file2 of shortcutFiles(definition)) {
      if (existsSync12(file2.path)) {
        const content = readFileSync5(file2.path, "utf8");
        if (!content.includes(`${marker3}:${definition.id}`) && !content.includes(definition.label)) {
          throw new Error(`The Agentkit Control shortcut is not owned by this installation: ${file2.path}`);
        }
      }
    }
  }
  return true;
}
async function waitForLaunchAgentStop(definition, command, runtime, assertStopped) {
  const deadline = Date.now() + 1e4;
  let lastError;
  while (Date.now() < deadline) {
    try {
      verifyLoadedLaunchAgent(definition, command, runtime);
    } catch (error) {
      if (!serviceAbsentError(error))
        throw error;
      try {
        await assertStopped();
        return;
      } catch (stoppedError) {
        const message = stoppedError instanceof Error ? stoppedError.message : String(stoppedError);
        if (!/still running|could not be verified as stopped/i.test(message))
          throw stoppedError;
        lastError = stoppedError;
      }
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error(`LaunchAgent did not stop within 10 seconds: ${definition.label}`, { cause: lastError });
}
async function waitForDashboardStop(assertStopped) {
  const deadline = Date.now() + 1e4;
  let lastError;
  while (Date.now() < deadline) {
    try {
      await assertStopped();
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/still running|could not be verified as stopped/i.test(message))
        throw error;
      lastError = error;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error("Dashboard service did not stop within 10 seconds.", { cause: lastError });
}
async function register(definition, command, previousRuntime, assertStopped) {
  if (definition.platform === "darwin") {
    const installedRuntime = previousRuntime ?? definition.program;
    let loaded = true;
    try {
      verifyLoadedLaunchAgent(definition, command, installedRuntime);
    } catch (error) {
      if (!serviceAbsentError(error))
        throw error;
      loaded = false;
    }
    if (loaded) {
      command("launchctl", ["bootout", `gui/${process.getuid?.() ?? 0}/${definition.label}`]);
      await waitForLaunchAgentStop(definition, command, installedRuntime, assertStopped);
    }
    writePrivate(definition.registration, plist(definition), 384);
    command("launchctl", ["bootstrap", `gui/${process.getuid?.() ?? 0}`, definition.registration]);
  } else if (definition.platform === "win32") {
    command("schtasks", ["/Create", "/F", "/TN", definition.task, "/XML", definition.registration]);
  } else {
    writePrivate(definition.registration, unitFile(definition), 384);
    command("systemctl", ["--user", "daemon-reload"]);
    command("systemctl", ["--user", "enable", "--now", `${definition.unit}.service`]);
  }
}
function serviceAbsentError(error) {
  const message = error instanceof Error ? `${error.message} ${String(error.cause ?? "")}` : String(error);
  return /could not find|not found|no such|not loaded|does not exist|not (?:currently )?running/i.test(message);
}
function verifyLoadedLaunchAgent(definition, command, runtime) {
  const domain = `gui/${process.getuid?.() ?? 0}/${definition.label}`;
  const output = command("launchctl", ["print", domain]);
  const source = /^\s*path\s*=\s*(.+?)\s*$/m.exec(output)?.[1]?.replace(/^"|"$/g, "");
  const program = /^\s*program\s*=\s*(.+?)\s*$/m.exec(output)?.[1]?.replace(/^"|"$/g, "");
  const block3 = /^\s*arguments\s*=\s*\{\s*\r?\n([\s\S]*?)^\s*\}/m.exec(output)?.[1];
  const args2 = block3?.split(/\r?\n/).map((line) => line.trim().replace(/^"|"$/g, "")).filter(Boolean);
  const expectedArgs = [runtime, ...definition.args];
  const samePath = (left, right) => Boolean(left) && (process.platform === "win32" ? canonicalPath(left).toLowerCase() === canonicalPath(right).toLowerCase() : canonicalPath(left) === canonicalPath(right));
  const argsMatch = args2?.length === expectedArgs.length && args2.every((value, index) => index < 2 ? samePath(value, expectedArgs[index]) : value === expectedArgs[index]);
  if (!samePath(source, definition.registration) || !samePath(program, runtime) || !argsMatch) {
    throw new Error(`The loaded LaunchAgent is not owned by this installation: ${definition.label}`);
  }
}
function installShortcut(definition) {
  for (const file2 of shortcutFiles(definition)) {
    if (existsSync12(file2.path)) {
      const current = readFileSync5(file2.path, "utf8");
      if (!current.includes(`${marker3}:${definition.id}`) && !current.includes(definition.label)) {
        throw new Error(`Refusing to replace an unowned Agentkit Control shortcut: ${file2.path}`);
      }
    }
    writePrivate(file2.path, file2.content, file2.mode);
  }
}
function platformCommand(definition, action, command) {
  const domain = `gui/${process.getuid?.() ?? 0}/${definition.label}`;
  if (definition.platform === "darwin") {
    if (action === "stop" || action === "remove") {
      try {
        return command("launchctl", ["bootout", domain]);
      } catch (error) {
        if (serviceAbsentError(error))
          return "";
        throw error;
      }
    }
    return command("launchctl", ["print", domain]);
  }
  if (definition.platform === "win32") {
    if (action === "stop" || action === "remove") {
      try {
        command("schtasks", ["/End", "/TN", definition.task]);
      } catch (error) {
        if (!serviceAbsentError(error))
          throw error;
      }
      return "";
    }
    return command("schtasks", ["/Query", "/TN", definition.task, "/FO", "LIST", "/V"]);
  }
  const unit = `${definition.unit}.service`;
  if (action === "stop")
    return command("systemctl", ["--user", "stop", unit]);
  if (action === "remove") {
    command("systemctl", ["--user", "disable", "--now", unit]);
    return "";
  }
  return command("systemctl", ["--user", "show", unit, "--property=ActiveState", "--value"]);
}
function removeFiles(definition, command) {
  rmSync6(definition.registration, { force: true });
  if (definition.platform === "linux")
    command("systemctl", ["--user", "daemon-reload"]);
  for (const file2 of shortcutFiles(definition)) {
    if (existsSync12(file2.path)) {
      const content = readFileSync5(file2.path, "utf8");
      if (!content.includes(`${marker3}:${definition.id}`) && !content.includes(definition.label)) {
        throw new Error(`Refusing to remove an unowned Agentkit Control shortcut: ${file2.path}`);
      }
      rmSync6(file2.path, { force: true });
    }
  }
  rmSync6(definition.launcher, { force: true });
  rmSync6(definition.record, { force: true });
  if (definition.platform === "darwin") {
    for (const directory of [join23(definition.shortcut, "Contents", "MacOS"), join23(definition.shortcut, "Contents"), definition.shortcut]) {
      try {
        rmdirSync(directory);
      } catch {
      }
    }
  }
  try {
    rmdirSync(definition.directory);
  } catch {
  }
}
async function controlServiceAction(action, paths, platform = process.platform, command = run, runtime) {
  const lifecycle = runtime ?? serviceRuntime(paths);
  const definition = controlServiceDefinition(paths, platform);
  if (action === "install" || action === "repair") {
    const previousRuntime = preflightInstall(paths, definition, command);
    prepare(paths, definition, action === "repair");
    await register(definition, command, previousRuntime, lifecycle.assertStopped);
    installShortcut(definition);
    return;
  }
  let owned2;
  try {
    owned2 = assertOwned(definition, command, action !== "status");
  } catch (error) {
    if (action === "status")
      return { installed: false, running: false };
    throw error;
  }
  if (action === "status") {
    if (!owned2)
      return { installed: false, running: false };
    try {
      const output = platformCommand(definition, action, command);
      const running = platform === "linux" ? output.trim() === "active" : platform === "darwin" ? /state\s*=\s*running/i.test(output) : /status:\s*running/i.test(output);
      return { installed: true, running };
    } catch {
      return { installed: true, running: false };
    }
  }
  if (!owned2)
    return;
  platformCommand(definition, action, command);
  if (action === "stop" || action === "remove") {
    if (platform === "darwin") {
      const record2 = readRecord(definition);
      await waitForLaunchAgentStop(definition, command, String(record2?.runtime ?? definition.program), lifecycle.assertStopped);
    } else
      await waitForDashboardStop(lifecycle.assertStopped);
  }
  if (action === "remove") {
    if (platform === "win32")
      command("schtasks", ["/Delete", "/F", "/TN", definition.task]);
    await lifecycle.removeState();
    removeFiles(definition, command);
  }
}

// .typescript-build/hooks/telemetry/store.mjs
import { closeSync, lstatSync as lstatSync9, mkdirSync as mkdirSync7, openSync } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { join as join24 } from "node:path";
import { DatabaseSync } from "node:sqlite";

// .typescript-build/hooks/telemetry/contracts.mjs
var hosts = ["claude", "codex", "cursor", "kiro", "pi", "opencode", "kilo", "vibe", "freehand"];
var kinds = ["session", "turn", "skill", "skill-access", "command", "tool", "subagent", "reference-read", "subagent-reference", "plugin-version"];
var phases = ["start", "end"];
var outcomes = ["success", "failure"];
var origins = ["manual", "agent"];
function isNonnegativeSafeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}
function isTelemetryTimestamp(value) {
  return isNonnegativeSafeInteger(value) && value <= 864e13;
}
function safeInteger(value, minimum = 0) {
  return isNonnegativeSafeInteger(value) && value >= minimum;
}
function isRetentionDays(value) {
  return value === null || safeInteger(value, 1);
}

// .typescript-build/hooks/telemetry/store.mjs
var __addDisposableResource = function(env, value, async) {
  if (value !== null && value !== void 0) {
    if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
    var dispose, inner;
    if (async) {
      if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
      dispose = value[Symbol.asyncDispose];
    }
    if (dispose === void 0) {
      if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
      dispose = value[Symbol.dispose];
      if (async) inner = dispose;
    }
    if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
    if (inner) dispose = function() {
      try {
        inner.call(this);
      } catch (e) {
        return Promise.reject(e);
      }
    };
    env.stack.push({ value, dispose, async });
  } else if (async) {
    env.stack.push({ async: true });
  }
  return value;
};
var __disposeResources = /* @__PURE__ */ (function(SuppressedError2) {
  return function(env) {
    function fail(e) {
      env.error = env.hasError ? new SuppressedError2(e, env.error, "An error was suppressed during disposal.") : e;
      env.hasError = true;
    }
    var r, s = 0;
    function next() {
      while (r = env.stack.pop()) {
        try {
          if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
          if (r.dispose) {
            var result = r.dispose.call(r.value);
            if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) {
              fail(e);
              return next();
            });
          } else s |= 1;
        } catch (e) {
          fail(e);
        }
      }
      if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
      if (env.hasError) throw env.error;
    }
    return next();
  };
})(typeof SuppressedError === "function" ? SuppressedError : function(error, suppressed, message) {
  var e = new Error(message);
  return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
var day = 864e5;
var readBudgetMs = 3e3;
var writeTimeoutMs = 500;
var retryWait = new Int32Array(new SharedArrayBuffer(4));
function includes(values, value) {
  return typeof value === "string" && values.includes(value);
}
function requirePrivateState(path3, directory) {
  const state = lstatSync9(path3);
  if (state.isSymbolicLink() || (directory ? !state.isDirectory() : !state.isFile()) || process.platform !== "win32" && (state.uid !== process.getuid?.() || (state.mode & 63) !== 0)) {
    throw new Error(`unsafe telemetry state permissions: ${path3}`);
  }
}
function lstatIfPresent(path3) {
  try {
    return lstatSync9(path3);
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT")
      return void 0;
    throw error;
  }
}
function openExistingStore(directory = join24(process.env.XDG_STATE_HOME ?? join24(homedir3(), ".local", "state"), "agentkit", "telemetry")) {
  if (!lstatIfPresent(directory))
    return void 0;
  requirePrivateState(directory, true);
  const path3 = join24(directory, "telemetry.sqlite");
  if (!lstatIfPresent(path3))
    return void 0;
  requirePrivateState(path3, false);
  const deadline = performance.now() + readBudgetMs;
  for (; ; ) {
    const db = new DatabaseSync(path3, { readOnly: true, timeout: writeTimeoutMs });
    let version2;
    try {
      version2 = db.prepare("PRAGMA user_version").get()?.user_version;
    } catch (error) {
      db.close();
      throw error;
    }
    if (version2 === 1)
      return db;
    db.close();
    if (version2 !== 0)
      throw new Error("Unsupported telemetry database version");
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0)
      throw new Error("Telemetry database initialization did not finish before the read deadline");
    Atomics.wait(retryWait, 0, 0, Math.min(25, remaining));
  }
}
function retentionDays(db) {
  const value = db.prepare("SELECT retention_days FROM settings WHERE id = 1").get()?.retention_days;
  if (isRetentionDays(value))
    return value;
  throw new Error("Telemetry retention setting is missing or invalid");
}
function* iterateEvents(filters = {}, stateDirectory) {
  const env_5 = { stack: [], error: void 0, hasError: false };
  try {
    const db = __addDisposableResource(env_5, openExistingStore(stateDirectory), false);
    if (!db)
      return;
    const retention = retentionDays(db);
    const columns = [
      ["at >= ?", filters.since],
      ["at < ?", filters.until],
      ["host = ?", filters.host],
      ["session = ?", filters.session],
      ["kind = ?", filters.kind],
      ["at >= ?", retention === null ? void 0 : Math.max(0, Date.now() - retention * day)]
    ];
    const where = [];
    const values = [];
    for (const [clause, value] of columns) {
      if (value === void 0)
        continue;
      where.push(`event.${clause}`);
      values.push(value);
    }
    const order = filters.descending ? "DESC" : "ASC";
    const rows = db.prepare(`SELECT event.at, event.host, event.session, event.kind, event.name, event.phase, event.key, event.outcome,
    event.origin, event.tokens, coalesce(event.duration_ms, CASE WHEN event.phase = 'end' AND event.key IS NOT NULL THEN (
      SELECT CASE WHEN event.at - start.at <= 9007199254740991 THEN event.at - start.at END
      FROM events AS start WHERE start.host = event.host AND start.session = event.session
        AND start.kind = event.kind AND start.key = event.key AND start.key IS NOT NULL
        AND coalesce(start.phase, '') = 'start' AND start.at <= event.at
    ) END) AS durationMs FROM events AS event ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY event.at ${order}, event.id ${order}`).iterate(...values);
    for (const row of rows) {
      if (!isRecord(row)) {
        throw new Error("Invalid telemetry event row in database");
      }
      if (!isTelemetryTimestamp(row.at))
        continue;
      if (typeof row.host === "string" && !includes(hosts, row.host) || typeof row.kind === "string" && !includes(kinds, row.kind))
        continue;
      if (!includes(hosts, row.host) || typeof row.session !== "string" || !includes(kinds, row.kind)) {
        throw new Error("Invalid telemetry event row in database");
      }
      const optional = (key) => {
        const value = row[key];
        if (value === null || value === void 0)
          return void 0;
        if (typeof value !== "string")
          throw new Error(`Invalid telemetry event ${key} in database`);
        return value;
      };
      const phase = optional("phase");
      const outcome = optional("outcome");
      const origin = optional("origin");
      if (phase !== void 0 && !includes(phases, phase) || outcome !== void 0 && !includes(outcomes, outcome) || origin !== void 0 && !includes(origins, origin))
        throw new Error("Invalid telemetry event enum in database");
      const number = (key) => {
        const value = row[key];
        return isNonnegativeSafeInteger(value) ? value : void 0;
      };
      yield {
        host: row.host,
        session: row.session,
        kind: row.kind,
        at: row.at,
        name: optional("name"),
        phase,
        key: optional("key"),
        outcome,
        origin,
        durationMs: number("durationMs"),
        tokens: number("tokens")
      };
    }
  } catch (e_5) {
    env_5.error = e_5;
    env_5.hasError = true;
  } finally {
    __disposeResources(env_5);
  }
}

// .typescript-build/hooks/telemetry/inventory.mjs
function smallFile(path3) {
  const sizeLimit = 1024 * 1024;
  const entry2 = lstatSync10(path3);
  if (!entry2.isFile() || entry2.size > sizeLimit)
    throw new RangeError("Unsafe inventory evidence");
  const file2 = openSync2(path3, constants3.O_RDONLY | constants3.O_NONBLOCK);
  try {
    const info = fstatSync(file2);
    if (!info.isFile() || info.size > sizeLimit)
      throw new RangeError("Unsafe inventory evidence");
    const buffer = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(file2, buffer, offset, buffer.length - offset, offset);
      if (!count)
        break;
      offset += count;
    }
    if (offset !== info.size)
      throw new Error("Inventory evidence changed while reading");
    return buffer.subarray(0, offset);
  } finally {
    closeSync2(file2);
  }
}
function readRecord2(path3) {
  try {
    const value = JSON.parse(smallFile(path3).toString("utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function matchesCopy(target, source, root = true) {
  const actual = lstatSync10(target);
  const expected = statSync9(source);
  if (actual.isDirectory() && expected.isDirectory()) {
    const names3 = readdirSync7(target).filter((name) => !root || name !== ".agentkit-source").sort();
    const expectedNames = readdirSync7(source).sort();
    return names3.length === expectedNames.length && names3.every((name, i) => name === expectedNames[i] && matchesCopy(join25(target, name), join25(source, name), false));
  }
  return actual.isFile() && expected.isFile() && actual.size === expected.size && smallFile(target).equals(smallFile(source));
}
function projectionStatus(target, expectedSource) {
  try {
    const info = lstatSync10(target, { throwIfNoEntry: false });
    if (!info)
      return "missing";
    const source = info.isSymbolicLink() ? resolve9(dirname6(target), readlinkSync2(target)) : smallFile(join25(target, ".agentkit-source")).toString("utf8").trim();
    if (!isAbsolute5(source))
      return "unmanaged";
    if (!existsSync13(source) || !existsSync13(expectedSource) || realpathSync6(source) !== realpathSync6(expectedSource)) {
      return info.isSymbolicLink() && existsSync13(source) ? "unmanaged" : "drifted";
    }
    return info.isSymbolicLink() || matchesCopy(target, expectedSource) ? "enabled" : "drifted";
  } catch (error) {
    return error.code === "ENOENT" ? "unmanaged" : "unknown";
  }
}
function strings2(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string" && /^[a-z][a-z0-9-]*$/.test(item)).sort() : [];
}
function packageVersion(value) {
  return typeof value === "string" && /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(value) ? value : void 0;
}
function crewRoots(path3) {
  const skills2 = readRecord2(join25(path3, "config.json")).skills;
  const roots = isRecord(skills2) && Array.isArray(skills2.extra_paths) ? skills2.extra_paths : [];
  return roots.filter((root) => typeof root === "string" && isAbsolute5(root)).map((root) => {
    try {
      return realpathSync6(root);
    } catch {
      return resolve9(root);
    }
  });
}
function targetSource(target) {
  try {
    return lstatSync10(target).isSymbolicLink() ? resolve9(dirname6(target), readlinkSync2(target)) : smallFile(join25(target, ".agentkit-source")).toString("utf8").trim();
  } catch {
    return void 0;
  }
}
function linkedCoreStatus(path3, repo) {
  try {
    const root = join25(repo, "skills");
    const names3 = readdirSync7(root).filter((name) => statSync9(join25(root, name, "SKILL.md"), { throwIfNoEntry: false })?.isFile());
    const evidence = names3.map((name) => projectionStatus(join25(path3, "skills", name), join25(root, name)));
    if (!evidence.length || evidence.includes("unknown"))
      return "unknown";
    if (evidence.every((status) => status === "enabled"))
      return "current";
    if (evidence.every((status) => status === "missing"))
      return "missing";
    return "drifted";
  } catch {
    return "unknown";
  }
}
function codexEvidence(path3, repo) {
  try {
    const settings = parse3(smallFile(join25(path3, "config.toml")).toString("utf8"));
    const plugin = isRecord(settings.plugins) ? settings.plugins["agentkit@agentkit"] : void 0;
    if (!isRecord(plugin))
      return { status: "missing" };
    if (plugin.enabled === false)
      return { status: "disabled" };
    const source = isRecord(settings.marketplaces) ? settings.marketplaces.agentkit : void 0;
    if (!isRecord(source) || source.source_type !== "local" || typeof source.source !== "string" || !isAbsolute5(source.source) || realpathSync6(source.source) !== realpathSync6(repo))
      return { status: "unmanaged" };
    const cache = join25(path3, "plugins", "cache", "agentkit", "agentkit");
    const versions = readdirSync7(cache).flatMap((name) => {
      const manifest = readRecord2(join25(cache, name, ".codex-plugin", "plugin.json"));
      const value = manifest.name === "agentkit" ? packageVersion(manifest.version) : void 0;
      return value ? [value] : [];
    });
    return versions.length === 1 ? { status: "installed", version: versions[0] } : { status: "unknown" };
  } catch (error) {
    return { status: error.code === "ENOENT" ? "missing" : "unknown" };
  }
}
function piEvidence(path3) {
  const packages = readRecord2(join25(path3, "settings.json")).packages;
  if (!Array.isArray(packages))
    return void 0;
  for (const entry2 of packages) {
    const source = typeof entry2 === "string" ? entry2 : isRecord(entry2) ? entry2.source : void 0;
    if (typeof source !== "string" || /^(npm|git):|^[a-z]+:\/\//i.test(source))
      continue;
    const manifest = readRecord2(join25(resolve9(path3, source), ".codex-plugin", "plugin.json"));
    if (manifest.name === "agentkit")
      return packageVersion(manifest.version);
  }
  return void 0;
}
function toolEvidence(path3, id, mode, repo, current) {
  if (mode === "links") {
    const skillsRoot = join25(repo, "skills");
    const hasCrewCore = id === "crew" && crewRoots(path3).includes(skillsRoot) && existsSync13(join25(skillsRoot, "design", "SKILL.md"));
    const status2 = id === "crew" ? hasCrewCore ? "current" : "missing" : linkedCoreStatus(path3, repo);
    return { status: status2, version: status2 === "current" && current ? { value: current, status: status2 } : null };
  }
  let version2;
  let disabled = false;
  if (id === "codex") {
    const observed = codexEvidence(path3, repo);
    if (!observed.version)
      return { status: observed.status, version: null };
    version2 = observed.version;
  }
  if (id === "pi")
    version2 = piEvidence(path3);
  if (id === "cursor") {
    const manifest = readRecord2(join25(path3, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"));
    if (manifest.name === "agentkit")
      version2 = packageVersion(manifest.version);
  }
  if (id === "claude") {
    const enabled = readRecord2(join25(path3, "settings.json")).enabledPlugins;
    disabled = isRecord(enabled) && enabled["agentkit@agentkit"] === false;
    const plugins = readRecord2(join25(path3, "plugins", "installed_plugins.json")).plugins;
    const entries = plugins?.["agentkit@agentkit"];
    if (Array.isArray(entries) && entries.length === 1 && typeof entries[0]?.installPath === "string" && existsSync13(entries[0].installPath)) {
      version2 = packageVersion(entries[0].version);
    }
  }
  const status = !version2 || !current ? "unknown" : version2 === current ? "current" : "drifted";
  return { status: disabled ? "disabled" : status, version: version2 ? { value: version2, status } : null };
}
function observedVersions(directory) {
  const versions = /* @__PURE__ */ new Map();
  try {
    for (const event of iterateEvents({ kind: "plugin-version", descending: true }, directory)) {
      if (event.name && !versions.has(event.host))
        versions.set(event.host, { value: event.name, observedAt: event.at });
    }
  } catch {
    return /* @__PURE__ */ new Map();
  }
  return versions;
}
function installationRoot(fallback, state, home, toolPaths) {
  const recorded = readRecord2(join25(state, "installation.json")).repo ?? managedInstallationRoot(state);
  const configured = readRecord2(join25(state, "update-schedule.json")).repo;
  const skillsRoots = Object.entries(toolPaths).flatMap(([tool, path3]) => {
    if (!path3)
      return [];
    if (tool === "crew")
      return crewRoots(path3).filter((root) => basename4(root) === "skills");
    const source = targetSource(join25(path3, "skills", "design"));
    return source && isAbsolute5(source) && basename4(source) === "design" && basename4(dirname6(source)) === "skills" ? [dirname6(source)] : [];
  });
  const candidates = [recorded, configured, ...skillsRoots.map(dirname6), join25(home, ".agentkit")];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !isAbsolute5(candidate))
      continue;
    const manifest = readRecord2(join25(candidate, ".codex-plugin", "plugin.json"));
    if (manifest.name === "agentkit" && packageVersion(manifest.version))
      return realpathSync6(candidate);
  }
  return fallback;
}
function managedInstallationRoot(stateOverride) {
  const local = fileURLToPath(new URL("../../", import.meta.url));
  const paths = installPaths(local);
  const state = stateOverride ?? paths.state;
  const receipt = join25(state, "installation.json");
  try {
    const repo = lstatSync10(receipt, { throwIfNoEntry: false }) ? readRecord2(receipt).repo : ownsControlServiceLauncher({ ...paths, state }) ? local : void 0;
    if (typeof repo !== "string" || !isAbsolute5(repo))
      return;
    const manifest = readRecord2(join25(repo, ".codex-plugin", "plugin.json"));
    if (manifest.name !== "agentkit" || !packageVersion(manifest.version))
      return;
    const source = realpathSync6(repo);
    const worker = lstatSync10(join25(source, "hooks", "runtime", "install.mjs"));
    return worker.isFile() ? source : void 0;
  } catch {
    return;
  }
}
function readInstallationInventory(options2 = {}) {
  const defaultRepo2 = fileURLToPath(new URL("../../", import.meta.url));
  const suppliedRepo = resolve9(options2.repo ?? defaultRepo2);
  const paths = installPaths(suppliedRepo);
  const state = options2.state ?? paths.state;
  const root = options2.toolPaths ?? paths.tools;
  const repo = installationRoot(suppliedRepo, state, options2.state ? dirname6(state) : paths.home, root);
  let detectedTools;
  try {
    if (!options2.toolPaths)
      detectedTools = detectTools(paths);
  } catch {
  }
  const runtime = observedVersions(options2.telemetry ?? join25(state, "telemetry"));
  const selection = readRecord2(join25(state, "plugins.json"));
  const selected = strings2(selection.selected);
  const savedDelivery = readRecord2(join25(state, "delivery.json"));
  const resolvedDelivery = savedDelivery.resolved !== null && typeof savedDelivery.resolved === "object" ? savedDelivery.resolved : {};
  const savedProfiles = readRecord2(join25(state, "vault-profiles.json")).tools;
  const current = packageVersion(readRecord2(join25(repo, ".codex-plugin", "plugin.json")).version);
  const cachedPlugins = Object.entries(readRecord2(join25(state, "checkouts.json"))).flatMap(([id, value]) => {
    if (!value || typeof value !== "object")
      return [];
    const { ref, sha } = value;
    return typeof ref === "string" && typeof sha === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha) ? [{ id, ref, revision: sha }] : [];
  });
  return {
    agentkit: { version: current ?? "unknown" },
    globalSelection: { features: selected, offered: strings2(selection.offered) },
    cachedPlugins,
    tools: tools.map((id) => {
      const path3 = root[id];
      const detected = detectedTools?.has(id) ?? Boolean(path3 && existsSync13(path3));
      const mode = resolvedDelivery[id];
      const delivery = mode === "plugin" || mode === "links" ? mode : null;
      const enrolled = delivery !== null && savedDelivery.complete !== false;
      const features = [.../* @__PURE__ */ new Set(["obsidian", ...selected])].map((feature) => {
        let status = "unknown";
        if (!path3)
          status = "missing";
        else if (feature === "desloppify")
          status = selected.includes(feature) ? "enabled" : "missing";
        else if (feature === "obsidian" && id === "crew") {
          const expected = join25(repo, "features", "obsidian");
          status = crewRoots(path3).includes(expected) && existsSync13(join25(expected, "vault", "SKILL.md")) ? "enabled" : "missing";
        } else if (feature === "obsidian") {
          status = projectionStatus(join25(path3, "skills", "vault"), join25(repo, "features", "obsidian", "vault"));
        }
        const configured = feature === "obsidian" && isRecord(savedProfiles) && typeof savedProfiles[id] === "boolean" ? savedProfiles[id] : void 0;
        const managed2 = feature === "obsidian" && ["codex", "claude", "cursor", "crew", "kilo", "opencode", "vibe", "freehand", "pi"].includes(id);
        return {
          id: feature,
          status,
          managed: managed2,
          scope: feature === "desloppify" ? "shared" : "per-tool",
          ...!managed2 && feature === "obsidian" ? { controlNotice: "Kiro CLI and Kiro IDE share Agentkit's skill root. Change Vault for both through setup." } : {},
          ...feature === "desloppify" ? { controlNotice: "Desloppify is a shared CLI dependency. Change it in Agentkit setup." } : {},
          ...configured === void 0 ? {} : { configured }
        };
      });
      const evidence = path3 && delivery ? toolEvidence(path3, id, delivery, repo, current) : void 0;
      const sharedKiro = id === "kiro-cli" && Boolean(resolvedDelivery["kiro-ide"]) || id === "kiro-ide" && Boolean(resolvedDelivery["kiro-cli"]);
      const actions = !detected && !enrolled ? [] : enrolled ? [{ id: "repair" }, ...!sharedKiro ? [{ id: "remove" }] : [], ...id === "claude" || id === "codex" || id === "cursor" ? [{ id: "delivery", value: "native" }] : [], { id: "delivery", value: "links" }] : [{ id: "install" }];
      const featureNotice = sharedKiro ? ["Kiro CLI and Kiro IDE share Agentkit's skill root. Remove both together through setup."] : [];
      const hostActions = delivery === "plugin" && (id === "claude" || id === "codex" || id === "cursor") ? [`Open ${id === "claude" ? "Claude Code" : id === "codex" ? "Codex" : "Cursor"} to manage this plugin.`] : featureNotice;
      return {
        id,
        detected,
        enrolled,
        delivery,
        features,
        version: evidence?.version ?? null,
        status: delivery && !enrolled ? "incomplete" : evidence?.status ?? (detected ? "unmanaged" : "missing"),
        runningVersion: runtime.get(id) ?? null,
        actions,
        hostActions
      };
    })
  };
}

// .typescript-build/src/installer/hosts/kiro/installation.mjs
import { join as join29 } from "node:path";

// .typescript-build/src/installer/hosts/kiro/settings.mjs
import { existsSync as existsSync15 } from "node:fs";
import { join as join27 } from "node:path";

// .typescript-build/src/installer/subagents.mjs
import { existsSync as existsSync14, readdirSync as readdirSync8, statSync as statSync10 } from "node:fs";
import { basename as basename5, dirname as dirname7, join as join26 } from "node:path";
var marker4 = "agentkit: generated from agents/";
var readTools = /* @__PURE__ */ new Set(["Read", "Glob", "Grep"]);
var piToolNames = {
  Read: ["read"],
  Glob: ["find", "ls"],
  Grep: ["grep"],
  Edit: ["edit"],
  Write: ["write"],
  Bash: ["bash"],
  WebSearch: ["web_search"],
  WebFetch: ["fetch_content"]
};
function parseAgent(path3) {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readText(path3));
  if (!match?.[1] || match[2] === void 0)
    throw new Error(`Invalid agent frontmatter: ${path3}`);
  const field = (name2) => match[1]?.match(new RegExp(`^${name2}: (.+)$`, "m"))?.[1]?.trim();
  const name = field("name");
  const description = field("description");
  if (!name || !/^[a-z][a-z0-9-]*$/.test(name) || !description)
    throw new Error(`Invalid agent name or description: ${path3}`);
  const tools2 = (field("tools") ?? "").split(",").map((tool) => tool.trim()).filter(Boolean);
  return { name, description, tools: tools2, readonly: field("readonly") === "true", body: `${match[2].trim()}
` };
}
function renderAgent(tool, agent, codexPreferences = {}) {
  const { name, description, tools: tools2, body } = agent;
  const readOnly = agent.readonly || tools2.length > 0 && tools2.every((name2) => readTools.has(name2));
  const note = `${marker4}${name}.md; install replaces this file`;
  if (tool === "vibe") {
    return [
      `# ${note}`,
      `agent_type = "subagent"`,
      `description = ${JSON.stringify(description)}`,
      `instructions = ${JSON.stringify(body)}`,
      ...readOnly ? [`enabled_tools = ["read_file", "grep", "skill"]`] : [],
      ""
    ].join("\n");
  }
  const described = [`name: ${name}`, `description: ${JSON.stringify(description)}`];
  if (tool === "pi") {
    const piTools = [...new Set(tools2.flatMap((name2) => piToolNames[name2] ?? [name2.toLowerCase()]))];
    const head2 = [
      ...described,
      ...piTools.length ? [`tools: ${piTools.join(", ")}`] : [],
      "systemPromptMode: replace",
      "inheritProjectContext: true",
      "inheritSkills: false",
      `acceptanceRole: ${readOnly ? "read-only" : "writer"}`,
      ...tools2.some((name2) => name2 === "WebSearch" || name2 === "WebFetch") ? ["async: true"] : []
    ];
    return `---
${head2.join("\n")}
---

<!-- ${note} -->

${body}`;
  }
  if (tool === "codex") {
    return [
      `# ${note}`,
      `name = ${JSON.stringify(name)}`,
      `description = ${JSON.stringify(description)}`,
      ...codexPreferences.model ? [`model = ${JSON.stringify(codexPreferences.model)}`] : [],
      ...codexPreferences.reasoningEffort ? [`model_reasoning_effort = ${JSON.stringify(codexPreferences.reasoningEffort)}`] : [],
      `developer_instructions = ${JSON.stringify(body)}`,
      ...name === "web-researcher" ? ["", "[features]", "shell_tool = false", "apps = false", "plugins = false", "memories = false"] : readOnly && name !== "scout" ? ["", "[features]", "shell_tool = false"] : [],
      ""
    ].join("\n");
  }
  const head = tool === "claude" ? [...described, ...tools2.length ? [`tools: ${tools2.join(", ")}`] : []] : tool === "cursor" ? [...described, ...readOnly ? ["readonly: true"] : []] : tool === "kiro-cli" || tool === "kiro-ide" ? [...described, ...tools2.length ? [`tools: ${JSON.stringify([...new Set(tools2.map((name2) => name2 === "WebSearch" || name2 === "WebFetch" ? "web" : name2.toLowerCase()))])}`] : []] : (tool === "opencode" || tool === "kilo") && ["scout", "web-researcher"].includes(name) ? [
    `description: ${JSON.stringify(description)}`,
    "mode: subagent",
    "permission:",
    '  "*": deny',
    ...tools2.map((name2) => `  ${name2.toLowerCase()}: allow`)
  ] : [`description: ${JSON.stringify(description)}`, "mode: subagent", ...readOnly ? ["permission:", "  edit: deny", "  bash: deny"] : []];
  return `---
${head.join("\n")}
---

<!-- ${note} -->

${body}`;
}
function kiroAgentRoot(paths) {
  return process.env.KIRO_AGENT_CONFIG_DIR ?? paths.tools["kiro-cli"];
}
function kiroAgentFile(paths) {
  const folder = process.env.KIRO_AGENT_CONFIG_DIR ?? join26(paths.tools["kiro-cli"], "agents");
  return join26(folder, "agentkit.json");
}
function directories(paths) {
  const kiro = dirname7(kiroAgentFile(paths));
  const opencode = join26(paths.config, "opencode");
  const kilo = join26(paths.config, "kilo");
  return {
    claude: { path: join26(paths.tools.claude, "agents"), root: paths.tools.claude },
    codex: { path: join26(paths.tools.codex, "agents"), root: paths.tools.codex },
    cursor: { path: join26(paths.tools.cursor, "agents"), root: paths.tools.cursor },
    "kiro-cli": { path: kiro, root: kiroAgentRoot(paths) },
    "kiro-ide": { path: kiro, root: kiroAgentRoot(paths) },
    opencode: { path: join26(opencode, "agents"), root: opencode },
    kilo: { path: join26(kilo, "agents"), root: kilo },
    vibe: { path: join26(paths.tools.vibe, "agents"), root: paths.tools.vibe },
    pi: { path: join26(paths.tools.pi, "agents"), root: paths.tools.pi }
  };
}
function owned(path3) {
  return !isLink(path3) && (statSync10(path3, { throwIfNoEntry: false })?.isFile() ?? false) && readText(path3).includes(marker4);
}
function ownedVibeAgent(path3) {
  if (isLink(path3) || !statSync10(path3, { throwIfNoEntry: false })?.isFile())
    return false;
  return readText(path3).startsWith(`# ${marker4}${basename5(path3, ".toml")}.md; install replaces this file
`);
}
function removeToolAgents(writer, paths, tool) {
  const destination = directories(paths)[tool];
  if (!destination || tool === "kiro-cli" || tool === "kiro-ide" || !existsSync14(destination.path))
    return;
  writer.validateNativePath(destination.path, destination.root);
  const suffix = tool === "codex" || tool === "vibe" ? ".toml" : ".md";
  for (const file2 of readdirSync8(destination.path).filter((name) => name.endsWith(suffix)).sort()) {
    const path3 = join26(destination.path, file2);
    writer.validateNativeParent(path3, destination.root);
    if (tool === "vibe" ? ownedVibeAgent(path3) : owned(path3))
      writer.removeFile(path3, destination.root);
  }
}
function syncAgents(writer, paths, selected, modes, uninstall2 = false, codexPreferences = {}) {
  const places = directories(paths);
  const root = join26(paths.repo, "agents");
  const agents = uninstall2 || !existsSync14(root) ? [] : readdirSync8(root).sort().filter((name) => name.endsWith(".md")).map((name) => parseAgent(join26(root, name)));
  const wanted = /* @__PURE__ */ new Map();
  const scans = /* @__PURE__ */ new Map();
  for (const tool of uninstall2 ? Object.keys(places) : [...selected].sort()) {
    const destination = places[tool];
    if (!destination)
      continue;
    const { path: folder } = destination;
    const suffix = tool === "codex" || tool === "vibe" ? ".toml" : ".md";
    scans.set(folder, { suffix, root: destination.root });
    if ((tool === "claude" || tool === "cursor" || tool === "pi") && modes[tool] === "plugin")
      continue;
    for (const agent of agents) {
      if (tool === "vibe" && ["scout", "web-researcher"].includes(agent.name))
        continue;
      wanted.set(join26(folder, agent.name + suffix), {
        text: renderAgent(tool, agent, tool === "codex" ? codexPreferences : {}),
        root: destination.root
      });
    }
  }
  for (const [folder, { suffix, root: root2 }] of scans) {
    if (folder === root2)
      writer.validateNativeParent(join26(folder, ".agentkit-root-boundary"), root2);
    else
      writer.validateNativePath(folder, root2);
    if (!existsSync14(folder))
      continue;
    for (const file2 of readdirSync8(folder).filter((name) => name.endsWith(suffix)).sort()) {
      const path3 = join26(folder, file2);
      writer.validateNativeParent(path3, root2);
      const isOwned = root2 === paths.tools.vibe ? ownedVibeAgent(path3) : owned(path3);
      if (!wanted.has(path3) && isOwned)
        writer.removeFile(path3, root2);
    }
  }
  for (const [path3, { text, root: root2 }] of wanted) {
    writer.validateNativeParent(path3, root2);
    if ((existsSync14(path3) || isLink(path3)) && !owned(path3)) {
      console.log(`PENDING: ${path3} is an agent you wrote; agentkit leaves it alone`);
    } else {
      writer.writeText(path3, text, root2);
    }
  }
}

// .typescript-build/src/installer/hosts/kiro/settings.mjs
var portable2 = (path3) => path3.replaceAll("\\", "/");
function managed(path3, paths) {
  const full = resolved(path3.replace(/^~(?=$|[/\\])/, paths.home));
  return [paths.repo, join27(paths.data, "plugins")].some((root) => within(full, resolved(root)));
}
function syncKiroAgent(writer, paths, remove = false) {
  const path3 = kiroAgentFile(paths);
  const hostRoot = kiroAgentRoot(paths);
  writer.validateNativePath(path3, hostRoot);
  const current = "file://" + portable2(rulesPath(paths));
  const former = "file://" + portable2(formerRules(paths));
  if (remove) {
    if (existsSync15(path3)) {
      const existing = readJson(path3);
      if (existing.name === "agentkit" && Array.isArray(existing.resources) && existing.resources.some((resource) => resource === current || resource === former))
        writer.removeFile(path3, hostRoot);
    }
    return;
  }
  if (!existsSync15(path3)) {
    writer.writeJson(path3, {
      name: "agentkit",
      description: "Kiro CLI agent for agentkit: shared instructions and skills",
      resources: [current, "file://.kiro/steering/**/*.md", "skill://~/.kiro/skills/*/SKILL.md"],
      tools: ["*"],
      allowedTools: [],
      includeMcpJson: true
    }, hostRoot);
    return;
  }
  const config = readJson(path3);
  if (Array.isArray(config.resources) && config.resources.includes(former)) {
    writer.writeJson(path3, { ...config, resources: config.resources.map((item) => item === former ? current : item) }, hostRoot);
  }
}
function syncKiroProse(writer, paths, remove = false) {
  const file2 = join27(paths.home, ".kiro", "steering", "agentkit-prose.md");
  if (remove)
    removeProseFile(writer, file2);
  else
    syncProseFile(writer, paths, file2);
}
function syncKiroCliProfileProse(writer, paths, remove = false) {
  const profile = paths.kiroCliProfile;
  if (!profile)
    return;
  const scoped = new InstallerFiles(profile, paths.repo, paths.state, paths.data, writer.dryRun);
  const rule = join27(profile, "steering", "agentkit-prose.md");
  const writing = join27(profile, "skills", "writing");
  if (remove) {
    removeProseFile(scoped, rule, rulesPath(paths));
    scoped.removeOwned(writing);
    return;
  }
  const source = join27(paths.repo, "skills", "writing");
  if (!existsSync15(join27(source, "SKILL.md")))
    return;
  if (present(writing) && !scoped.owned(writing)) {
    console.log(`PENDING: Keeping unmanaged writing skill at ${writing}`);
    return;
  }
  if (syncProseFile(scoped, paths, rule))
    scoped.syncManagedTarget(writing, source);
}
function syncCrew(writer, paths, roots, remove = false) {
  const config = join27(paths.tools.crew, "config.json");
  if (remove && !existsSync15(config))
    return;
  const settings = readJson(config);
  if (remove && !isRecord(settings.skills))
    return;
  const crew = ensureChildObject(settings, "skills");
  const current = new Set(roots.map(resolved));
  const existing = childList(crew.extra_paths, "skills.extra_paths").filter((path3) => typeof path3 !== "string" || !managed(path3, paths) || current.has(resolved(path3)));
  for (const root of roots) {
    if (!existing.some((path3) => typeof path3 === "string" && resolved(path3) === resolved(root)))
      existing.push(root);
  }
  crew.extra_paths = existing;
  writer.writeJson(config, settings);
  if (!remove)
    console.log("Crew: external skill roots configured; native projections and specialist scopes preserved");
}

// .typescript-build/src/installer/hosts/kiro/hooks.mjs
import { join as join28 } from "node:path";
var files = [{
  file: "agentkit-engineering-mode.json",
  description: "Agentkit engineering mode (managed by Agentkit)",
  command: (paths) => commandLine([process.execPath, join28(paths.repo, "hooks", "engineering", "kiro-mode.mjs")]),
  hooks: [
    { name: "agentkit-engineering-mode-startup", trigger: "SessionStart" },
    { name: "agentkit-engineering-mode-prompt", trigger: "UserPromptSubmit" },
    { name: "agentkit-engineering-mode-compact", trigger: "PostCompact" }
  ],
  timeout: 5
}, {
  file: "agentkit-analytics.json",
  description: "Agentkit Analytics (managed by Agentkit)",
  command: (paths) => commandLine([process.execPath, join28(paths.repo, "hooks", "telemetry", "record.mjs"), "kiro"]),
  hooks: [
    { name: "agentkit-analytics-session-start", trigger: "SessionStart" },
    { name: "agentkit-analytics-prompt", trigger: "UserPromptSubmit" },
    { name: "agentkit-analytics-tool", trigger: "PostToolUse" },
    { name: "agentkit-analytics-stop", trigger: "Stop" },
    { name: "agentkit-analytics-subagent", trigger: "SubagentStop" },
    { name: "agentkit-analytics-session-end", trigger: "SessionEnd" }
  ],
  timeout: 5
}];
function syncKiroHooks(writer, paths, enabled) {
  const hostRoot = paths.tools["kiro-cli"];
  for (const spec of files) {
    const file2 = join28(hostRoot, "hooks", spec.file);
    writer.validateNativePath(file2, hostRoot);
    if (present(file2)) {
      let saved;
      try {
        saved = isLink(file2) ? void 0 : readJson(file2);
      } catch (error) {
        if (enabled)
          throw error;
        continue;
      }
      const owned2 = saved?.version === "v1" && Array.isArray(saved.hooks) && saved.hooks.length > 0 && saved.hooks.every((hook) => isRecord(hook) && hook.description === spec.description);
      if (!owned2) {
        if (enabled)
          throw new Error(`Refusing to replace an unmanaged Kiro hook file: ${file2}`);
        continue;
      }
      if (!enabled)
        writer.removeFile(file2, hostRoot);
    }
    if (!enabled)
      continue;
    const command = spec.command(paths);
    writer.writeJson(file2, {
      version: "v1",
      hooks: spec.hooks.map(({ name, trigger }) => ({
        name,
        description: spec.description,
        trigger,
        action: { type: "command", command },
        timeout: spec.timeout
      }))
    }, hostRoot);
  }
}

// .typescript-build/src/installer/hosts/kiro/installation.mjs
function installKiro(writer, paths, selected, own, allPluginSkills, crewRoots2) {
  if (selected.has("kiro-ide") || selected.has("kiro-cli")) {
    writer.syncManagedTargets(join29(paths.tools["kiro-cli"], "skills"), { ...own, ...allPluginSkills });
    syncKiroHooks(writer, paths, true);
  }
  if (selected.has("kiro-ide") || selected.has("crew") || selected.has("kiro-cli") && !paths.kiroCliProfile) {
    syncKiroProse(writer, paths);
  }
  if (selected.has("kiro-cli")) {
    syncKiroCliProfileProse(writer, paths);
    syncKiroAgent(writer, paths);
    console.log("Kiro CLI: select `kiro-cli --agent agentkit`; existing agents preserved");
  }
  if (selected.has("crew")) {
    syncCrew(writer, paths, [...crewRoots2]);
  }
}
function uninstallKiro(writer, paths) {
  syncKiroProse(writer, paths, true);
  syncKiroCliProfileProse(writer, paths, true);
  syncKiroHooks(writer, paths, false);
  syncCrew(writer, paths, [], true);
  syncKiroAgent(writer, paths, true);
}

// .typescript-build/src/installer/updates/control-update-jobs.mjs
import { createHash as createHash7, randomUUID as randomUUID2 } from "node:crypto";
import { copyFileSync as copyFileSync2, lstatSync as lstatSync13, mkdirSync as mkdirSync10, mkdtempSync as mkdtempSync7, realpathSync as realpathSync7, rmSync as rmSync10 } from "node:fs";
import { dirname as dirname11, isAbsolute as isAbsolute6, join as join36, relative as relative3, resolve as resolve12, sep as sep5 } from "node:path";

// .typescript-build/src/installer/control-worker-dispatch.mjs
import { spawn as spawn2 } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync as rmSync7, writeFileSync as writeFileSync5 } from "node:fs";
import { join as join30 } from "node:path";
var taskIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
var taskName = (kind, id) => `Agentkit Control ${kind} ${id}`;
function deleteControlWorkerTask(kind, id, command = run) {
  if (!taskIdPattern.test(id))
    throw new Error(`Invalid ${kind} task ID.`);
  const name = taskName(kind, id);
  const xml = command("schtasks", ["/Query", "/TN", name, "/XML"]);
  if (!xml.includes(`<Description>${name}</Description>`))
    throw new Error(`Refusing to delete an unowned ${kind} task.`);
  command("schtasks", ["/Delete", "/F", "/TN", name]);
}
function dispatchWindows(paths, kind, args2, id, command) {
  if (!taskIdPattern.test(id) || args2.some((arg) => /["\u0000-\u001f]/.test(arg)))
    throw new Error("Invalid Control worker arguments.");
  const name = taskName(kind, id);
  const definition = controlServiceDefinition(paths, "win32");
  const file2 = join30(paths.state, `control-${kind}-${id}.xml`);
  const quoted = [...args2, id].map((arg) => /[ \t]/.test(arg) ? `"${arg.replace(/\\+$/, "$&$&")}"` : arg).join(" ");
  writeFileSync5(file2, controlTaskXml(definition, name, quoted), { flag: "wx", mode: 384 });
  let created = false;
  try {
    command("schtasks", ["/Create", "/TN", name, "/XML", file2]);
    created = true;
    command("schtasks", ["/Run", "/TN", name]);
  } catch (error) {
    if (created)
      deleteControlWorkerTask(kind, id, command);
    throw error;
  } finally {
    rmSync7(file2, { force: true });
  }
}
function dispatchControlWorker(paths, kind, args2, options2 = {}) {
  const { platform = process.platform, command = run, id = randomUUID(), env = [], onError = () => {
  } } = options2;
  if (platform === "win32")
    return dispatchWindows(paths, kind, args2, id, command);
  if (platform === "linux") {
    command("systemd-run", ["--user", "--collect", "--quiet", ...env, "--", process.execPath, ...args2]);
    return;
  }
  const child = spawn2(process.execPath, args2, { cwd: paths.state, detached: true, stdio: ["ignore", "ignore", "inherit"] });
  child.once("error", onError);
  child.unref();
}

// .typescript-build/src/installer/updates/control-releases.mjs
import { lstatSync as lstatSync12, readFileSync as readFileSync6 } from "node:fs";
import { join as join35 } from "node:path";

// .typescript-build/hooks/runtime/control-record.mjs
import { lstatSync as lstatSync11, mkdirSync as mkdirSync8, mkdtempSync as mkdtempSync5, renameSync as renameSync6, rmSync as rmSync8, writeFileSync as writeFileSync6 } from "node:fs";
import { dirname as dirname8, join as join31 } from "node:path";
function writeControlRecord(file2, value) {
  const existing = lstatSync11(file2, { throwIfNoEntry: false });
  if (existing && !existing.isFile())
    throw new Error("Cannot replace non-file Control state.");
  const directory = dirname8(file2);
  mkdirSync8(directory, { recursive: true, mode: 448 });
  const stage = mkdtempSync5(join31(directory, ".control-"));
  try {
    const temporary = join31(stage, "state.json");
    writeFileSync6(temporary, JSON.stringify(value) + "\n", { flag: "wx", mode: 384 });
    renameSync6(temporary, file2);
  } finally {
    rmSync8(stage, { recursive: true, force: true });
  }
}

// .typescript-build/src/installer/updates/schedule.mjs
import { createHash as createHash6 } from "node:crypto";
import { dirname as dirname10, join as join33, resolve as resolve11 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual4 } from "node:util";

// .typescript-build/src/installer/schedule.mjs
import { existsSync as existsSync16 } from "node:fs";
import { delimiter as delimiter2, dirname as dirname9, join as join32, resolve as resolve10 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual3 } from "node:util";
var vaultJob = {
  label: "io.github.vladbutacu.agentkit.vault-dream",
  unit: "agentkit-vault-dream",
  task: "agentkit vault dream",
  description: "agentkit vault dream",
  timerDescription: "Nightly agentkit vault dream",
  log: "dream-scheduler.log",
  replaceWindowsTask: true
};
var featureScripts = (paths) => join32(paths.repo, "features", "obsidian", "scripts");
function throwRegistrationFailure(error, subject, cleanup) {
  const failures = [];
  for (const action of cleanup) {
    try {
      action();
    } catch (cleanupError) {
      failures.push(cleanupError);
    }
  }
  if (failures.length) {
    throw new AggregateError([error, ...failures], `${subject} registration failed: ${errorText(error)}. Cleanup also failed: ${failures.map(errorText).join("; ")}`);
  }
  throw error;
}
function availableRunners(paths) {
  const binaries = readJson(join32(featureScripts(paths), "runner-binaries.json"));
  return Object.fromEntries(Object.entries(binaries).flatMap(([name, binary]) => {
    const path3 = typeof binary === "string" ? executable(binary) : void 0;
    return path3 ? [[name, path3]] : [];
  }));
}
function assertVaultScheduleOwnership(paths) {
  const previous = readJson(join32(paths.state, "dream-schedule.json"));
  const owner = typeof previous.repo === "string" ? previous.repo : Array.isArray(previous.program) && typeof previous.program[1] === "string" ? resolve10(dirname9(previous.program[1]), "../../..") : void 0;
  if (previous.platform !== void 0 && owner !== resolved(paths.repo)) {
    throw new Error("The vault dream is scheduled by another Agentkit installation.");
  }
}
function requireWindowsPromptArgument(program) {
  if (!program || !isWindowsExecutable(executable(program) ?? program)) {
    throw new Error("Windows dream launchers that receive a multiline prompt as an argument need an .exe or .com executable.");
  }
}
function runnerConfig(dream, paths, platform) {
  if (dream.runner === "command") {
    if (!dream.command)
      throw new Error("The dream command needs an executable.");
    if (platform === "win32")
      requireWindowsPromptArgument(splitCommand(dream.command, true)[0]);
    return { runner: dream.runner, command: dream.command };
  }
  const program = availableRunners(paths)[dream.runner];
  if (!program)
    throw new Error(`Dream runner is unavailable: ${dream.runner}`);
  if (platform === "win32" && dream.runner !== "claude" && dream.runner !== "codex")
    requireWindowsPromptArgument(program);
  return { runner: dream.runner, model: dream.model ?? null, executable: program };
}
function searchPath(config) {
  const first = typeof config.executable === "string" ? [dirname9(config.executable)] : [];
  return [.../* @__PURE__ */ new Set([...first, ...(process.env.PATH ?? "").split(delimiter2)])].join(delimiter2);
}
function labelPath(paths, job) {
  return join32(paths.home, "Library", "LaunchAgents", `${job.label}.plist`);
}
function guiSession() {
  return `gui/${process.getuid?.() ?? 0}`;
}
function scheduleFiles(paths, platform, job) {
  if (platform === "darwin")
    return [labelPath(paths, job)];
  if (platform === "win32")
    return [];
  const units = join32(paths.config, "systemd", "user");
  return ["service", "timer"].map((suffix) => join32(units, `${job.unit}.${suffix}`));
}
function register2(files2, paths, platform, time, program, environment, command, job) {
  if (platform === "darwin") {
    const [hour, minute] = time.split(":").map(Number);
    const path3 = labelPath(paths, job);
    const logs = join32(paths.state, job.log);
    const escape = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const string = (value) => `<string>${escape(value)}</string>`;
    const variables = Object.entries(environment).map(([name, value]) => `<key>${name}</key>${string(value)}`);
    files2.writeText(path3, [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      "<dict>",
      `  <key>Label</key>${string(job.label)}`,
      `  <key>ProgramArguments</key><array>${program.map(string).join("")}</array>`,
      `  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict>`,
      `  <key>EnvironmentVariables</key><dict>${variables.join("")}</dict>`,
      `  <key>StandardOutPath</key>${string(logs)}`,
      `  <key>StandardErrorPath</key>${string(logs)}`,
      "</dict>",
      "</plist>",
      ""
    ].join("\n"));
    command("launchctl", ["bootstrap", guiSession(), path3]);
  } else if (platform === "win32") {
    const quote = (arg) => arg && !/[\s"]/.test(arg) ? arg : '"' + arg.replace(/(\\*)"/g, (_quote, slashes) => slashes + slashes + '\\"').replace(/\\+$/, (slashes) => slashes + slashes) + '"';
    command("schtasks", [
      "/Create",
      ...job.replaceWindowsTask ? ["/F"] : [],
      "/SC",
      "DAILY",
      "/ST",
      time,
      "/TN",
      job.task,
      "/TR",
      program.map(quote).join(" ")
    ]);
  } else {
    const units = join32(paths.config, "systemd", "user");
    const quote = (value) => JSON.stringify(value.replaceAll("%", "%%"));
    const launch = program.map((part) => quote(part.replaceAll("$", () => "$$"))).join(" ");
    const variables = Object.entries(environment).map(([name, value]) => `Environment=${quote(`${name}=${value}`)}
`).join("");
    files2.writeText(join32(units, `${job.unit}.service`), `[Unit]
Description=${job.description}

[Service]
Type=oneshot
` + variables + `ExecStart=${launch}
`);
    files2.writeText(join32(units, `${job.unit}.timer`), `[Unit]
Description=${job.timerDescription}

[Timer]
OnCalendar=*-*-* ${time}:00
Persistent=true

[Install]
WantedBy=timers.target
`);
    command("systemctl", ["--user", "daemon-reload"]);
    command("systemctl", ["--user", "enable", "--now", `${job.unit}.timer`]);
  }
}
function removeScheduleFiles(files2, paths, platform, job) {
  for (const path3 of scheduleFiles(paths, platform, job)) {
    if (present(path3))
      files2.removeFile(path3);
  }
}
function absentScheduledJob(platform, command, job) {
  try {
    if (platform === "darwin") {
      const domain = command("launchctl", ["print", guiSession()]);
      const services = /^\s*services = \{\r?\n([\s\S]*?)^\s*\}/m.exec(domain)?.[1];
      return services !== void 0 && !services.split(/\r?\n/).some((line) => line.trim().split(/\s+/).at(-1) === job.label);
    }
    if (platform === "win32") {
      const list = command("schtasks", ["/Query", "/FO", "CSV", "/NH"]);
      const name = `\\${job.task}`.toLowerCase();
      return list.split(/\r?\n/).filter(Boolean).every((row) => {
        const task = /^"([^"]+)",/.exec(row)?.[1];
        return task !== void 0 && task.toLowerCase() !== name;
      });
    }
    const options2 = ["--user", "--no-legend", "--no-pager"];
    const timer = `${job.unit}.timer`;
    return !command("systemctl", [...options2, "list-units", "--all", timer]) && !command("systemctl", [...options2, "list-unit-files", timer]);
  } catch {
    return false;
  }
}
function unregisterCommand(platform, job) {
  if (platform === "darwin")
    return ["launchctl", ["bootout", `${guiSession()}/${job.label}`]];
  if (platform === "win32")
    return ["schtasks", ["/Delete", "/F", "/TN", job.task]];
  return ["systemctl", ["--user", "disable", "--now", `${job.unit}.timer`]];
}
function unregister(files2, paths, platform, command, job) {
  try {
    command(...unregisterCommand(platform, job));
  } catch (error) {
    if (!absentScheduledJob(platform, command, job))
      throw error;
  }
  ;
  removeScheduleFiles(files2, paths, platform, job);
  if (platform !== "darwin" && platform !== "win32")
    command("systemctl", ["--user", "daemon-reload"]);
}
function syncVaultSchedule(files2, paths, dream, platform = process.platform, command = run) {
  const recordPath = join32(paths.state, "dream-schedule.json");
  const previous = readJson(recordPath);
  assertVaultScheduleOwnership(paths);
  const runner = join32(paths.state, "dream-runner.json");
  let wanted;
  if (dream.runner !== "none") {
    const time = dream.time;
    if (!time || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))
      throw new Error("Dream time must be HH:MM.");
    const node = stableNode();
    wanted = {
      repo: resolved(paths.repo),
      platform,
      time,
      config: runnerConfig(dream, paths, platform),
      program: [node, join32(featureScripts(paths), "vault-dream.mjs"), "run", "--config", runner]
    };
  }
  const previousPlatform = previous.platform;
  if (isDeepStrictEqual3(previous, wanted ?? {}) && (wanted || !existsSync16(runner)))
    return;
  if (files2.dryRun) {
    console.log(`Schedule the vault dream: ${wanted ? JSON.stringify(wanted) : "none"}`);
    return;
  }
  if (typeof previousPlatform === "string")
    unregister(files2, paths, previousPlatform, command, vaultJob);
  if (existsSync16(recordPath))
    files2.removeFile(recordPath);
  if (!wanted) {
    if (existsSync16(runner))
      files2.removeFile(runner);
    return { record: null, runner: null };
  }
  files2.writeStateJson("dream-runner.json", wanted.config);
  try {
    register2(files2, paths, wanted.platform, wanted.time, wanted.program, { PATH: searchPath(wanted.config) }, command, vaultJob);
    files2.writeStateJson("dream-schedule.json", wanted);
  } catch (error) {
    throwRegistrationFailure(error, "Vault dream schedule", [
      () => unregister(files2, paths, wanted.platform, command, vaultJob),
      () => {
        if (existsSync16(recordPath))
          files2.removeFile(recordPath);
      },
      () => files2.removeFile(runner)
    ]);
  }
  console.log(`Scheduled the vault dream daily at ${wanted.time} with ${dream.runner}`);
  return { record: wanted, runner: wanted.config };
}

// .typescript-build/src/installer/updates/schedule.mjs
var updateRecord = "update-schedule.json";
function updateScheduleChoice(paths) {
  const current = readJson(join33(paths.state, updateRecord));
  if (current.repo !== resolved(paths.repo) || typeof current.enabled !== "boolean")
    return void 0;
  return current.enabled;
}
function updateScheduleEnabled(paths) {
  return updateScheduleChoice(paths) === true;
}
function updateJob(paths) {
  const id = createHash6("sha256").update(paths.state).digest("hex").slice(0, 16);
  return {
    label: `io.github.vladbutacu.agentkit.update.${id}`,
    unit: `agentkit-update-${id}`,
    task: `agentkit update ${id}`,
    description: "Agentkit release update",
    timerDescription: "Daily Agentkit release update",
    log: "update-scheduler.log",
    replaceWindowsTask: false
  };
}
function archiveLauncher(repo, state) {
  const entry2 = (root) => join33(root, "hooks", "runtime", "install.mjs");
  return [
    'const { existsSync, lstatSync, readFileSync, realpathSync } = require("node:fs");',
    'const { spawnSync } = require("node:child_process");',
    'const { createHash } = require("node:crypto");',
    `const installed = ${JSON.stringify(entry2(repo))};`,
    'const args = [installed, "--run-auto-update"];',
    "if (!existsSync(installed)) {",
    `  const journal = ${JSON.stringify(archiveJournal(state, repo))};`,
    `  const previous = ${JSON.stringify(entry2(archiveBackup(repo)))};`,
    "  const record = lstatSync(journal, { throwIfNoEntry: false });",
    "  const installer = lstatSync(previous, { throwIfNoEntry: false });",
    "  if (!record?.isFile() || record.size > 1024 || !installer?.isFile() || installer.size > 4 * 1024 * 1024 ||",
    "      realpathSync(previous) !== previous) {",
    '    throw new Error("Cannot verify the Agentkit archive recovery installer.");',
    "  }",
    '  const recovery = JSON.parse(readFileSync(journal, "utf8"));',
    '  if (!recovery || typeof recovery !== "object" || typeof recovery.installer !== "string" ||',
    "      !/^[a-f0-9]{64}$/.test(recovery.installer) ||",
    '      createHash("sha256").update(readFileSync(previous)).digest("hex") !== recovery.installer) {',
    '    throw new Error("Cannot verify the Agentkit archive recovery installer.");',
    "  }",
    `  args.splice(0, 1, previous);`,
    `  args.push("--recover-archive", ${JSON.stringify(repo)});`,
    "}",
    `const result = spawnSync(process.execPath, args, { cwd: ${JSON.stringify(dirname10(repo))}, stdio: "inherit", windowsHide: true });`,
    "if (result.error) throw result.error;",
    "process.exitCode = result.status ?? 1;",
    ""
  ].join("\n");
}
function syncUpdateSchedule(files2, paths, enabled, platform = process.platform, command = run) {
  const recordPath = join33(paths.state, updateRecord);
  const previous = readJson(recordPath);
  const repo = resolved(paths.repo);
  if (!enabled && previous.repo !== repo)
    return;
  if (present(recordPath) && previous.repo !== repo) {
    throw new Error("Automatic updates are already configured for another Agentkit installation.");
  }
  const job = updateJob(paths);
  const preload = join33(paths.state, "update-environment.cjs");
  const launcher = join33(paths.state, "update-launcher.cjs");
  const entry2 = join33(repo, "hooks", "runtime", "install.mjs");
  const archive2 = enabled && isArchiveInstall(repo);
  if (archive2 && (within(resolved(paths.state), repo) || within(resolved(paths.state), archiveBackup(repo)))) {
    throw new Error("Agentkit archive update state must be outside the installation");
  }
  const node = stableNode();
  const kiroAgents = process.env.KIRO_AGENT_CONFIG_DIR;
  const environment = {
    PATH: searchPath({ executable: node }),
    CODEX_HOME: paths.tools.codex,
    CLAUDE_CONFIG_DIR: paths.tools.claude,
    ...profileEnvironment(paths),
    XDG_CONFIG_HOME: paths.config,
    XDG_STATE_HOME: dirname10(paths.state),
    XDG_DATA_HOME: dirname10(paths.data),
    ...paths.kiroCliProfile ? { KIRO_HOME: paths.kiroCliProfile } : {},
    ...kiroAgents !== void 0 ? { KIRO_AGENT_CONFIG_DIR: resolve11(kiroAgents) } : {}
  };
  const target = archive2 ? [launcher] : [entry2, "--run-auto-update"];
  const program = platform === "win32" ? [node, "--require", preload, ...target] : [node, ...target];
  const wanted = { repo, enabled: true, platform, time: "04:00", config: {}, environment, program };
  if (enabled && isDeepStrictEqual4(previous, wanted)) {
    const launcherOwned = Array.isArray(previous.program) && previous.program.includes(launcher);
    if (archive2 && launcherOwned) {
      const expected = archiveLauncher(repo, paths.state);
      if (present(launcher) && isLink(launcher))
        throw new Error(`Refusing to rewrite symlinked archive recovery launcher: ${launcher}`);
      if (!present(launcher) || readText(launcher) !== expected)
        files2.writeText(launcher, expected);
    }
    return;
  }
  if (files2.dryRun) {
    console.log(enabled ? "Schedule daily Agentkit updates at 04:00." : "Disable scheduled Agentkit updates.");
    return;
  }
  const previousConfig = previous.environment;
  if (previous.repo === repo && typeof previous.platform === "string") {
    const oldPaths = previousConfig && typeof previousConfig === "object" && "XDG_CONFIG_HOME" in previousConfig && typeof previousConfig.XDG_CONFIG_HOME === "string" ? { ...paths, config: previousConfig.XDG_CONFIG_HOME } : paths;
    files2.writeStateJson(updateRecord, { ...previous, enabled: false });
    unregister(files2, oldPaths, previous.platform, command, job);
    if (previous.platform === "win32" && present(preload))
      files2.removeFile(preload);
    if (Array.isArray(previous.program) && previous.program.includes(launcher) && present(launcher))
      files2.removeFile(launcher);
    files2.removeFile(recordPath);
  }
  if (!enabled)
    return;
  const pendingFiles = [...platform === "win32" ? [preload] : scheduleFiles(paths, platform, job), ...archive2 ? [launcher] : []];
  const occupied = pendingFiles.find(present);
  if (occupied)
    throw new Error(`Refusing to replace an existing scheduler file: ${occupied}`);
  if (platform === "win32")
    files2.writeText(preload, `Object.assign(process.env, ${JSON.stringify(environment)});
`);
  if (archive2)
    files2.writeText(launcher, archiveLauncher(repo, paths.state));
  let registered = false;
  try {
    register2(files2, paths, wanted.platform, wanted.time, wanted.program, environment, command, job);
    registered = true;
    files2.writeStateJson(updateRecord, wanted);
  } catch (error) {
    const cleanup = platform === "win32" && !registered ? [] : [() => unregister(files2, paths, platform, command, job)];
    if (platform === "win32")
      cleanup.push(() => files2.removeFile(preload));
    else
      cleanup.push(() => removeScheduleFiles(files2, paths, platform, job));
    if (platform !== "darwin" && platform !== "win32") {
      cleanup.push(() => command("systemctl", ["--user", "daemon-reload"]));
    }
    if (archive2)
      cleanup.push(() => files2.removeFile(launcher));
    throwRegistrationFailure(error, "Update schedule", cleanup);
  }
  console.log("Scheduled daily Agentkit updates at 04:00.");
}

// .typescript-build/src/installer/updates/writer-lock.mjs
import { existsSync as existsSync17, mkdirSync as mkdirSync9, mkdtempSync as mkdtempSync6, readdirSync as readdirSync9, renameSync as renameSync7, rmSync as rmSync9, rmdirSync as rmdirSync2, unlinkSync as unlinkSync3, writeFileSync as writeFileSync7 } from "node:fs";
import { basename as basename6, join as join34 } from "node:path";
var inheritedLeaseKey = /* @__PURE__ */ Symbol.for("agentkit.writer-lock.inherited-lease");
function processRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = error.code;
    if (code === "ESRCH")
      return false;
    if (code === "EPERM")
      return true;
    throw error;
  }
}
function removeEmptyLock(path3, contended = false) {
  try {
    rmdirSync2(path3);
  } catch (error) {
    const code = error.code;
    if (code === "ENOENT" || code === "ENOTEMPTY" || code === "EEXIST")
      return;
    if (contended && process.platform === "win32" && (code === "EPERM" || code === "EBUSY"))
      return;
    throw error;
  }
}
function installerLeasePreload(path3, nonce, owner) {
  return "data:text/javascript," + encodeURIComponent(`
    import { existsSync, rmSync, writeFileSync } from "node:fs";
    import { join, resolve } from "node:path";
    const path = ${JSON.stringify(path3)};
    const state = resolve(path, "..");
    const owner = join(path, ${JSON.stringify(owner)});
    const child = join(path, process.pid + "-${nonce}");
    if (!existsSync(owner)) throw new Error("Agentkit writer lock owner is missing");
    writeFileSync(child, "", { flag: "wx" });
    const lease = { state, path, owner, child };
    Object.defineProperty(globalThis, Symbol.for("agentkit.writer-lock.inherited-lease"), { value: lease, configurable: true });
    process.on("exit", () => rmSync(child, { force: true }));
  `);
}
function acquireWriterLock(state) {
  mkdirSync9(state, { recursive: true });
  const path3 = join34(state, "update.lock");
  const candidate = mkdtempSync6(join34(state, ".update-lock-"));
  const nonce = basename6(candidate);
  const owner = `${process.pid}-${nonce}`;
  return withCleanup(`update lock candidate at ${candidate}`, () => {
    writeFileSync7(join34(candidate, owner), "");
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        renameSync7(candidate, path3);
        return {
          path: path3,
          release: () => {
            unlinkSync3(join34(path3, owner));
            removeEmptyLock(path3);
          },
          preload: installerLeasePreload(path3, nonce, owner)
        };
      } catch (error) {
        const code = error.code;
        if (code !== "EEXIST" && code !== "ENOTEMPTY" && !(process.platform === "win32" && code === "EPERM"))
          throw error;
      }
      let previous;
      try {
        previous = readdirSync9(path3);
      } catch (error) {
        if (error.code !== "ENOENT")
          throw error;
        continue;
      }
      if (previous.some((marker5) => {
        const pid = /^(\d+)-\.update-lock-[a-zA-Z0-9]+$/.exec(marker5)?.[1];
        return !pid || Number(pid) < 1 || processRunning(Number(pid));
      }))
        return void 0;
      for (const marker5 of previous)
        rmSync9(join34(path3, marker5), { force: true });
      removeEmptyLock(path3, true);
    }
    return void 0;
  }, () => rmSync9(candidate, { recursive: true, force: true }));
}
function shippedLeasePreload(lock, nonce, owner) {
  return "data:text/javascript," + encodeURIComponent(`
    import { existsSync, rmSync, writeFileSync } from "node:fs";
    import { join } from "node:path";
    const lock = ${JSON.stringify(lock)};
    const child = join(lock, process.pid + "-" + ${JSON.stringify(nonce)});
    writeFileSync(child, "", { flag: "wx" });
    process.on("exit", () => rmSync(child, { force: true }));
    if (!existsSync(join(lock, ${JSON.stringify(owner)}))) {
      throw new Error("Agentkit update lock was released before the installer started");
    }
  `);
}
function hasShippedLease(path3) {
  if (!process.argv.includes("--refresh-native") || process.ppid <= 1)
    return false;
  const imports = process.execArgv.filter((arg, index) => process.execArgv[index - 1] === "--import" && arg.startsWith("data:text/javascript,"));
  if (imports.length === 0)
    return false;
  let markers;
  try {
    markers = readdirSync9(path3, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT")
      return false;
    throw error;
  }
  const names3 = new Set(markers.filter((marker5) => marker5.isFile()).map((marker5) => marker5.name));
  const prefix2 = `${process.ppid}-`;
  for (const owner of names3) {
    if (!owner.startsWith(prefix2))
      continue;
    const nonce = owner.slice(prefix2.length);
    if (!/^\.update-lock-[a-zA-Z0-9]+$/.test(nonce) || !names3.has(`${process.pid}-${nonce}`))
      continue;
    if (imports.includes(shippedLeasePreload(path3, nonce, owner)))
      return processRunning(process.ppid);
  }
  return false;
}
function joinWriterLock(state) {
  const path3 = join34(state, "update.lock");
  const lease = globalThis[inheritedLeaseKey];
  const valid = lease ? lease.state === state && lease.path === path3 && existsSync17(lease.owner) && existsSync17(lease.child) : hasShippedLease(path3);
  return valid ? { path: path3, release: () => void 0 } : void 0;
}

// .typescript-build/src/installer/updates/control-releases.mjs
var cacheFile = "control-release-cache.json";
var policyFile = "control-release-policy.json";
var checkPeriod = 60 * 60 * 1e3;
var maxNotesLength = 1e5;
var maxResponse = 2 * 1024 * 1024;
var releaseApi = "https://api.github.com/repos/VladButacu/agentkit/releases";
var knownScopes = /* @__PURE__ */ new Set(["core", "feature:vault", "feature:obsidian", "feature:desloppify", ...tools.map((tool) => `tool:${tool}`)]);
var inflight = /* @__PURE__ */ new Map();
function readControlRecord(file2) {
  const stat3 = lstatSync12(file2, { throwIfNoEntry: false });
  if (!stat3?.isFile() || stat3.size > maxResponse)
    return {};
  try {
    const data = JSON.parse(readFileSync6(file2, "utf8"));
    return isRecord(data) ? data : {};
  } catch (error) {
    if (error instanceof SyntaxError)
      return {};
    throw error;
  }
}
function readCache(state) {
  const value = readControlRecord(join35(state, cacheFile));
  return {
    checkedAt: typeof value.checkedAt === "number" && Number.isFinite(value.checkedAt) ? value.checkedAt : null,
    attemptedAt: typeof value.attemptedAt === "number" && Number.isFinite(value.attemptedAt) ? value.attemptedAt : 0,
    error: typeof value.error === "string" ? value.error : null,
    releases: Array.isArray(value.releases) ? value.releases.flatMap((item) => isRecord(item) && typeof item.version === "string" && version(item.version) && typeof item.markdown === "string" ? [{ version: item.version, markdown: item.markdown.slice(0, maxNotesLength) }] : []) : []
  };
}
function controlInstalledVersion(repo) {
  const manifest = readControlRecord(join35(repo, ".codex-plugin", "plugin.json"));
  return manifest.name === "agentkit" && typeof manifest.version === "string" && version(manifest.version) ? manifest.version : null;
}
function controlPaths(context) {
  return { ...installPaths(context.repo), state: context.state };
}
function getControlReleasePolicy(context) {
  if (updateScheduleEnabled(controlPaths(context)))
    return "automatic";
  const { policy } = readControlRecord(join35(context.state, policyFile));
  return policy === "manual" ? "manual" : "check";
}
var scopeMarker = /^<!-- agentkit-scope: (.*?) -->[ \t]*$/gm;
function noteScopes(text) {
  return text.split(",").map((value) => value.trim());
}
function validReleaseNotesScope(markdown) {
  const starts = [...markdown.matchAll(/^<!-- agentkit-scope(?:\s|:)/gm)];
  const markers = [...markdown.matchAll(scopeMarker)];
  return starts.length === markers.length && markers.every((marker5) => noteScopes(marker5[1]).every((scope) => knownScopes.has(scope)));
}
function selectReleaseNotes(markdown, scopes) {
  const matches = [...markdown.matchAll(scopeMarker)];
  if (!matches.length || !validReleaseNotesScope(markdown))
    return markdown;
  return [
    markdown.slice(0, matches[0].index),
    ...matches.map((match, index) => {
      const applies = noteScopes(match[1]).some((value) => value === "core" || scopes.has(value));
      return applies ? markdown.slice(match.index + match[0].length, matches[index + 1]?.index ?? markdown.length) : "";
    })
  ].map((block3) => block3.trim()).filter(Boolean).join("\n\n");
}
function newer2(candidate, current) {
  return compareVersions(version(candidate), version(current)) > 0;
}
function readControlReleases(context, scopes) {
  const cache = readCache(context.state);
  const installed = controlInstalledVersion(context.repo);
  const releases2 = installed ? cache.releases.filter((release) => newer2(release.version, installed)) : [];
  const latest = releases2[0]?.version ?? null;
  return {
    installed,
    latest,
    policy: getControlReleasePolicy(context),
    checkedAt: cache.checkedAt,
    error: cache.error,
    releases: scopes ? releases2.map((release) => ({ ...release, markdown: selectReleaseNotes(release.markdown, scopes) })) : releases2
  };
}
async function releasePage(response) {
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("GitHub release information is unavailable.");
  }
  const stream = response.body?.getReader();
  if (!stream)
    throw new Error("Release information is empty.");
  const output = [];
  let size = 0;
  try {
    for (; ; ) {
      const entry2 = await stream.read();
      if (entry2.done)
        break;
      size += entry2.value.length;
      if (size > maxResponse) {
        await stream.cancel();
        throw new Error("Release information exceeded its size limit.");
      }
      output.push(entry2.value);
    }
  } finally {
    stream.releaseLock();
  }
  const value = JSON.parse(Buffer.concat(output).toString());
  if (!Array.isArray(value))
    throw new Error("Release information is invalid.");
  return value;
}
async function loadNotes(installed, fetcher) {
  const notes = /* @__PURE__ */ new Map();
  const signal = AbortSignal.timeout(15e3);
  for (let page = 1; page <= 10; page++) {
    const entries = await releasePage(await fetcher(`${releaseApi}?per_page=20&page=${page}`, {
      redirect: "error",
      signal,
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Agentkit" }
    }));
    let reachedInstalled = false;
    for (const raw of entries) {
      if (!isRecord(raw) || raw.immutable !== true || raw.draft !== false || raw.prerelease !== false || typeof raw.tag_name !== "string" || !raw.tag_name.startsWith("v"))
        continue;
      const number = raw.tag_name.slice(1);
      if (!version(number))
        continue;
      if (!newer2(number, installed)) {
        reachedInstalled = true;
        continue;
      }
      const markdown = typeof raw.body === "string" ? raw.body.slice(0, maxNotesLength) : "";
      notes.set(number, { version: number, markdown });
    }
    if (entries.length < 20 || reachedInstalled) {
      const releases2 = [...notes.values()].sort((left, right) => compareVersions(version(right.version), version(left.version)));
      if (Buffer.byteLength(JSON.stringify(releases2)) + 1024 > maxResponse) {
        throw new Error("Release history exceeded its cache limit.");
      }
      return releases2;
    }
  }
  throw new Error("Release information exceeded the supported history window.");
}
function checkControlReleases(context, { fetcher = fetch, now = Date.now(), force = false } = {}) {
  const current = inflight.get(context.state);
  if (current)
    return current;
  const cache = readCache(context.state);
  const installed = controlInstalledVersion(context.repo);
  if (!installed || !force && cache.attemptedAt > 0 && now - cache.attemptedAt < checkPeriod) {
    return Promise.resolve(readControlReleases(context));
  }
  const request = (async () => {
    try {
      const releases2 = await loadNotes(installed, fetcher);
      const next = readCache(context.state);
      writeControlRecord(join35(context.state, cacheFile), { ...next, releases: releases2, checkedAt: now, attemptedAt: now, error: null });
    } catch {
      const next = readCache(context.state);
      writeControlRecord(join35(context.state, cacheFile), {
        ...next,
        attemptedAt: now,
        error: "Release information is unavailable. Showing the last successful check."
      });
    }
    return readControlReleases(context);
  })().finally(() => inflight.delete(context.state));
  inflight.set(context.state, request);
  return request;
}

// .typescript-build/src/installer/updates/control-update-jobs.mjs
var uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
var jobFile = "control-release-update.json";
var lifetime = 2 * 60 * 1e3;
var plans = /* @__PURE__ */ new Map();
var names2 = {
  codex: "Codex",
  claude: "Claude Code",
  cursor: "Cursor",
  crew: "Kiro Crew",
  "kiro-cli": "Kiro CLI",
  "kiro-ide": "Kiro IDE",
  kilo: "Kilo",
  opencode: "OpenCode",
  vibe: "Vibe",
  freehand: "Freehand",
  pi: "Pi"
};
function enrolledTools(context) {
  return readInstallationInventory(context).tools.filter((tool) => tool.enrolled);
}
function controlUpdateBaseline(context) {
  const projection = enrolledTools(context).map((tool) => [tool.id, tool.delivery, tool.version, tool.features]);
  return createHash7("sha256").update(JSON.stringify([controlInstalledVersion(context.repo), projection])).digest("hex");
}
function readControlUpdateJob(context, id) {
  const data = readControlRecord(join36(context.state, jobFile));
  if (data.repo !== context.repo || typeof data.id !== "string" || !uuid.test(data.id) || id !== void 0 && data.id !== id || typeof data.version !== "string" || !version(data.version) || typeof data.installed !== "string" || !version(data.installed) || typeof data.baseline !== "string" || !/^[a-f0-9]{64}$/.test(data.baseline) || !Array.isArray(data.tools) || !data.tools.every(isTool) || typeof data.updatedAt !== "number" || data.status !== "queued" && data.status !== "running" && data.status !== "done" && data.status !== "failed")
    return;
  const job = {
    id: data.id,
    version: data.version,
    installed: data.installed,
    baseline: data.baseline,
    status: data.status,
    tools: data.tools,
    updatedAt: data.updatedAt
  };
  if (typeof data.message === "string")
    job.message = data.message;
  if (data.background === true)
    job.background = true;
  if (typeof data.pid === "number" && Number.isSafeInteger(data.pid) && data.pid > 0)
    job.pid = data.pid;
  if (Array.isArray(data.results))
    job.results = data.results.flatMap((result) => isRecord(result) && isTool(result.id) && typeof result.state === "string" && (typeof result.version === "string" || result.version === null) && (typeof result.observed === "string" || result.observed === null) ? [{ id: result.id, name: names2[result.id], state: result.state, version: result.version, observed: result.observed }] : []);
  if (job.status === "queued" && Date.now() - job.updatedAt > lifetime) {
    return { ...job, status: "failed", message: "The update worker did not start. Review the release to retry." };
  }
  if (job.status === "running" && job.pid) {
    try {
      process.kill(job.pid, 0);
    } catch (error) {
      if (error.code === "ESRCH") {
        return { ...job, status: "failed", message: "The update worker stopped. Review the release or reopen the launcher to repair Control." };
      }
    }
  }
  return job;
}
function writeControlUpdateJob(context, job) {
  writeControlRecord(join36(context.state, jobFile), { ...job, repo: context.repo });
}
function createControlUpdatePlan(context, target) {
  const release = readControlReleases(context);
  const recent = readControlUpdateJob(context);
  const retry = recent?.status === "failed" && recent.version === target && release.installed === target;
  if (!release.installed || !retry && target !== release.latest)
    throw new Error("The requested Agentkit release is not available.");
  const now = Date.now();
  for (const [id, plan2] of plans)
    if (plan2.expiresAt <= now)
      plans.delete(id);
  if (plans.size >= 32)
    throw new Error("Too many pending release reviews. Try again shortly.");
  const plan = {
    id: randomUUID2(),
    version: target,
    tools: enrolledTools(context).map((tool) => ({ id: tool.id, name: names2[tool.id], version: tool.version?.value ?? null })),
    warnings: [
      "Agentkit preserves your per-tool choices. Independently installed plugins stay under their host's control.",
      "Control restarts and verifies the installation. Reopen Agentkit Control from its shortcut if your session expires."
    ]
  };
  plans.set(plan.id, { ...plan, expiresAt: now + lifetime, context, installed: release.installed, baseline: controlUpdateBaseline(context) });
  return plan;
}
function acceptControlUpdatePlan(context, id, background = false) {
  const plan = plans.get(id);
  if (!plan || plan.context.repo !== context.repo || plan.context.state !== context.state || plan.expiresAt <= Date.now()) {
    throw new Error("That release review is no longer valid. Review the update again.");
  }
  const lock = acquireWriterLock(context.state);
  if (!lock)
    throw new Error("An Agentkit change is already running.");
  try {
    const current = readControlUpdateJob(context);
    if (current?.status === "queued" || current?.status === "running")
      throw new Error("An Agentkit update is already running.");
    const latest = readControlReleases(context).latest;
    const retry = current?.status === "failed" && current.version === plan.version && plan.installed === plan.version;
    if (plan.baseline !== controlUpdateBaseline(context) || !retry && plan.version !== latest) {
      throw new Error("Agentkit changed after the review. Review the update again.");
    }
    const job = {
      id,
      version: plan.version,
      installed: plan.installed,
      baseline: plan.baseline,
      tools: plan.tools.map((tool) => tool.id),
      status: "queued",
      updatedAt: Date.now(),
      ...background ? { background } : {}
    };
    writeControlUpdateJob(context, job);
    plans.delete(id);
    return job;
  } finally {
    lock.release();
  }
}
function failQueuedJob(context, id) {
  const job = readControlUpdateJob(context, id);
  if (job?.status === "queued")
    writeControlUpdateJob(context, {
      ...job,
      status: "failed",
      updatedAt: Date.now(),
      message: "The Control update worker could not start."
    });
}
function startControlUpdateJob(context, job) {
  try {
    const source = join36(context.repo, "hooks", "runtime", "control-update.mjs");
    if (!lstatSync13(source, { throwIfNoEntry: false })?.isFile() || realpathSync7(source) !== source) {
      throw new Error("The Control update worker is unavailable. Repair Agentkit Control first.");
    }
    const state = realpathSync7(context.state);
    const fromRepo = relative3(context.repo, state);
    if (!isAbsolute6(fromRepo) && fromRepo !== ".." && !fromRepo.startsWith(".." + sep5)) {
      throw new Error("The Control update state must be outside the installation.");
    }
    const root = join36(state, "control-update-worker");
    mkdirSync10(root, { recursive: true, mode: 448 });
    if (realpathSync7(root) !== root)
      throw new Error("The Control worker directory is not a real directory.");
    const directory = mkdtempSync7(join36(root, "job-"));
    const worker = join36(directory, "worker.mjs");
    try {
      copyFileSync2(source, worker);
      const paths = { ...installPaths(context.repo), state };
      writeControlRecord(join36(directory, "environment.json"), {
        XDG_STATE_HOME: dirname11(state),
        XDG_CONFIG_HOME: paths.config,
        XDG_DATA_HOME: dirname11(paths.data),
        CODEX_HOME: paths.tools.codex,
        CLAUDE_CONFIG_DIR: paths.tools.claude,
        ...profileEnvironment(paths),
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        ...paths.kiroCliProfile ? { KIRO_HOME: paths.kiroCliProfile } : {},
        ...process.env.KIRO_AGENT_CONFIG_DIR ? { KIRO_AGENT_CONFIG_DIR: resolve12(process.env.KIRO_AGENT_CONFIG_DIR) } : {}
      });
      dispatchControlWorker(paths, "update", [worker, context.repo, state, job.id], { id: job.id, onError: () => {
        try {
          failQueuedJob(context, job.id);
          rmSync10(directory, { force: true, recursive: true });
        } catch {
        }
      } });
    } catch (error) {
      rmSync10(directory, { force: true, recursive: true });
      throw error;
    }
  } catch (error) {
    failQueuedJob(context, job.id);
    throw error;
  }
}
var scheduled = {
  running: async (context) => Boolean((await controlServiceAction("status", {
    ...installPaths(context.repo),
    state: context.state
  }))?.running),
  check: checkControlReleases,
  launch: startControlUpdateJob
};
async function queueScheduledControlUpdate(source, operations = scheduled) {
  const worker = join36(source.repo, "hooks", "runtime", "control-update.mjs");
  if (!lstatSync13(worker, { throwIfNoEntry: false })?.isFile())
    return false;
  const context = { ...source, repo: realpathSync7(source.repo) };
  if (!await operations.running(context))
    return false;
  const previous = readControlUpdateJob(context);
  if (previous?.status === "queued" || previous?.status === "running")
    return true;
  const release = await operations.check(context);
  if (release.error)
    throw new Error(release.error);
  const retry = previous?.status === "failed" && previous.version === release.installed;
  const target = retry ? previous.version : release.latest;
  if (!target)
    return true;
  const review = createControlUpdatePlan(context, target);
  operations.launch(context, acceptControlUpdatePlan(context, review.id, true));
  return true;
}

// .typescript-build/src/installer/updates/notice.mjs
import { join as join37 } from "node:path";
var checkPeriod2 = 24 * 3600;
function checkForUpdate(repo) {
  const checkout2 = verifiedGitDirectoryArgs(repo);
  run("git", [...checkout2, "fetch", "-q", "--tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
  const current = exactCheckoutTag(checkout2);
  const latest = latestPublishedRelease(checkout2)?.tag;
  return latest && current !== latest && !isGitAncestor(checkout2, latest, "HEAD", "Git ancestry check failed") ? `agentkit ${latest} available (running ${current ?? "an unreleased tree"}). Run: node ${shellQuote2(join37(repo, "hooks", "runtime", "install.mjs"))} --update` : "";
}

// .typescript-build/src/installer/updates/update.mjs
import { spawnSync as spawnSync3 } from "node:child_process";
import { createHash as createHash8 } from "node:crypto";
import { lstatSync as lstatSync14, mkdirSync as mkdirSync11, mkdtempSync as mkdtempSync8, readFileSync as readFileSync7, realpathSync as realpathSync8, renameSync as renameSync8, rmSync as rmSync11, writeFileSync as writeFileSync8 } from "node:fs";
import { tmpdir as tmpdir3 } from "node:os";
import { dirname as dirname12, join as join38 } from "node:path";

// .typescript-build/src/installer/updates/runtime-manifest.mjs
var installerDependencyManifest = "hooks/runtime/install-dependencies.json";
var packageModule = /^(?:[A-Za-z0-9_-]+\.)?[A-Za-z0-9_-]+(?:\/[A-Za-z0-9._-]+)*\.(?:mjs|js|cjs)$/;
function parseInstallerDependencies(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    throw new Error("Invalid installer runtime dependency manifest", { cause });
  }
  if (!Array.isArray(value) || !value.every((file2) => typeof file2 === "string" && packageModule.test(file2) && !file2.split("/").some((part) => part === "." || part === ".."))) {
    throw new Error("Invalid installer runtime dependency manifest");
  }
  if (new Set(value).size !== value.length)
    throw new Error("Invalid installer runtime dependency manifest");
  return value;
}

// .typescript-build/src/installer/updates/update.mjs
var entry = "hooks/runtime/install.mjs";
function supportsNode(required) {
  const target = version(required);
  const current = version(process.versions.node);
  return !!target && !!current && current[0] === target[0] && compareVersions(current, target) >= 0;
}
function tagFile(checkout2, tag, file2) {
  const paths = run("git", [...checkout2, "--literal-pathspecs", "ls-tree", "-r", "--name-only", tag, "--", file2]);
  if (!paths.split(/\r?\n/).includes(file2))
    return void 0;
  return run("git", [...checkout2, "show", `${tag}:${file2}`]);
}
function checkAutomaticInstaller(tag, installer, required, dependencies) {
  const stage = mkdtempSync8(join38(realpathSync8(tmpdir3()), "agentkit-upgrade-check-"));
  withCleanup(`automatic installer check at ${stage}`, () => {
    const stagedEntry = join38(stage, entry);
    mkdirSync11(dirname12(stagedEntry), { recursive: true });
    writeFileSync8(stagedEntry, installer);
    for (const { file: file2, contents } of dependencies) {
      const target = join38(stage, file2);
      mkdirSync11(dirname12(target), { recursive: true });
      writeFileSync8(target, contents);
    }
    writeFileSync8(join38(stage, ".node-version"), required + "\n");
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    const check = spawnSync3(process.execPath, [
      "--permission",
      `--allow-fs-read=${stage}`,
      stagedEntry,
      "--help"
    ], { cwd: stage, env, encoding: "utf8", timeout: 3e4, windowsHide: true });
    if (check.error || check.status !== 0) {
      throw new Error(`${tag} installer could not start: ${check.error?.message ?? check.stderr.trim()}`);
    }
    const options2 = /^Options: (.*)$/m.exec(check.stdout)?.[1]?.trim().split(/\s+/) ?? [];
    for (const flag of ["--refresh-native", "--run-auto-update"]) {
      if (!options2.includes(flag))
        throw new Error(`${tag} installer does not support ${flag}`);
    }
  }, () => rmSync11(stage, { recursive: true, force: true }));
}
function releaseInstallerDependencies(git, commit) {
  const manifest = tagFile(git, commit, installerDependencyManifest);
  if (!manifest)
    throw new Error(`Missing installer runtime dependency manifest for ${commit}`);
  return parseInstallerDependencies(manifest).map((file2) => {
    const contents = tagFile(git, commit, file2);
    if (contents === void 0)
      throw new Error(`Missing installer runtime dependency ${file2} for ${commit}`);
    return { file: file2, contents };
  });
}
function prepareRelease(git, tag, commit, automatic) {
  const installer = tagFile(git, commit, entry);
  const native = installer !== void 0;
  const canRefresh = /"refresh-native"\s*:/.test(installer ?? "");
  if (installer !== void 0) {
    const required = tagFile(git, commit, ".node-version");
    if (!required || !version(required))
      throw new Error(`Missing or invalid Node.js requirement for ${tag}`);
    if (!supportsNode(required))
      throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
    if (automatic)
      checkAutomaticInstaller(tag, installer, required, releaseInstallerDependencies(git, commit));
  } else if (automatic) {
    throw new Error(`${tag} does not include the Node.js installer`);
  }
  if (automatic)
    requireCleanCheckout(git);
  return { native, canRefresh };
}
function installRelease(repo, git, tag, commit, options2, lock, plan = prepareRelease(git, tag, commit, options2.automatic)) {
  const { native, canRefresh } = plan;
  run("git", [...git, "checkout", "--no-overwrite-ignore", "--detach", commit]);
  const args2 = native && lock ? ["--import", lock.preload] : [];
  args2.push(join38(repo, native ? entry : "install.sh"));
  if (native && options2.tools?.length)
    args2.push("--tools", options2.tools.join(","));
  if (options2.automatic || canRefresh)
    args2.push("--refresh-native");
  const result = spawnSync3(native ? process.execPath : "sh", args2, {
    ...options2.environment ? { env: options2.environment } : {},
    cwd: repo,
    stdio: options2.automatic ? ["ignore", "inherit", "inherit"] : "inherit",
    windowsHide: true
  });
  if (result.error)
    throw result.error;
  return result.status ?? 1;
}
function requireCleanCheckout(git) {
  if (run("git", [...git, "rev-parse", "--abbrev-ref", "HEAD"]) !== "HEAD") {
    throw new Error("Automatic updates require a detached Agentkit release checkout");
  }
  if (run("git", [...git, "status", "--porcelain", "--untracked-files=all"])) {
    throw new Error("Automatic update skipped because the Agentkit checkout has uncommitted changes");
  }
}
function requireAutomaticCheckout(repo) {
  const git = verifiedGitDirectoryArgs(repo);
  requireCleanCheckout(git);
  const tags = run("git", [...git, "tag", "--points-at", "HEAD"]);
  if (!/^v\d+\.\d+\.\d+$/m.test(tags)) {
    throw new Error("Automatic updates require a checkout pinned to a stable Agentkit release tag");
  }
}
function readPending(path3, repo) {
  const info = lstatSync14(path3, { throwIfNoEntry: false });
  if (!info)
    return void 0;
  if (!info.isFile() || info.isSymbolicLink())
    throw new Error(`Invalid pending Agentkit update record: ${path3}`);
  const text = readFileSync7(path3, "utf8");
  let value;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    const commit = text.trim();
    if (/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(commit))
      return { version: 0, repo, commit };
    throw new Error(`Invalid pending Agentkit update record: ${path3}`, { cause });
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`Invalid pending Agentkit update record: ${path3}`);
  const record2 = value;
  if (record2.version !== 1 || record2.repo !== repo || typeof record2.commit !== "string" || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(record2.commit) || !validToolSelection(record2.tools)) {
    throw new Error(`Pending Agentkit update record does not match this installation: ${path3}`);
  }
  return { version: 1, repo, commit: record2.commit, tools: record2.tools };
}
function writePending(path3, record2) {
  const folder = mkdtempSync8(join38(dirname12(path3), ".pending-update-"));
  withCleanup(`pending update publication at ${path3}`, () => {
    const pending = join38(folder, "record.json");
    writeFileSync8(pending, JSON.stringify(record2) + "\n", { flag: "wx", mode: 384 });
    renameSync8(pending, path3);
  }, () => rmSync11(folder, { recursive: true, force: true }));
}
async function installWithPendingUpdate(path3, record2, install2, afterRefresh) {
  if (path3 && record2)
    writePending(path3, record2);
  const status = install2();
  if (status === 0) {
    await afterRefresh?.();
    if (path3 && record2)
      rmSync11(path3, { force: true });
  }
  return status;
}
function pendingPath(state, gitDirectory) {
  return join38(state, `pending-update-${createHash8("sha256").update(gitDirectory).digest("hex")}`);
}
async function automaticUpdate(repo, git, state, lock, tools2, environment, reviewed) {
  const head = run("git", [...git, "rev-parse", "HEAD"]);
  const releases2 = publishedReleases(git);
  const current = releases2.find(({ commit }) => commit === head);
  if (!current)
    throw new Error("Automatic updates require a checkout pinned to a published Agentkit release");
  const latest = latestPublishedRelease(git, reviewed ? releases2.filter((release) => release.tag === `v${reviewed.version}`) : releases2);
  if (!latest)
    throw new Error(reviewed ? "The reviewed release is no longer published." : "No published Agentkit release found on origin/main");
  const pending = pendingPath(state, git[1]);
  const existing = readPending(pending, realpathSync8(repo));
  const legacyRetry = existing?.version === 0 && existing.commit === head;
  const pendingRelease = existing?.version === 1 ? releases2.find(({ commit }) => commit === existing.commit) : void 0;
  if (existing?.version === 1 && !pendingRelease)
    throw new Error("Pending Agentkit update release is no longer published");
  if (reviewed && pendingRelease && pendingRelease.tag !== latest.tag) {
    throw new Error("Finish the pending Agentkit update before selecting another release.");
  }
  const newer3 = compareVersions(latest.version, current.version) > 0;
  if (!newer3 && existing?.version !== 1 && !legacyRetry)
    return 0;
  const target = pendingRelease ?? (legacyRetry ? current : latest);
  const selectedTools = existing?.version === 1 ? existing.tools : [...tools2];
  if ((!reviewed || selectedTools.length > 0) && !validToolSelection(selectedTools)) {
    throw new Error("Automatic update requires valid saved Agentkit host selections");
  }
  const releaseOptions = { automatic: true, tools: selectedTools, environment };
  const plan = prepareRelease(git, target.tag, target.commit, releaseOptions.automatic);
  await reviewed?.beforeApply();
  if (reviewed && !selectedTools.length) {
    run("git", [...git, "checkout", "--no-overwrite-ignore", "--detach", target.commit]);
    await reviewed.afterRefresh();
    return 0;
  }
  return installWithPendingUpdate(pending, { version: 1, repo: realpathSync8(repo), commit: target.commit, tools: [...selectedTools] }, () => installRelease(repo, git, target.tag, target.commit, releaseOptions, lock, plan), reviewed?.afterRefresh);
}
async function update(repo, options2 = {}) {
  const { automatic, state, tools: tools2 } = options2;
  const environment = options2.profiles ? { ...process.env, ...options2.profiles } : void 0;
  if (automatic && !state)
    throw new Error("Automatic updates require installer state");
  if (options2.reviewed && (!automatic || !version(options2.reviewed.version)))
    throw new Error("Invalid reviewed Agentkit update.");
  const lock = state ? acquireWriterLock(state) : void 0;
  if (state && !lock) {
    if (options2.reviewed)
      throw new Error("An Agentkit change is already running.");
    console.log("An Agentkit update is already running");
    return 0;
  }
  const automaticContext = automatic ? { state, lock } : void 0;
  let updateFailure;
  const rememberStatus = (status) => {
    if (status !== 0)
      updateFailure = new Error(`Agentkit update command exited with status ${status}`);
    return status;
  };
  try {
    const selectedTools = automaticContext ? options2.loadTools() ?? tools2 ?? [] : tools2 ?? [];
    if (options2.archive || isArchiveInstall(repo)) {
      if (!state || !lock)
        throw new Error("Agentkit archive updates require installer state");
      return rememberStatus(await updateArchive(repo, state, {
        ...options2.archiveSource ? { source: options2.archiveSource } : {},
        ...selectedTools.length ? { tools: selectedTools } : {},
        ...automaticContext && !options2.reviewed ? { requireTools: true } : {},
        ...options2.reviewed ? {
          target: options2.reviewed.version,
          beforeApply: options2.reviewed.beforeApply,
          afterRefresh: options2.reviewed.afterRefresh
        } : {},
        validate(folder, tag) {
          const required = readFileSync7(join38(folder, ".node-version"), "utf8").trim();
          if (!supportsNode(required))
            throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
          const manifest = readFileSync7(join38(folder, installerDependencyManifest), "utf8");
          const dependencies = parseInstallerDependencies(manifest).map((file2) => ({
            file: file2,
            contents: readFileSync7(join38(folder, file2), "utf8")
          }));
          checkAutomaticInstaller(tag, readFileSync7(join38(folder, entry), "utf8"), required, dependencies);
        },
        refresh(savedTools) {
          const refreshTools2 = savedTools ?? selectedTools;
          if (options2.reviewed && refreshTools2.length === 0)
            return 0;
          if (automaticContext && !validToolSelection(refreshTools2)) {
            throw new Error("Automatic updates require valid saved Agentkit host selections");
          }
          const args2 = ["--import", lock.preload, join38(repo, entry), "--refresh-native"];
          if (refreshTools2.length)
            args2.push("--tools", refreshTools2.join(","));
          const result = spawnSync3(process.execPath, args2, {
            ...environment ? { env: environment } : {},
            cwd: repo,
            stdio: automatic ? ["ignore", "inherit", "inherit"] : "inherit",
            windowsHide: true
          });
          if (result.error)
            throw result.error;
          return result.status ?? 1;
        }
      }));
    }
    const git = verifiedGitDirectoryArgs(repo);
    if (automatic)
      requireCleanCheckout(git);
    run("git", [...git, "fetch", "--tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
    if (automaticContext)
      return rememberStatus(await automaticUpdate(repo, git, automaticContext.state, automaticContext.lock, selectedTools, environment, options2.reviewed));
    const published = publishedReleases(git);
    const latest = latestPublishedRelease(git, published);
    const pending = state ? pendingPath(state, realpathSync8(repo)) : void 0;
    const existing = pending ? readPending(pending, realpathSync8(repo)) : void 0;
    const target = existing?.version === 1 ? published.find(({ commit }) => commit === existing.commit) : latest;
    if (!target && !existing)
      throw new Error("No published stable Agentkit release found on origin/main");
    if (!target)
      throw new Error("Pending Agentkit update release is no longer published");
    const refreshTools = existing?.version === 1 ? existing.tools : tools2 ?? [];
    const plan = prepareRelease(git, target.tag, target.commit, false);
    const shouldJournal = Boolean(pending && (existing?.version === 1 || plan.canRefresh && validToolSelection(refreshTools)));
    const status = await installWithPendingUpdate(shouldJournal ? pending : void 0, shouldJournal ? { version: 1, repo: realpathSync8(repo), commit: target.commit, tools: [...refreshTools] } : void 0, () => installRelease(repo, git, target.tag, target.commit, { automatic: false, tools: refreshTools, environment }, lock, plan));
    return rememberStatus(status);
  } catch (error) {
    updateFailure = error;
    throw error;
  } finally {
    try {
      lock?.release();
    } catch (cleanupError) {
      const message = `Could not release Agentkit update lock at ${lock?.path ?? "the update lock"}`;
      if (updateFailure !== void 0)
        throw new AggregateError([updateFailure, cleanupError], message);
      throw new Error(message, { cause: cleanupError });
    }
  }
}

// .typescript-build/src/installer/vault-wiring.mjs
import { existsSync as existsSync18, lstatSync as lstatSync15 } from "node:fs";
import { basename as basename7, isAbsolute as isAbsolute7, join as join39, relative as relative4, resolve as resolve13, sep as sep6 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual5 } from "node:util";
function removeVaultHooks(files2, paths) {
  const legacy = join39(paths.data, "hooks");
  const scripts = ["features", "plugins"].map((root) => join39(paths.repo, root, "obsidian", "scripts", "vault_hook.py"));
  const markers = [legacy, ...scripts].map((path3) => JSON.stringify(path3).slice(1, -1));
  const isOurs = (entry2) => {
    const value = JSON.stringify(entry2);
    return markers.some((marker5) => value.includes(marker5));
  };
  const legacyFiles = /* @__PURE__ */ new Set();
  const retainedFiles = /* @__PURE__ */ new Set();
  const collectLegacyFiles = (value, destination) => {
    if (typeof value === "string") {
      const quoted = [...value.matchAll(/["']([^"']+)["']/g)].map((match) => match[1]);
      const candidates = quoted.length ? quoted : [value, ...value.split(/\s+/)];
      for (const candidate of candidates) {
        const path3 = resolve13(candidate);
        const offset = relative4(legacy, path3);
        if (isAbsolute7(candidate) && offset && offset !== ".." && !offset.startsWith(`..${sep6}`) && basename7(path3).startsWith("vault-")) {
          files2.validateNativePath(path3, legacy);
          destination.add(path3);
        }
      }
    } else if (Array.isArray(value)) {
      value.forEach((child) => collectLegacyFiles(child, destination));
    } else if (isRecord(value)) {
      Object.values(value).forEach((child) => collectLegacyFiles(child, destination));
    }
  };
  const withoutOurs = (hooks2) => {
    if (hooks2 === void 0)
      return {};
    if (!isRecord(hooks2))
      throw new Error("Expected a hook event map.");
    const filtered = Object.fromEntries(Object.entries(hooks2).flatMap(([event, entries]) => {
      if (!Array.isArray(entries))
        throw new Error(`Expected hook entries for ${event}.`);
      const remove = (hook) => {
        if (!isOurs(hook))
          return false;
        collectLegacyFiles(hook, legacyFiles);
        return true;
      };
      const kept = entries.flatMap((entry2) => isRecord(entry2) && Array.isArray(entry2.hooks) ? filterHookGroups([entry2], remove) : remove(entry2) ? [] : [entry2]);
      return kept.length || !entries.length ? [[event, kept]] : [];
    }));
    collectLegacyFiles(filtered, retainedFiles);
    return filtered;
  };
  const claude = join39(paths.tools.claude, "settings.json");
  files2.validateNativePath(claude, paths.tools.claude);
  if (existsSync18(claude)) {
    const settings = readJson(claude);
    const hooks2 = withoutOurs(settings.hooks);
    delete settings.hooks;
    if (Object.keys(hooks2).length)
      settings.hooks = hooks2;
    files2.writeJson(claude, settings, paths.tools.claude);
  }
  for (const [file2, base, hostRoot] of [[join39(paths.tools.codex, "hooks.json"), [], paths.tools.codex], [join39(paths.tools.cursor, "hooks.json"), ["version"], paths.tools.cursor]]) {
    files2.validateNativePath(file2, hostRoot);
    if (!existsSync18(file2))
      continue;
    const data = readJson(file2);
    const hooks2 = withoutOurs(data.hooks);
    if (isDeepStrictEqual5(data.hooks ?? {}, hooks2))
      continue;
    data.hooks = hooks2;
    if (!Object.keys(hooks2).length && Object.keys(data).every((key) => key === "hooks" || base.some((allowed) => allowed === key))) {
      files2.removeFile(file2, hostRoot);
    } else
      files2.writeJson(file2, data, hostRoot);
  }
  const crew = join39(paths.tools.crew, "config.json");
  if (existsSync18(crew)) {
    const settings = readJson(crew);
    if (settings.agent !== void 0 && !isRecord(settings.agent))
      throw new Error(`Expected an agent object: ${crew}`);
    const agent = settings.agent ?? {};
    const hooks2 = withoutOurs(agent.kiro_hooks);
    delete agent.kiro_hooks;
    if (Object.keys(hooks2).length)
      agent.kiro_hooks = hooks2;
    if (Object.keys(agent).length || "agent" in settings)
      settings.agent = agent;
    files2.writeJson(crew, settings);
  }
  const spec = kiroAgentFile(paths);
  const kiroRoot = kiroAgentRoot(paths);
  files2.validateNativePath(spec, kiroRoot);
  if (existsSync18(spec)) {
    const agent = readJson(spec);
    if (agent.name === "agentkit" && isRecord(agent.hooks)) {
      const hooks2 = withoutOurs(agent.hooks);
      if (!isDeepStrictEqual5(agent.hooks, hooks2)) {
        if (Object.keys(hooks2).length)
          agent.hooks = hooks2;
        else
          delete agent.hooks;
        files2.writeJson(spec, agent, kiroRoot);
      }
    }
  }
  for (const file2 of legacyFiles) {
    if (!retainedFiles.has(file2) && lstatSync15(file2, { throwIfNoEntry: false })?.isFile()) {
      files2.validateNativePath(file2, legacy);
      files2.removeFile(file2, legacy);
    }
  }
}

// .typescript-build/src/installer/vault-profile.mjs
import { existsSync as existsSync19, lstatSync as lstatSync17, readFileSync as readFileSync9 } from "node:fs";
import { join as join41 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual6 } from "node:util";

// .typescript-build/src/installer/vault-rollback.mjs
import { createHash as createHash9 } from "node:crypto";
import { chmodSync as chmodSync4, lstatSync as lstatSync16, mkdtempSync as mkdtempSync9, readFileSync as readFileSync8, readdirSync as readdirSync10, renameSync as renameSync9, rmSync as rmSync12, writeFileSync as writeFileSync9 } from "node:fs";
import { dirname as dirname13, join as join40 } from "node:path";
function fileContents(path3) {
  const stat3 = lstatSync16(path3, { throwIfNoEntry: false });
  if (!stat3)
    return;
  if (!stat3.isFile() || stat3.size > 1024 * 1024)
    throw new Error("Vault settings must be a regular file.");
  return { bytes: readFileSync8(path3), mode: stat3.mode & 511 };
}
function vaultProjectionSignature(path3) {
  const hash = createHash9("sha256");
  function visit(entry2) {
    const stat3 = lstatSync16(entry2, { throwIfNoEntry: false });
    if (!stat3)
      return false;
    hash.update(JSON.stringify([entry2, stat3.dev, stat3.ino, stat3.mode, stat3.size, stat3.mtimeMs, stat3.ctimeMs]));
    if (stat3.isDirectory())
      for (const name of readdirSync10(entry2).sort())
        visit(join40(entry2, name));
    return true;
  }
  return visit(path3) ? hash.digest("hex") : void 0;
}
function restoreFile(path3, before) {
  const temporary = mkdtempSync9(join40(dirname13(path3), ".agentkit-vault-"));
  try {
    const staged = join40(temporary, "previous");
    writeFileSync9(staged, before.bytes, { flag: "wx", mode: before.mode });
    chmodSync4(staged, before.mode);
    renameSync9(staged, path3);
  } finally {
    rmSync12(temporary, { recursive: true, force: true });
  }
}
function withVaultRollback(operation) {
  const undo = [];
  const cleanup = [];
  const rollback = {
    recover: (restore) => {
      undo.push(restore);
    },
    write(path3, expected, apply) {
      const before = fileContents(path3);
      if (before?.bytes.equals(Buffer.from(expected)))
        return;
      undo.push(() => {
        const observed = fileContents(path3);
        if (!observed?.bytes.equals(Buffer.from(expected))) {
          if (before ? observed?.bytes.equals(before.bytes) : !observed)
            return;
          throw new Error("Vault settings changed outside Agentkit.");
        }
        if (before)
          restoreFile(path3, before);
        else
          rmSync12(path3);
      });
      apply();
    },
    projection(path3, enabled, apply) {
      const before = vaultProjectionSignature(path3);
      if (enabled) {
        if (before)
          return;
        apply();
        const created = vaultProjectionSignature(path3);
        if (created)
          undo.push(() => {
            if (vaultProjectionSignature(path3) !== created)
              throw new Error("Vault projection changed outside Agentkit.");
            rmSync12(path3, { recursive: true });
          });
        return;
      }
      if (!before)
        return;
      const backup = mkdtempSync9(join40(dirname13(path3), ".agentkit-vault-"));
      const previous = join40(backup, "previous");
      try {
        renameSync9(path3, previous);
      } catch (error) {
        rmSync12(backup, { recursive: true, force: true });
        throw error;
      }
      cleanup.push(() => rmSync12(backup, { recursive: true, force: true }));
      undo.push(() => {
        if (vaultProjectionSignature(path3))
          throw new Error("Vault projection changed outside Agentkit.");
        renameSync9(previous, path3);
        rmSync12(backup, { recursive: true, force: true });
      });
    }
  };
  let result;
  try {
    result = operation(rollback);
  } catch (error) {
    const failures = [];
    for (const step of undo.reverse()) {
      try {
        step();
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (failures.length)
      throw new AggregateError([error, ...failures], "Vault change failed and rollback was incomplete.");
    throw error;
  }
  for (const clean of cleanup)
    clean();
  return result;
}

// .typescript-build/src/installer/vault-profile.mjs
function record(path3) {
  try {
    const stat3 = lstatSync17(path3);
    if (!stat3.isFile() || stat3.isSymbolicLink() || stat3.size > 64 * 1024)
      return {};
    const value = JSON.parse(readFileSync9(path3, "utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function safeJson(path3) {
  const stat3 = lstatSync17(path3, { throwIfNoEntry: false });
  if (!stat3)
    return {};
  if (stat3.isSymbolicLink())
    throw new Error(`Refusing to rewrite symlinked native configuration: ${path3}`);
  if (!stat3.isFile() || stat3.size > 1024 * 1024) {
    throw new Error(`Unsupported Agent settings file: ${path3}`);
  }
  let value;
  try {
    value = JSON.parse(readFileSync9(path3, "utf8"));
  } catch (error) {
    throw new Error(`Could not read Agent settings file: ${path3}`, { cause: error });
  }
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error(`Invalid Agent settings file: ${path3}`);
  return value;
}
function readVaultProfiles(state, selected, legacyFeatures, evidence = {}) {
  const path3 = join41(state, "vault-profiles.json");
  const saved = existsSync19(path3) ? record(path3).tools : void 0;
  const existing = saved !== null && typeof saved === "object" ? saved : {};
  const enabled = legacyFeatures.includes("obsidian");
  const profiles = Object.fromEntries(Object.entries(existing).filter(([tool, value]) => isTool(tool) && typeof value === "boolean"));
  for (const tool of selected)
    if (profiles[tool] === void 0)
      profiles[tool] = evidence[tool] ?? enabled;
  return profiles;
}
function exclusiveVaultProfiles(profiles, selected, preferred) {
  const enabled = Object.keys(profiles).filter(isTool).filter((tool) => profiles[tool] === true);
  const owner = enabled.find((tool) => !selected.has(tool)) ?? (isTool(preferred) && profiles[preferred] ? preferred : enabled[0]);
  const next = { ...profiles };
  for (const tool of selected)
    next[tool] = tool === owner;
  return next;
}
function vaultOwnerConflict(profiles, requested) {
  const owner = Object.keys(profiles).find((tool) => isTool(tool) && tool !== requested && profiles[tool] === true);
  return owner ? `Vault is already enabled in ${owner}. Turn it off there before enabling it here.` : void 0;
}
function vaultEvidence(paths, selected) {
  const evidence = {};
  const source = join41(paths.repo, "features/obsidian/vault");
  for (const tool of selected)
    if (resolved(readTargetSource(join41(paths.tools[tool], "skills", "vault")) ?? "") === resolved(source))
      evidence[tool] = true;
  if (selected.includes("crew")) {
    const crewSkills = safeJson(join41(paths.tools.crew, "config.json")).skills;
    const crewRoots2 = crewSkills !== null && typeof crewSkills === "object" && !Array.isArray(crewSkills) ? crewSkills.extra_paths : void 0;
    if (Array.isArray(crewRoots2) && crewRoots2.some((root) => typeof root === "string" && resolved(root) === resolved(join41(paths.repo, "features/obsidian")))) {
      evidence.crew = true;
    }
  }
  if (selected.includes("claude")) {
    const overrides = safeJson(join41(paths.tools.claude, "settings.json")).skillOverrides;
    if (overrides !== null && typeof overrides === "object" && !Array.isArray(overrides) && overrides.vault === "off")
      evidence.claude = false;
  }
  return evidence;
}
function assertVaultToolRemovalSafe(paths, tool) {
  const schedule = readJson(join41(paths.state, "dream-schedule.json"));
  const runner = isRecord(schedule.config) && typeof schedule.config.runner === "string" ? schedule.config.runner : "none";
  const delivery = readJson(join41(paths.state, "delivery.json")).resolved;
  const enrolled = delivery !== null && typeof delivery === "object" ? Object.keys(delivery).filter(isTool) : [];
  const savedPlugins = readJson(join41(paths.state, "plugins.json")).selected;
  const legacyPlugins = Array.isArray(savedPlugins) ? savedPlugins.filter((value) => typeof value === "string") : [];
  const profiles = readVaultProfiles(paths.state, enrolled, legacyPlugins, vaultEvidence(paths, enrolled));
  if (runner === tool || runner !== "none" && profiles[tool] === true && !Object.entries(profiles).some(([host, enabled]) => host !== tool && enabled)) {
    throw new Error("This removal affects the active Vault dream. Disable Vault and stop or move the dream first.");
  }
}
function saveVaultProfiles(writer, state, profiles) {
  writer.writeStateJson("vault-profiles.json", { version: 1, tools: profiles });
}
var vaultInstruction = "When `AGENTS.local.md` names a knowledge vault, check it with the vault skill's `vault-recall` reference first for questions about past decisions, earlier findings or how something was set up, and before researching from scratch. Use `vault-capture` only when asked to save something.";
function scheduledRunner(paths) {
  const schedule = readJson(join41(paths.state, "dream-schedule.json"));
  if (isRecord(schedule.config) && typeof schedule.config.runner === "string")
    return schedule.config.runner;
  const saved = readJson(join41(paths.state, "dream.json")).runner;
  return typeof saved === "string" && saved ? saved : "none";
}
function reportable(check) {
  try {
    return check();
  } catch (error) {
    throw error instanceof Error ? new ReportableError(error.message) : error;
  }
}
function withVaultInstruction(instructions, paths, profiles) {
  const result = new Map(instructions);
  const directive = vaultInstruction;
  for (const [tool, path3] of [
    ["codex", join41(paths.tools.codex, "AGENTS.md")],
    ["claude", join41(paths.tools.claude, "CLAUDE.md")],
    ["vibe", join41(paths.tools.vibe, "AGENTS.md")],
    ["freehand", join41(paths.tools.freehand, "AGENTS.md")],
    ["pi", join41(paths.tools.pi, "AGENTS.md")]
  ]) {
    if (!profiles[tool] || !result.has(path3))
      continue;
    result.set(path3, `${result.get(path3)}

${directive}`);
  }
  return result;
}
function applyAdditionalVaultChoice(paths, choice) {
  const delivery = readJson(join41(paths.state, "delivery.json")).resolved;
  const enrolled = delivery !== null && typeof delivery === "object" ? Object.keys(delivery).filter(isTool) : [];
  const savedPlugins = readJson(join41(paths.state, "plugins.json")).selected;
  const legacyPlugins = Array.isArray(savedPlugins) ? savedPlugins.filter((value) => typeof value === "string") : [];
  const profiles = readVaultProfiles(paths.state, enrolled, legacyPlugins, vaultEvidence(paths, enrolled));
  const conflict = choice.enabled ? vaultOwnerConflict(profiles, choice.tool) : void 0;
  if (conflict)
    throw new ReportableError(conflict);
  const next = { ...profiles, [choice.tool]: choice.enabled };
  const currentRunner = scheduledRunner(paths);
  const stopDream = !choice.enabled && !Object.values(next).some(Boolean) && currentRunner !== "none";
  if (stopDream && choice.dream !== "none")
    throw new ReportableError("Choose to stop the nightly Vault dream before disabling the last Vault integration.");
  const writer = new InstallerFiles(paths.home, paths.repo, paths.state, paths.data);
  const profilePath = join41(paths.state, "vault-profiles.json");
  const crew = choice.tool === "crew";
  const root = join41(paths.tools[choice.tool], "skills");
  const target = join41(root, "vault");
  const source = join41(paths.repo, "features/obsidian/vault");
  const configPath = join41(paths.tools.crew, "config.json");
  const config = crew ? safeJson(configPath) : {};
  const skillSettings = config.skills;
  if (crew && skillSettings !== void 0 && !isRecord(skillSettings))
    throw new Error("Crew skill settings are not a JSON object.");
  if (crew)
    writer.validateNativeParent(configPath, paths.tools.crew);
  const crewConfig = crew ? config : void 0;
  const savedRoots = crew && isRecord(crewConfig?.skills) ? crewConfig.skills.extra_paths : void 0;
  if (crew && savedRoots !== void 0 && !Array.isArray(savedRoots))
    throw new Error("Crew skills.extra_paths must be an array.");
  const roots = Array.isArray(savedRoots) ? [...savedRoots] : [];
  const expectedRoot = join41(paths.repo, "features/obsidian");
  const nextRoots = roots.filter((item) => typeof item !== "string" || resolved(item) !== resolved(expectedRoot));
  if (choice.enabled)
    nextRoots.push(expectedRoot);
  if (crew) {
    const skills2 = isRecord(config.skills) ? config.skills : {};
    config.skills = { ...skills2, extra_paths: nextRoots };
  }
  const host = paths.tools[choice.tool];
  const instructions = choice.tool === "vibe" || choice.tool === "freehand" || choice.tool === "pi" ? join41(host, "AGENTS.md") : void 0;
  if (!crew)
    writer.validateNativeParent(target, paths.tools[choice.tool]);
  if (instructions)
    writer.validateNativeParent(instructions, host);
  const currentSource = crew ? void 0 : readTargetSource(target);
  if (!crew && present(target) && currentSource !== resolved(source))
    throw new ReportableError("The Vault skill target is not an owned Agentkit projection.");
  const instructionBase = instructions ? instructionFiles(paths, /* @__PURE__ */ new Set([choice.tool])).get(instructions) : void 0;
  const kept = readJson(join41(paths.state, "instructions.json")).keep;
  const instructionKept = Array.isArray(kept) && instructions !== void 0 && kept.includes(instructions);
  const savedDream2 = readJson(join41(paths.state, "dream.json"));
  const validatedDream = stopDream ? validateDream({ ...savedDream2, runner: "none" }, availableRunners(paths)) : void 0;
  const enabled = choice.enabled;
  return withVaultRollback((rollback) => {
    if (crew) {
      const expected = `${JSON.stringify(config, null, 2)}
`;
      rollback.write(configPath, expected, () => writer.writeJson(configPath, config, paths.tools.crew));
    } else {
      rollback.projection(target, enabled, () => {
        if (enabled)
          writer.syncManagedTarget(target, source);
        else
          writer.removeOwned(target);
      });
    }
    if (instructions && instructionBase && !instructionKept) {
      const existing = existsSync19(instructions) ? readText(instructions) : void 0;
      const body = enabled ? `${instructionBase}

${vaultInstruction}` : instructionBase;
      const expected = renderInstructions(existing, rulesPath(paths), body, "append");
      if (expected !== void 0)
        rollback.write(instructions, expected, () => syncInstructions(writer, instructions, rulesPath(paths), body, "append", formerRules(paths), host));
    }
    rollback.write(profilePath, `${JSON.stringify({ version: 1, tools: next }, null, 2)}
`, () => saveVaultProfiles(writer, paths.state, next));
    if (stopDream && validatedDream) {
      const expectedSchedule = syncVaultSchedule(writer, paths, validatedDream);
      if (expectedSchedule)
        registerScheduleRecovery(paths, rollback, expectedSchedule, () => syncVaultSchedule(writer, paths, { runner: currentRunner }));
      rollback.write(join41(paths.state, "dream.json"), `${JSON.stringify(validatedDream, null, 2)}
`, () => persistDream(writer, validatedDream));
    }
    const verified = crew ? enabled ? vaultEvidence(paths, ["crew"]).crew === true : vaultEvidence(paths, ["crew"]).crew !== true : enabled ? resolved(readTargetSource(target) ?? "") === resolved(source) : !present(target);
    if (!verified)
      throw new ReportableError("The Vault projection could not be verified.");
    return { tool: choice.tool, enabled, verified, changed: profiles[choice.tool] !== enabled || (crew ? false : currentSource !== (enabled ? resolved(source) : void 0)) };
  });
}
function registerScheduleRecovery(paths, rollback, expected, restore) {
  const snapshot = (name) => {
    const path3 = join41(paths.state, name);
    const stat3 = lstatSync17(path3, { throwIfNoEntry: false });
    if (!stat3)
      return null;
    if (!stat3.isFile() || stat3.size > 1024 * 1024)
      throw new Error("Cannot verify Vault scheduler state.");
    const value = JSON.parse(readFileSync9(path3, "utf8"));
    if (value === null || typeof value !== "object" || Array.isArray(value))
      throw new Error("Cannot verify Vault scheduler state.");
    return value;
  };
  rollback.recover(() => {
    let current;
    try {
      current = { record: snapshot("dream-schedule.json"), runner: snapshot("dream-runner.json") };
    } catch {
      throw new Error("Vault scheduler state changed outside Agentkit.");
    }
    if (!isDeepStrictEqual6(current, expected))
      throw new Error("Vault scheduler state changed outside Agentkit.");
    restore();
  });
}
function applyVaultChoice(paths, choice) {
  if (choice.tool !== "codex" && choice.tool !== "claude")
    return applyAdditionalVaultChoice(paths, choice);
  const resolved3 = readJson(join41(paths.state, "delivery.json")).resolved;
  const enrolled = resolved3 !== null && typeof resolved3 === "object" ? Object.keys(resolved3).filter(isTool) : [];
  const savedPlugins = readJson(join41(paths.state, "plugins.json")).selected;
  const legacyPlugins = Array.isArray(savedPlugins) ? savedPlugins.filter((value) => typeof value === "string") : [];
  const profiles = readVaultProfiles(paths.state, enrolled, legacyPlugins, vaultEvidence(paths, enrolled));
  const conflict = choice.enabled ? vaultOwnerConflict(profiles, choice.tool) : void 0;
  if (conflict)
    throw new ReportableError(conflict);
  const next = { ...profiles, [choice.tool]: choice.enabled };
  const currentRunner = scheduledRunner(paths);
  const savedDream2 = readJson(join41(paths.state, "dream.json"));
  let dream = { ...savedDream2, runner: currentRunner };
  const lastVaultDisabled = !choice.enabled && !Object.values(next).some(Boolean);
  const runnerDisabled = !choice.enabled && currentRunner === choice.tool;
  if (lastVaultDisabled && currentRunner !== "none" || runnerDisabled) {
    if (!choice.dream)
      throw new ReportableError("Choose a replacement dream runner or stop the Vault dream before disabling the last Vault integration.");
    dream = { ...dream, runner: choice.dream };
  } else if (choice.dream)
    dream = { ...dream, runner: choice.dream };
  const available = availableRunners(paths);
  const runner = dream.runner ?? "none";
  if ((runner === "codex" || runner === "claude") && next[runner] === false)
    throw new ReportableError("The selected dream runner cannot use a tool with Vault explicitly disabled.");
  if (runner !== "none" && runner !== "command" && !available[runner])
    throw new ReportableError("The selected Vault dream runner is unavailable.");
  const validatedDream = reportable(() => validateDream(dream, available));
  const writer = new InstallerFiles(paths.home, paths.repo, paths.state, paths.data);
  const root = join41(paths.tools[choice.tool], "skills");
  const target = join41(root, "vault");
  const source = join41(paths.repo, "features/obsidian/vault");
  writer.validateNativeParent(target, paths.tools[choice.tool]);
  const previous = readTargetSource(target);
  if (present(target) && previous !== source)
    throw new ReportableError("The Vault skill target is not an owned Agentkit projection.");
  const profilePath = join41(paths.state, "vault-profiles.json");
  const profileStat = lstatSync17(profilePath, { throwIfNoEntry: false });
  if (profileStat && (!profileStat.isFile() || profileStat.isSymbolicLink()))
    throw new Error("Vault profile state is not a regular file.");
  const instructionPath = choice.tool === "codex" ? join41(paths.tools.codex, "AGENTS.md") : join41(paths.tools.claude, "CLAUDE.md");
  writer.validateNativeParent(instructionPath, paths.tools[choice.tool]);
  const instructionStat = lstatSync17(instructionPath, { throwIfNoEntry: false });
  if (instructionStat && (!instructionStat.isFile() || instructionStat.isSymbolicLink() || instructionStat.size > 1024 * 1024)) {
    throw new Error("The tool instruction file must be a regular file under 1 MiB.");
  }
  const claudeSettingsPath = join41(paths.tools.claude, "settings.json");
  const claudeSettings = safeJson(claudeSettingsPath);
  const claudeOverrides = claudeSettings.skillOverrides;
  const hasClaudeVaultOverride = claudeOverrides !== null && typeof claudeOverrides === "object" && !Array.isArray(claudeOverrides) && claudeOverrides.vault === "off";
  const changed = profiles[choice.tool] !== choice.enabled || (choice.enabled ? previous !== source : previous !== void 0);
  const kept = readJson(join41(paths.state, "instructions.json")).keep;
  const instructionKept = Array.isArray(kept) && kept.includes(instructionPath);
  const reschedule = Boolean(choice.dream || lastVaultDisabled && currentRunner !== "none" || runnerDisabled);
  return withVaultRollback((rollback) => {
    const dreamPath = join41(paths.state, "dream.json");
    const saveDream = () => rollback.write(dreamPath, `${JSON.stringify(validatedDream, null, 2)}
`, () => persistDream(writer, validatedDream));
    const changeSchedule = () => {
      const schedule = readJson(join41(paths.state, "dream-schedule.json"));
      const config = schedule.config !== null && typeof schedule.config === "object" ? schedule.config : {};
      const previous2 = validateDream({
        ...savedDream2,
        runner: currentRunner,
        time: typeof schedule.time === "string" ? schedule.time : savedDream2.time,
        model: typeof config.model === "string" || config.model === null ? config.model : savedDream2.model,
        command: typeof config.command === "string" ? config.command : savedDream2.command
      }, available);
      const expected = syncVaultSchedule(writer, paths, validatedDream);
      if (expected)
        registerScheduleRecovery(paths, rollback, expected, () => syncVaultSchedule(writer, paths, previous2));
      saveDream();
    };
    let scheduleChanged = false;
    if (!choice.enabled && reschedule) {
      changeSchedule();
      scheduleChanged = true;
    }
    rollback.projection(target, choice.enabled, () => {
      if (choice.enabled)
        writer.syncManagedTarget(target, source);
      else
        writer.removeOwned(target);
    });
    const profileExpected = `${JSON.stringify({ version: 1, tools: next }, null, 2)}
`;
    rollback.write(profilePath, profileExpected, () => saveVaultProfiles(writer, paths.state, next));
    if (choice.tool === "claude" && choice.enabled && hasClaudeVaultOverride) {
      delete claudeOverrides.vault;
      const settingsExpected = `${JSON.stringify(claudeSettings, null, 2)}
`;
      rollback.write(claudeSettingsPath, settingsExpected, () => writer.writeJson(claudeSettingsPath, claudeSettings, paths.tools.claude));
    }
    const base = choice.tool === "codex" ? readText(rulesPath(paths)) : `@${rulesPath(paths).replaceAll(" ", "\\ ")}`;
    const body = next[choice.tool] ? `${base}

${vaultInstruction}` : base;
    if (!instructionKept) {
      const existing = existsSync19(instructionPath) ? readText(instructionPath) : void 0;
      const expected = renderInstructions(existing, rulesPath(paths), body, "append");
      if (expected !== void 0)
        rollback.write(instructionPath, expected, () => syncInstructions(writer, instructionPath, rulesPath(paths), body, "append", formerRules(paths), paths.tools[choice.tool]));
    }
    if (reschedule && !scheduleChanged) {
      changeSchedule();
    } else if (choice.enabled && savedDream2.runner === void 0) {
      saveDream();
    }
    const verifiedSource = readTargetSource(target);
    const updatedOverrides = safeJson(claudeSettingsPath).skillOverrides;
    const claudeDisabled = updatedOverrides !== null && typeof updatedOverrides === "object" && !Array.isArray(updatedOverrides) && updatedOverrides.vault === "off";
    const verified = (choice.enabled ? verifiedSource === source : !present(target)) && !(choice.tool === "claude" && choice.enabled && claudeDisabled);
    if (!verified)
      throw new ReportableError("The Vault projection could not be verified.");
    return { tool: choice.tool, enabled: choice.enabled, verified, changed };
  });
}

// .typescript-build/src/installer/wizard.mjs
function option(value, label) {
  return { value, label };
}
function ask(step, question, options2, flag, free_text = false, multiple = false) {
  return { step, question, options: options2, flag, free_text, multiple };
}
function dreamSteps(dream, available) {
  const { runner, model, time, command } = dream;
  if (runner == null) {
    return ask("dream_tool", "Which agent should run the nightly vault dream?", [...Object.keys(available).sort().map((name) => option(name, `the ${name} CLI`)), option("none", "no nightly dream")], "--dream");
  }
  const flags = ["--dream", runner];
  if (runner !== "none") {
    if (runner === "command") {
      if (!command)
        throw new Error("--dream command needs the command itself: pass --dream-command '<command>'");
      flags.push("--dream-command", command);
    } else {
      if (model == null) {
        return ask("dream_model", "Which model should the dream use? Answer default for the CLI's own.", [option("default", "the CLI's own default model")], "--dream-model", true);
      }
      flags.push("--dream-model", model);
    }
    if (!time) {
      return ask("dream_time", "At what time of day should the dream run, as 24-hour HH:MM?", [option(DREAM_TIME, "the default, while you sleep")], "--dream-time", true);
    }
    flags.push("--dream-time", time);
  }
  validateDream(dream, available);
  return flags;
}
async function nextStep(paths, manifest, answers, foreign, available, detected = new Set(Object.keys(paths.tools))) {
  if (answers.tools == null) {
    const tools2 = Object.keys(paths.tools);
    return ask("tools", "Which tools should Agentkit set up? Choose the detected tools or enter another supported tool.", tools2.map((tool) => option(tool, `${tool}${detected.has(tool) ? " (detected)" : ""}`)), "--tools", true, true);
  }
  if (answers.delivery == null) {
    return ask("delivery", "How should Agentkit deliver skills to the selected tools?", [option("links", "link the skills directly"), option("native", "use native plugins where available")], "--delivery");
  }
  const names3 = Object.keys(manifest);
  const flags = [];
  let selected;
  if (answers.plugins) {
    selected = requestedPlugins(manifest, answers.plugins);
    flags.push("--plugins", answers.plugins);
  } else {
    const saved = storedSelection(paths.state);
    selected = new Set(names3.filter((name) => saved?.selected.has(name)));
    const unasked = names3.filter((name) => !saved?.offered.has(name)).sort();
    if (unasked.length && (!answers.refreshNative || !saved)) {
      return ask("plugins", "Which optional plugins and features should agentkit install?", unasked.map((name) => option(name, manifest[name]?.description ?? "")), "--plugins", false, true);
    }
  }
  flags.push("--tools", answers.tools, "--delivery", answers.delivery);
  if (answers.refreshNative)
    flags.push("--refresh-native");
  const selectedTools = answers.tools.split(",").filter(isTool);
  const profiles = readVaultProfiles(paths.state, selectedTools, [...selected], vaultEvidence(paths, selectedTools));
  if (answers.plugins !== void 0)
    for (const tool of selectedTools)
      profiles[tool] = selected.has("obsidian");
  const hasVault = Object.values(profiles).some(Boolean);
  if (answers.dream && answers.dream.runner !== "none" && !hasVault)
    throw new Error("Dream options require Vault in at least one selected tool.");
  if ((answers.dream?.runner === "codex" || answers.dream?.runner === "claude") && profiles[answers.dream.runner] === false) {
    throw new Error("The nightly Vault dream runner cannot use a tool with Vault explicitly disabled.");
  }
  if (answers.autoUpdate == null) {
    const savedUpdate = updateScheduleChoice(paths);
    if (savedUpdate !== void 0) {
      flags.push(savedUpdate ? "--auto-update" : "--no-auto-update");
    } else if (hasCompletedDelivery(paths)) {
      flags.push("--no-auto-update");
    } else
      return ask("auto_update", "Should Agentkit install release updates automatically each day?", [option("automatic", "install daily release updates"), option("manual", "update manually")], "--update-mode");
  } else
    flags.push(answers.autoUpdate ? "--auto-update" : "--no-auto-update");
  if (hasVault) {
    if (answers.dream) {
      const step = dreamSteps(answers.dream, available);
      if (!Array.isArray(step))
        return step;
      flags.push(...step);
    } else if (!savedDream(paths.state, available)) {
      const step = dreamSteps({}, available);
      if (!Array.isArray(step))
        return step;
      flags.push(...step);
    }
  }
  if (answers.instructions)
    flags.push("--instructions", answers.instructions);
  else {
    const kept = keptInstructionFiles(paths.state);
    if (foreign.some((path3) => !kept.has(path3))) {
      return ask("instructions", "Some instruction files already hold your own text. What should Agentkit do?", [
        option("keep", "leave them as they are, without agentkit's instructions"),
        option("append", "add agentkit's instructions below yours"),
        option("replace", "use only agentkit's; yours are backed up first")
      ], "--instructions");
    }
  }
  if (answers.tools.split(",").includes("codex")) {
    const models = await listCodexModels();
    const rawAnswer = answers.codexSubagents;
    const answer = rawAnswer ? {
      ...typeof rawAnswer.model === "string" ? { model: rawAnswer.model } : {},
      ...typeof rawAnswer.reasoningEffort === "string" ? { reasoningEffort: rawAnswer.reasoningEffort } : {}
    } : void 0;
    const choice = resolveCodexSubagentChoice(paths.state, answer, models, true);
    if (choice.step === "model") {
      return ask("subagent_model", "Which model should Agentkit's Codex subagents use? Choose inherit or a model id.", [option("inherit", "inherit the parent model"), ...models.map((model) => option(model.id, model.label))], "--codex-subagent-model", true);
    }
    if (choice.step === "effort") {
      return ask("subagent_effort", "Which reasoning effort should Agentkit's Codex subagents use?", [option("inherit", "inherit reasoning effort from the parent"), ...choice.efforts.map((effort) => option(effort, effort))], "--codex-subagent-effort");
    }
    flags.push(...codexSubagentFlags(choice.preferences));
  }
  return { step: "done", run_with: flags };
}
function codexSubagentFlags(preferences) {
  return [
    "--codex-subagent-model",
    preferences.model ?? "inherit",
    "--codex-subagent-effort",
    preferences.reasoningEffort ?? "inherit"
  ];
}

// .typescript-build/hooks/runtime/control-jobs.mjs
import { createHash as createHash10, randomUUID as randomUUID3 } from "node:crypto";
import { lstatSync as lstatSync18, mkdirSync as mkdirSync12, readFileSync as readFileSync10, renameSync as renameSync10, rmSync as rmSync13, writeFileSync as writeFileSync10 } from "node:fs";
import { join as join42 } from "node:path";
var validId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
var validity = 10 * 6e4;
var VaultJobError = class extends Error {
  dreamRequired;
  constructor(message, dreamRequired = false) {
    super(message);
    this.dreamRequired = dreamRequired;
  }
};
function vaultJobContext(repo, state, paths = installPaths(repo)) {
  const local = { ...paths, state: state ?? paths.state };
  return {
    state: local.state,
    removalSafe: (tool) => assertVaultToolRemovalSafe(local, tool),
    revision: (choice) => "action" in choice ? actionRevision(local, choice) : vaultRevision(local, choice),
    profiles: (keys, legacy) => {
      const tools2 = keys.filter(isTool);
      return readVaultProfiles(local.state, tools2, legacy, vaultEvidence(local, tools2));
    }
  };
}
function actionRevision(paths, choice) {
  const hash = createHash10("sha256");
  const home = paths.tools[choice.tool];
  hash.update(vaultProjectionSignature(join42(home, "skills", "vault")) ?? "missing-vault");
  const watched = [
    join42(paths.repo, ".codex-plugin", "plugin.json"),
    ...["installation.json", "delivery.json", "plugins.json", "vault-profiles.json", "checkouts.json"].map((name) => join42(paths.state, name)),
    join42(home, "config.toml"),
    join42(home, "settings.json"),
    join42(home, "skills")
  ];
  for (const path3 of watched) {
    const stat3 = lstatSync18(path3, { throwIfNoEntry: false });
    hash.update(JSON.stringify([path3, stat3?.dev, stat3?.ino, stat3?.size, stat3?.mtimeMs, stat3?.ctimeMs]));
  }
  return hash.digest("hex");
}
function vaultRevision(paths, choice) {
  const home = paths.tools[choice.tool];
  const stateFiles = ["installation.json", "delivery.json", "plugins.json", "vault-profiles.json", "dream.json", "dream-schedule.json", "dream-runner.json"];
  const hostFiles = choice.tool === "codex" ? ["config.toml", "AGENTS.md"] : choice.tool === "claude" ? ["settings.json", "CLAUDE.md"] : choice.tool === "vibe" || choice.tool === "freehand" || choice.tool === "pi" ? ["AGENTS.md"] : choice.tool === "crew" ? ["config.json"] : [];
  const watched = [
    join42(paths.repo, ".codex-plugin", "plugin.json"),
    ...stateFiles.map((name) => join42(paths.state, name)),
    ...hostFiles.map((name) => join42(home, name)),
    join42(home, "skills", "vault"),
    join42(home, "skills", "vault", ".agentkit-source")
  ];
  const hash = createHash10("sha256");
  hash.update(vaultProjectionSignature(join42(home, "skills", "vault")) ?? "missing-vault");
  for (const path3 of watched) {
    const stat3 = lstatSync18(path3, { throwIfNoEntry: false });
    hash.update(JSON.stringify([path3, stat3?.dev, stat3?.ino, stat3?.size, stat3?.mtimeMs, stat3?.ctimeMs]));
  }
  return hash.digest("hex");
}
function parseVaultChoice(value) {
  if (!isRecord(value) || Object.keys(value).some((key) => key !== "tool" && key !== "enabled" && key !== "dream"))
    return;
  const { tool, enabled, dream } = value;
  if (!isTool(tool) || typeof enabled !== "boolean")
    return;
  if (dream !== void 0 && dream !== "none" && dream !== "codex" && dream !== "claude")
    return;
  return { tool, enabled, ...dream === void 0 ? {} : { dream } };
}
function parseInstallerChoice(value) {
  if (!isRecord(value) || Object.keys(value).some((key) => !["tool", "action", "value"].includes(key)))
    return;
  const { tool, action, value: delivery } = value;
  if (!isTool(tool) || !["install", "repair", "remove", "delivery"].includes(String(action)))
    return;
  if (action === "delivery") {
    if (delivery !== "native" && delivery !== "links")
      return;
    return { tool, action, value: delivery };
  }
  if (delivery !== void 0)
    return;
  return { tool, action };
}
function parseControlChoice(value) {
  return parseVaultChoice(value) ?? parseInstallerChoice(value);
}
function readRecord3(path3) {
  const stat3 = lstatSync18(path3, { throwIfNoEntry: false });
  if (!stat3?.isFile() || stat3.size > 64 * 1024)
    return;
  const record2 = JSON.parse(readFileSync10(path3, "utf8"));
  return isRecord(record2) ? record2 : void 0;
}
function controlDirectory(context, create) {
  const directory = join42(context.state, "control");
  if (create)
    mkdirSync12(directory, { recursive: true, mode: 448 });
  const stat3 = lstatSync18(directory, { throwIfNoEntry: false });
  if (!stat3)
    return;
  if (!stat3.isDirectory() || process.platform !== "win32" && stat3.mode & 63)
    throw new Error("Agentkit Control state is not private.");
  return directory;
}
function file(context, id, type, create = false) {
  if (!validId.test(id))
    throw new VaultJobError("Invalid operation ID.");
  const directory = controlDirectory(context, create);
  return directory ? join42(directory, `${id}.${type}.json`) : void 0;
}
function planFor(context, id) {
  const path3 = file(context, id, "plan");
  if (!path3)
    return;
  const record2 = readRecord3(path3);
  const choice = parseControlChoice(record2?.choice);
  if (!choice || typeof record2?.revision !== "string" || typeof record2.expiresAt !== "number")
    return;
  return { id, choice, revision: record2.revision, expiresAt: record2.expiresAt };
}
function workerAlive(pid) {
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0)
    return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
function readVaultJob(context, id) {
  const path3 = file(context, id, "job");
  const job = path3 ? readRecord3(path3) : void 0;
  if (!job || !["queued", "running", "succeeded", "failed"].includes(String(job.status)))
    return;
  if (job.status === "running" && !workerAlive(job.pid))
    return { id, status: "failed", outcome: "interrupted" };
  if (job.status === "queued" && typeof job.updatedAt === "number" && job.updatedAt + validity <= Date.now()) {
    return { id, status: "failed", outcome: "interrupted" };
  }
  return {
    id,
    status: job.status,
    ...typeof job.message === "string" ? { message: job.message } : {},
    ...job.outcome === "stale" || job.outcome === "partial" || job.outcome === "interrupted" ? { outcome: job.outcome } : {}
  };
}
var heldOpen = /* @__PURE__ */ new Set(["EPERM", "EBUSY", "EACCES"]);
function replaceJobFile(pending, path3, rename2 = renameSync10, waitMs = 2e3) {
  for (const deadline = Date.now() + waitMs; ; ) {
    try {
      rename2(pending, path3);
      return;
    } catch (error) {
      if (!heldOpen.has(String(error.code)) || Date.now() >= deadline) {
        rmSync13(pending, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}
function saveJob(context, job) {
  const path3 = file(context, job.id, "job", true);
  const pending = `${path3}.${randomUUID3()}.tmp`;
  writeFileSync10(pending, JSON.stringify({ ...job, updatedAt: Date.now(), ...job.status === "running" ? { pid: process.pid } : {} }), { flag: "wx", mode: 384 });
  replaceJobFile(pending, path3);
}
async function runVaultJob(context, id, apply) {
  const job = readVaultJob(context, id);
  if (job?.status !== "queued")
    return job;
  const plan = planFor(context, id);
  if (!plan || plan.revision !== context.revision(plan.choice)) {
    const failed = { id, status: "failed", outcome: "stale" };
    saveJob(context, failed);
    return failed;
  }
  saveJob(context, { id, status: "running" });
  let finished;
  try {
    const result = await apply(plan.choice);
    finished = result.verified ? { id, status: "succeeded" } : { id, status: "failed", outcome: "partial" };
  } catch (error) {
    const failed = {
      id,
      status: "failed",
      outcome: "partial",
      ...error instanceof ReportableError ? { message: error.message } : {}
    };
    saveJob(context, failed);
    return failed;
  }
  saveJob(context, finished);
  return finished;
}

// .typescript-build/src/installer/install.mjs
var defaultRepo = fileURLToPath2(new URL("../../", import.meta.url));
var options = {
  help: { type: "boolean", short: "h" },
  status: { type: "boolean" },
  inventory: { type: "boolean" },
  "dry-run": { type: "boolean" },
  uninstall: { type: "boolean" },
  update: { type: "boolean" },
  "check-update": { type: "boolean" },
  tools: { type: "string" },
  "run-control-job": { type: "string" },
  plugins: { type: "string" },
  instructions: { type: "string" },
  delivery: { type: "string" },
  "refresh-native": { type: "boolean" },
  "codex-subagent-model": { type: "string" },
  "codex-subagent-effort": { type: "string" },
  "auto-update": { type: "boolean" },
  "no-auto-update": { type: "boolean" },
  "run-auto-update": { type: "boolean" },
  "update-mode": { type: "string" },
  dream: { type: "string" },
  "dream-model": { type: "string" },
  "dream-time": { type: "string" },
  "dream-command": { type: "string" }
};
function rejectActionFlags(action, flags) {
  const invalid = flags.find(([, value]) => value !== void 0 && value !== false);
  if (invalid)
    throw new Error(`${action} does not accept ${invalid[0]}`);
}
async function withWriterLock(state, operation, dryRun = false, waitMs = 0) {
  if (dryRun)
    return operation();
  const inherited = joinWriterLock(state);
  if (inherited)
    return operation();
  let lock = acquireWriterLock(state);
  for (const deadline = Date.now() + waitMs; !lock && Date.now() < deadline; ) {
    await new Promise((resolve14) => setTimeout(resolve14, 100));
    lock = acquireWriterLock(state);
  }
  if (!lock)
    throw new Error("Another Agentkit update or configuration change is running.");
  try {
    return await operation();
  } finally {
    lock.release();
  }
}
async function install(paths, writer, selected, answers) {
  if (!selected.size) {
    console.log("No supported tool found, so there is nothing to install. Choose tools with --tools.");
    return;
  }
  console.log(`Installing for: ${[...selected].sort().join(", ")}`);
  const skipped = Object.keys(paths.tools).filter((tool) => !selected.has(tool)).sort();
  if (skipped.length)
    console.log(`Skipping, not installed or not chosen: ${skipped.join(", ")}`);
  if (existsSync20(join43(paths.repo, ".git")) && !exactTag(paths.repo)) {
    console.log("WARNING: this tree is not at a release tag; run 'make update' to pin one before wiring skills into your tools");
  }
  const manifest = loadManifest(paths);
  let instructions = instructionFiles(paths, selected);
  const tty = process.stdin.isTTY && !writer.dryRun ? createInterface({ input: process.stdin, output: process.stdout }) : void 0;
  const prompt = tty ? (question) => tty.question(question) : void 0;
  const choices = await (async () => {
    try {
      const defaults = answers.scoped ? "core" : answers.refreshNative && !prompt ? "saved" : void 0;
      const plugins = await selectPlugins(manifest, answers.plugins, writer, prompt, defaults);
      const profileTools = answers.scoped ? [...selected] : [.../* @__PURE__ */ new Set([...selected, ...installedDeliveryTools(paths)])];
      let profiles = readVaultProfiles(paths.state, profileTools, [...plugins.selected], vaultEvidence(paths, profileTools));
      const previousVaultOwner = Object.keys(profiles).filter(isTool).find((tool) => profiles[tool] === true);
      if (answers.newTool)
        profiles[answers.newTool] = false;
      if (answers.plugins !== void 0)
        for (const tool of selected)
          profiles[tool] = plugins.selected.has("obsidian");
      if (!answers.scoped) {
        const schedule = readJson(join43(paths.state, "dream-schedule.json")).config;
        const runner = schedule && typeof schedule === "object" && "runner" in schedule ? schedule.runner : void 0;
        const preferred = isTool(answers.dream?.runner) ? answers.dream.runner : isTool(runner) ? runner : previousVaultOwner;
        profiles = exclusiveVaultProfiles(profiles, selected, preferred);
      }
      const hasVault = Object.values(profiles).some(Boolean);
      if (answers.dream && answers.dream.runner !== "none" && !hasVault)
        throw new Error("Dream options require Vault in at least one selected tool.");
      if (answers.dream?.runner === "codex" || answers.dream?.runner === "claude") {
        if (profiles[answers.dream.runner] === false)
          throw new Error("The nightly Vault dream runner cannot use a tool with Vault explicitly disabled.");
      }
      const modes2 = await chooseInstructionModes([...instructions.keys()], answers.mode, writer, prompt, dirname14);
      const dream = answers.scoped ? void 0 : hasVault ? await chooseDream(answers.dream, availableRunners(paths), writer, prompt) : { runner: "none" };
      if ((dream?.runner === "codex" || dream?.runner === "claude") && profiles[dream.runner] !== true) {
        throw new Error("The nightly Vault dream runner must be the tool with Vault enabled.");
      }
      return { plugins, modes: modes2, dream, profiles };
    } finally {
      tty?.close();
    }
  })();
  if (answers.autoUpdate === false)
    syncUpdateSchedule(writer, paths, false);
  const vaultProfiles = choices.profiles;
  const active = Object.entries(manifest).filter(([name]) => choices.plugins.selected.has(name) || name === "obsidian" && Object.values(vaultProfiles).some(Boolean));
  instructions = withVaultInstruction(instructions, paths, vaultProfiles);
  if (!answers.scoped)
    localNotes(writer, paths);
  const sources = {};
  const features = {};
  const allPluginSkills = {};
  const pluginSkillsByName = {};
  const upstreams = {};
  const crewRoots2 = [join43(paths.repo, "skills")];
  for (const [name, item] of active) {
    if (item.feature) {
      Object.assign(features, skills(join43(paths.repo, item.feature)));
      if (name !== "obsidian" || vaultProfiles.crew)
        crewRoots2.push(join43(paths.repo, item.feature));
    }
    if (item.skills || item.opencode || item.cli && !answers.scoped) {
      const source = checkout(writer, {
        name,
        repository: item.repository ?? "",
        ref: item.ref ?? "HEAD",
        target: join43(paths.data, "plugins", name),
        replaceStaleCache: true,
        receiptKey: name
      });
      sources[name] = source;
      if (item.skills) {
        const pluginSkills = skills(join43(source, item.skills));
        pluginSkillsByName[name] = pluginSkills;
        Object.assign(allPluginSkills, pluginSkills);
        crewRoots2.push(join43(source, item.skills));
      }
      if (item.opencode)
        upstreams[name] = join43(source, item.opencode);
    }
  }
  const featureSkillsFor = (tool) => {
    const available = { ...features };
    if (!vaultProfiles[tool])
      delete available.vault;
    return available;
  };
  const ownSkillsFor = (tool) => ({ ...skills(join43(paths.repo, "skills")), ...featureSkillsFor(tool) });
  const { modes, deliveryTools, complete: completeDelivery } = applyDeliveryPreferences(writer, paths, selected, answers.delivery, answers.refreshNative, answers.scoped, answers.strictNative);
  const legacy = legacyPythonLauncher(paths);
  if (selected.has("claude"))
    syncClaudeSettings(writer, paths, ownSkillsFor("claude"), true, modes.claude === "links", Boolean(answers.refreshNative));
  if (deliveryTools.has("codex"))
    syncCodexHooks(writer, paths, modes.codex === "links", legacy);
  for (const [path3, body] of instructions) {
    const hostRoot = dirname14(path3);
    syncInstructions(writer, path3, rulesPath(paths), body, choices.modes.get(path3) ?? "keep", formerRules(paths), hostRoot);
  }
  for (const tool of ["codex", "claude"]) {
    if (!deliveryTools.has(tool))
      continue;
    const fallback = {};
    for (const [name, item] of active) {
      if (item.marketplace && item.repository && !reconcileNativePlugin(writer, paths, tool, {
        name,
        repository: item.repository,
        marketplace: item.marketplace,
        policy: answers.refreshNative ? "preserve-disabled" : "install"
      })) {
        Object.assign(fallback, pluginSkillsByName[name] ?? {});
      }
    }
    const base = modes[tool] === "plugin" ? featureSkillsFor(tool) : ownSkillsFor(tool);
    writer.syncManagedTargets(join43(paths.tools[tool], "skills"), { ...base, ...fallback });
  }
  if (deliveryTools.has("cursor")) {
    installCursor(writer, paths, { delivery: modes.cursor, ownSkills: ownSkillsFor("cursor"), featureSkills: featureSkillsFor("cursor"), pluginSkills: allPluginSkills });
  }
  if (deliveryTools.has("kilo")) {
    writer.syncManagedTargets(join43(paths.tools.kilo, "skills"), { ...ownSkillsFor("kilo"), ...allPluginSkills });
    syncKiloEngineeringHooks(writer, paths, true);
  }
  installKiro(writer, paths, selected, ownSkillsFor("kiro-cli"), allPluginSkills, crewRoots2);
  if (deliveryTools.has("opencode")) {
    writer.syncManagedTargets(join43(paths.tools.opencode, "skills"), { ...ownSkillsFor("opencode"), ...allPluginSkills });
    syncOpenCode(writer, paths, upstreams);
  }
  for (const tool of ["vibe", "freehand", "pi"]) {
    const base = modes[tool] === "plugin" ? featureSkillsFor(tool) : ownSkillsFor(tool);
    if (deliveryTools.has(tool))
      writer.syncManagedTargets(join43(paths.tools[tool], "skills"), { ...base, ...allPluginSkills });
  }
  if (deliveryTools.has("pi"))
    syncPiExtension(writer, paths, modes.pi !== "plugin");
  if (deliveryTools.has("vibe"))
    syncVibeHooks(writer, paths, true);
  if (deliveryTools.has("freehand"))
    syncFreehandHooks(writer, paths, true);
  if (!answers.scoped)
    writer.syncManagedTargets(legacySharedSkills(paths), {});
  for (const [name, item] of active) {
    const source = sources[name];
    if (item.cli && source && !answers.scoped)
      installDesloppify(writer, source, item.ref);
  }
  const codexPreferences = answers.codexSubagents ?? (deliveryTools.has("codex") ? selectedCodexSubagentPreferences(writer, void 0) : {});
  if (choices.plugins.preference || answers.plugins || !answers.refreshNative) {
    persistPluginSelection(writer, manifest, choices.plugins.selected, choices.plugins.preference?.offered);
  }
  saveVaultProfiles(writer, paths.state, vaultProfiles);
  persistInstructionModes(writer, choices.modes);
  if (choices.dream && (choices.plugins.selected.has("obsidian") || answers.dream !== void 0 || Object.values(vaultProfiles).some(Boolean))) {
    persistDream(writer, choices.dream);
  }
  syncAgents(writer, paths, deliveryTools, modes, false, codexPreferences);
  if (answers.codexSubagents)
    saveCodexSubagentPreferences(writer, answers.codexSubagents);
  if (!answers.scoped)
    removeVaultHooks(writer, paths);
  if (choices.dream)
    syncVaultSchedule(writer, paths, choices.dream);
  if (answers.autoUpdate)
    syncUpdateSchedule(writer, paths, true);
  completeDelivery();
  if (!answers.scoped && present(legacy) && !legacyLauncherReferenced(writer, paths, legacy))
    writer.removeFile(legacy);
}
function uninstall(paths, writer) {
  syncUpdateSchedule(writer, paths, false);
  cleanDelivery(writer, paths);
  const roots = [legacySharedSkills(paths), ...["claude", "kiro-cli", "cursor", "kilo", "codex", "opencode", "vibe", "freehand", "pi"].map((tool) => join43(paths.tools[tool], "skills"))];
  for (const root of roots) {
    if (!statSync11(root, { throwIfNoEntry: false })?.isDirectory())
      continue;
    for (const name of readdirSync11(root).sort())
      writer.removeOwned(join43(root, name));
  }
  removeInstructions(writer, join43(paths.tools.codex, "AGENTS.md"), formerRules(paths), paths.tools.codex);
  removeInstructions(writer, join43(paths.tools.claude, "CLAUDE.md"), formerRules(paths), paths.tools.claude);
  for (const tool of ["vibe", "freehand", "pi"]) {
    removeInstructions(writer, join43(paths.tools[tool], "AGENTS.md"), formerRules(paths), paths.tools[tool]);
  }
  uninstallKiro(writer, paths);
  const legacy = legacyPythonLauncher(paths);
  syncCodexHooks(writer, paths, false, legacy);
  uninstallCursor(writer, paths);
  syncKiloEngineeringHooks(writer, paths, false);
  if (existsSync20(join43(paths.tools.claude, "settings.json"))) {
    syncClaudeSettings(writer, paths, {}, false, false, true);
  }
  syncOpenCode(writer, paths, {}, true);
  syncAgents(writer, paths, /* @__PURE__ */ new Set(), {}, true);
  syncPiExtension(writer, paths, false);
  syncVibeHooks(writer, paths, false);
  syncFreehandHooks(writer, paths, false);
  removeVaultHooks(writer, paths);
  syncVaultSchedule(writer, paths, { runner: "none" });
  if (present(legacy) && !legacyLauncherReferenced(writer, paths, legacy))
    writer.removeFile(legacy);
  console.log("Left in place for you: user content, Agentkit activity history, caches, backups, machine notes, and the clone itself.");
}
function removeTool(paths, writer, tool) {
  assertVaultToolRemovalSafe(paths, tool);
  const savedDelivery = readJson(join43(paths.state, "delivery.json")).resolved;
  const delivery = savedDelivery !== null && typeof savedDelivery === "object" && !Array.isArray(savedDelivery) ? savedDelivery : {};
  if (tool === "kiro-cli" && delivery["kiro-ide"] || tool === "kiro-ide" && delivery["kiro-cli"]) {
    throw new Error("Kiro CLI and Kiro IDE share Agentkit's skill root. Remove both together through setup.");
  }
  const savedProfiles = readJson(join43(paths.state, "vault-profiles.json")).tools;
  const vaultEnabled = tool !== "kiro-cli" && tool !== "kiro-ide" && (savedProfiles !== null && typeof savedProfiles === "object" && !Array.isArray(savedProfiles) && savedProfiles[tool] === true || vaultEvidence(paths, [tool])[tool] === true);
  if (vaultEnabled)
    applyVaultChoice(paths, { tool, enabled: false });
  const skillsRoot = join43(paths.tools[tool], "skills");
  writer.validateNativePath(skillsRoot, paths.tools[tool]);
  if (statSync11(skillsRoot, { throwIfNoEntry: false })?.isDirectory()) {
    for (const name of readdirSync11(skillsRoot).sort())
      writer.removeOwned(join43(skillsRoot, name));
  }
  if (tool === "codex") {
    removeInstructions(writer, join43(paths.tools.codex, "AGENTS.md"), formerRules(paths), paths.tools.codex);
    syncCodexHooks(writer, paths, false, legacyPythonLauncher(paths));
  } else if (tool === "claude") {
    removeInstructions(writer, join43(paths.tools.claude, "CLAUDE.md"), formerRules(paths), paths.tools.claude);
    syncClaudeSettings(writer, paths, {}, false, false, true);
  } else if (tool === "vibe" || tool === "freehand" || tool === "pi") {
    removeInstructions(writer, join43(paths.tools[tool], "AGENTS.md"), formerRules(paths), paths.tools[tool]);
    if (tool === "pi") {
      removeToolAgents(writer, paths, tool);
      syncPiExtension(writer, paths, false);
    } else if (tool === "vibe")
      syncVibeHooks(writer, paths, false);
    else if (tool === "freehand")
      syncFreehandHooks(writer, paths, false);
  } else if (tool === "cursor") {
    uninstallCursor(writer, paths);
  } else if (tool === "kiro-cli" || tool === "kiro-ide") {
    uninstallKiro(writer, paths);
  } else if (tool === "crew") {
    syncCrew(writer, paths, [], true);
  } else if (tool === "kilo") {
    syncKiloEngineeringHooks(writer, paths, false);
  } else if (tool === "opencode") {
    syncOpenCode(writer, paths, {}, true);
  }
  const profiles = readJson(join43(paths.state, "vault-profiles.json"));
  if (profiles.tools && typeof profiles.tools === "object" && !Array.isArray(profiles.tools)) {
    const savedTools = profiles.tools;
    delete savedTools[tool];
    writer.writeStateJson("vault-profiles.json", profiles);
  }
  removeDeliveryTool(writer, paths, tool);
  const remaining = installedDeliveryTools(paths);
  if (!remaining.some((entry2) => sharedReaders.has(entry2))) {
    const shared = legacySharedSkills(paths);
    if (statSync11(shared, { throwIfNoEntry: false })?.isDirectory()) {
      for (const name of readdirSync11(shared).sort())
        writer.removeOwned(join43(shared, name));
    }
  }
}
async function applyInstallerChoice(paths, choice) {
  if (choice.action === "remove") {
    const writer2 = new InstallerFiles(paths.home, paths.repo, paths.state, paths.data);
    removeTool(paths, writer2, choice.tool);
    const enrolled = installedDeliveryTools(paths).includes(choice.tool);
    const crewRoots2 = readJson(join43(paths.tools.crew, "config.json")).skills;
    const crewPaths = crewRoots2 && typeof crewRoots2 === "object" && !Array.isArray(crewRoots2) && Array.isArray(crewRoots2.extra_paths) ? crewRoots2.extra_paths : [];
    const crewStillManaged = crewPaths.some((path3) => typeof path3 === "string" && [paths.repo, join43(paths.data, "plugins")].some((root) => within(resolved(path3), resolved(root))));
    return { verified: !enrolled && (choice.tool !== "crew" || !crewStillManaged), changed: true };
  }
  const writer = new InstallerFiles(paths.home, paths.repo, paths.state, paths.data);
  const previousDelivery = readJson(join43(paths.state, "delivery.json"));
  const currentResolved = previousDelivery.resolved && typeof previousDelivery.resolved === "object" ? previousDelivery.resolved[choice.tool] : void 0;
  const strictNative = choice.action === "delivery" && choice.value === "native" || choice.action === "repair" && currentResolved === "plugin";
  await install(paths, writer, /* @__PURE__ */ new Set([choice.tool]), {
    refreshNative: true,
    mode: "keep",
    delivery: choice.action === "delivery" ? choice.value : void 0,
    scoped: true,
    strictNative,
    ...choice.action === "install" ? { newTool: choice.tool } : {}
  });
  writer.writeStateJson("installation.json", { repo: resolved(paths.repo) });
  const receipt = readJson(join43(paths.state, "delivery.json"));
  const resolvedDelivery = receipt.resolved && typeof receipt.resolved === "object" ? receipt.resolved[choice.tool] : void 0;
  const verified = receipt.complete !== false && ["plugin", "links"].includes(String(resolvedDelivery)) && (!choice.value || (choice.value === "links" ? resolvedDelivery === "links" : resolvedDelivery === "plugin"));
  return { verified, changed: true };
}
async function main(args2, repo = defaultRepo) {
  try {
    const { values } = parseArgs({ args: args2, options: { ...options, "recover-archive": { type: "string" } } });
    if (values.help) {
      console.log("Install shared skills and upstream plugin dependencies without replacing native state.");
      console.log("Options: " + Object.keys(options).map((name) => `--${name}`).join(" "));
      console.log("--check-update refreshes Git tags and origin/main in a checkout; archive installs check published release metadata.");
      return 0;
    }
    const actions = [
      ["--status", values.status],
      ["--inventory", values.inventory],
      ["--uninstall", values.uninstall],
      ["--update", values.update],
      ["--run-auto-update", values["run-auto-update"]],
      ["--check-update", values["check-update"]],
      ["--run-control-job", values["run-control-job"]]
    ];
    const selectedActions = actions.filter(([, selected2]) => selected2).map(([name]) => name);
    if (selectedActions.length > 1)
      throw new Error(`Choose one primary action. Conflicting actions: ${selectedActions.join(", ")}`);
    const setupFlags = [
      ["--plugins", values.plugins],
      ["--instructions", values.instructions],
      ["--delivery", values.delivery],
      ["--refresh-native", values["refresh-native"]],
      ["--codex-subagent-model", values["codex-subagent-model"]],
      ["--codex-subagent-effort", values["codex-subagent-effort"]],
      ["--auto-update", values["auto-update"]],
      ["--no-auto-update", values["no-auto-update"]],
      ["--update-mode", values["update-mode"]],
      ["--dream", values.dream],
      ["--dream-model", values["dream-model"]],
      ["--dream-time", values["dream-time"]],
      ["--dream-command", values["dream-command"]]
    ];
    if (values.uninstall && values.tools !== void 0) {
      throw new Error("--tools cannot be combined with --uninstall; uninstall applies to all installed hosts");
    }
    if (values["dry-run"] && (values.update || values["run-auto-update"] || values["check-update"])) {
      throw new Error("--dry-run cannot be combined with --update, --run-auto-update or --check-update");
    }
    if ((values.update || values["run-auto-update"]) && values.tools !== void 0) {
      throw new Error("--tools cannot be combined with --update or --run-auto-update; update actions use the installed host selection");
    }
    if (values.uninstall)
      rejectActionFlags("--uninstall", setupFlags);
    if (values.update || values["run-auto-update"])
      rejectActionFlags(values.update ? "--update" : "--run-auto-update", setupFlags);
    if (values["check-update"])
      rejectActionFlags("--check-update", [["--tools", values.tools], ...setupFlags]);
    if (values["dream-model"] !== void 0 && values.dream === void 0) {
      throw new Error("--dream-model requires --dream");
    }
    if (values["dream-time"] !== void 0 && values.dream === void 0 && values["dream-command"] === void 0) {
      throw new Error("--dream-time requires --dream");
    }
    const recovery = values["recover-archive"];
    if (recovery !== void 0 && (!recovery || !values.update && !values["run-auto-update"] || !isArchiveInstall(repo) || archiveBackup(resolved(recovery)) !== resolved(repo))) {
      throw new Error("Invalid Agentkit archive recovery");
    }
    const paths = installPaths(recovery === void 0 ? repo : resolved(recovery));
    if (values["run-control-job"] !== void 0) {
      const jobId = values["run-control-job"];
      rejectActionFlags("--run-control-job", [["--tools", values.tools], ["--dry-run", values["dry-run"]], ...setupFlags]);
      requirePermanentSource(paths);
      const installedRoot = readJson(join43(paths.state, "installation.json")).repo;
      if (typeof installedRoot === "string" && resolved(installedRoot) !== resolved(repo)) {
        throw new Error("This Agentkit release does not match the recorded installation root.");
      }
      const result = await withWriterLock(paths.state, () => runVaultJob(vaultJobContext(repo), jobId, (choice) => "action" in choice ? applyInstallerChoice(paths, choice) : applyVaultChoice(paths, choice)), false, 3e4);
      console.log(JSON.stringify(result));
      return result?.status === "succeeded" ? 0 : 1;
    }
    if (values["auto-update"] && values["no-auto-update"])
      throw new Error("Choose either --auto-update or --no-auto-update");
    if (values["update-mode"] !== void 0 && values["update-mode"] !== "automatic" && values["update-mode"] !== "manual") {
      throw new Error("--update-mode requires automatic or manual");
    }
    const autoUpdate = values["update-mode"] === void 0 ? values["auto-update"] ? true : values["no-auto-update"] ? false : void 0 : values["update-mode"] === "automatic";
    if (values["auto-update"] && autoUpdate === false || values["no-auto-update"] && autoUpdate === true) {
      throw new Error(`--update-mode ${values["update-mode"]} conflicts with ${values["auto-update"] ? "--auto-update" : "--no-auto-update"}`);
    }
    const required = readText(join43(repo, ".node-version")).trim();
    if (!supportsNode(required))
      throw new Error(`Agentkit requires Node.js ${required} or a newer release in the same major version`);
    if (values["run-auto-update"]) {
      if (!updateScheduleEnabled(paths))
        return 0;
      if (recovery === void 0 && await queueScheduledControlUpdate({ repo: paths.repo, state: paths.state }))
        return 0;
      return await update(paths.repo, {
        automatic: true,
        archive: recovery !== void 0,
        state: paths.state,
        profiles: profileEnvironment(paths),
        loadTools: () => installedDeliveryTools(paths)
      });
    }
    if (values.update)
      return await update(paths.repo, {
        archive: recovery !== void 0,
        state: paths.state,
        tools: installedDeliveryTools(paths),
        profiles: profileEnvironment(paths)
      });
    if (values["check-update"]) {
      const message = isArchiveInstall(repo) ? await checkArchiveForUpdate(repo) : checkForUpdate(repo);
      if (message)
        console.log(message);
      return 0;
    }
    if (values.inventory) {
      rejectActionFlags("--inventory", [["--tools", values.tools], ["--dry-run", values["dry-run"]], ...setupFlags]);
      console.log(JSON.stringify(readInstallationInventory({ repo }), null, 2));
      return 0;
    }
    const writer = new InstallerFiles(paths.home, repo, paths.state, paths.data, values["dry-run"]);
    if (values.uninstall) {
      assertVaultScheduleOwnership(paths);
      await withWriterLock(paths.state, () => {
        uninstall(paths, writer);
        const receipt = join43(paths.state, "installation.json");
        if (readJson(receipt).repo === resolved(paths.repo))
          writer.removeFile(receipt);
      }, Boolean(values["dry-run"]));
      return 0;
    }
    requirePermanentSource(paths);
    const requestedTools = values.tools?.split(",");
    const unknown = requestedTools?.filter((tool) => !isTool(tool)) ?? [];
    if (unknown.length)
      throw new Error(`Unknown tools: ${unknown.sort().join(", ")}`);
    const selected = requestedTools ? new Set(requestedTools) : detectTools(paths);
    const mode = values.instructions;
    if (mode !== void 0 && mode !== "keep" && mode !== "append" && mode !== "replace") {
      throw new Error("--instructions requires keep, append or replace");
    }
    const delivery = values.delivery;
    if (delivery !== void 0 && delivery !== "links" && delivery !== "native")
      throw new Error("--delivery requires native or links");
    if (values.dream === "")
      throw new Error("--dream requires an agent name or none");
    const dream = values.dream !== void 0 || values["dream-command"] !== void 0 ? {
      runner: values.dream ?? "command",
      model: values["dream-model"],
      time: values["dream-time"],
      command: values["dream-command"]
    } : void 0;
    if (dream?.runner === "none")
      validateDream(dream, {});
    if (values.status) {
      const foreign = [...instructionFiles(paths, selected).keys()].filter((path3) => {
        const hostRoot = dirname14(path3);
        return foreignInstructions(path3, writer, hostRoot);
      });
      const step = await nextStep(paths, loadManifest(paths), {
        tools: values.tools,
        delivery,
        plugins: values.plugins,
        instructions: mode,
        dream,
        autoUpdate,
        refreshNative: values["refresh-native"],
        codexSubagents: values["codex-subagent-model"] !== void 0 || values["codex-subagent-effort"] !== void 0 ? { model: values["codex-subagent-model"], reasoningEffort: values["codex-subagent-effort"] } : void 0
      }, foreign, availableRunners(paths), selected);
      if (step.step === "done" && step.run_with.includes("--auto-update") && !isArchiveInstall(repo))
        requireAutomaticCheckout(repo);
      if (step.step === "done" && values["dry-run"])
        step.run_with.push("--dry-run");
      console.log(JSON.stringify(step, null, 2));
      return 0;
    }
    const requestedCodex = values["codex-subagent-model"] !== void 0 || values["codex-subagent-effort"] !== void 0 ? { model: values["codex-subagent-model"], reasoningEffort: values["codex-subagent-effort"] } : void 0;
    const codexModels = selected.has("codex") ? await listCodexModels() : [];
    validateRequestedCodexSubagentPreferences(requestedCodex ?? {}, codexModels);
    const codexSubagents = selected.has("codex") ? selectedCodexSubagentPreferences(writer, requestedCodex, codexModels) : void 0;
    if ((autoUpdate === true || autoUpdate === void 0 && updateScheduleEnabled(paths)) && !isArchiveInstall(repo)) {
      requireAutomaticCheckout(repo);
    }
    assertVaultScheduleOwnership(paths);
    await withWriterLock(paths.state, async () => {
      await install(paths, writer, selected, {
        plugins: values.plugins,
        mode,
        delivery,
        dream,
        refreshNative: values["refresh-native"],
        autoUpdate,
        codexSubagents
      });
      if (!values["dry-run"])
        writer.writeStateJson("installation.json", { repo: resolved(paths.repo) });
    }, Boolean(values["dry-run"]));
    return 0;
  } catch (error) {
    console.error(errorText(error));
    return 1;
  }
}
if (import.meta.main)
  process.exitCode = await main(process.argv.slice(2));
export {
  main
};
/*! Bundled license information:

smol-toml/dist/error.js:
smol-toml/dist/primitive.js:
smol-toml/dist/date.js:
smol-toml/dist/extract.js:
smol-toml/dist/util.js:
smol-toml/dist/struct.js:
smol-toml/dist/parse.js:
smol-toml/dist/stringify.js:
smol-toml/dist/index.js:
  (*!
   * Copyright (c) Squirrel Chat et al., All rights reserved.
   * SPDX-License-Identifier: BSD-3-Clause
   *
   * Redistribution and use in source and binary forms, with or without
   * modification, are permitted provided that the following conditions are met:
   *
   * 1. Redistributions of source code must retain the above copyright notice, this
   *    list of conditions and the following disclaimer.
   * 2. Redistributions in binary form must reproduce the above copyright notice,
   *    this list of conditions and the following disclaimer in the
   *    documentation and/or other materials provided with the distribution.
   * 3. Neither the name of the copyright holder nor the names of its contributors
   *    may be used to endorse or promote products derived from this software without
   *    specific prior written permission.
   *
   * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
   * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
   * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
   * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
   * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
   * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
   * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
   * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
   * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
   * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
   *)
*/
