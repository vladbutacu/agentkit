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

// .typescript-build/src/installer/control-maintenance.mjs
import { dirname as dirname3, join as join7, resolve as resolve6 } from "node:path";

// .typescript-build/src/installer/control-service.mjs
import { createHash as createHash2 } from "node:crypto";
import { chmodSync as chmodSync2, existsSync as existsSync3, lstatSync as lstatSync2, mkdirSync as mkdirSync2, readFileSync as readFileSync2, realpathSync as realpathSync3, rmSync as rmSync2, rmdirSync, writeFileSync as writeFileSync2 } from "node:fs";
import { basename as basename2, dirname as dirname2, isAbsolute as isAbsolute3, join as join4, resolve as resolve5 } from "node:path";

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
function pathKey(options = {}) {
  const {
    env = process.env,
    platform = process.platform
  } = options;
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
function getCwd(options) {
  if (isUrl(options.cwd)) {
    return options.cwd.protocol === "file:" ? url.fileURLToPath(options.cwd.href) : null;
  }
  return options.cwd ?? process.cwd();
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
function isExecutable(file, pathExt, withoutPathExt) {
  const stat2 = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat2 || !stat2.isFile()) {
    return false;
  }
  if (!isWin) {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  return withoutPathExt || pathExt.some((ext) => ext === "" || file.toLowerCase().endsWith(ext.toLowerCase()));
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
    const file = extensions.map((ext) => base + ext).find((candidate) => isExecutable(candidate, pathExt, withoutPathExt));
    if (file) {
      return file;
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
function isBatchFile(file) {
  return Boolean(file) && isBatchFileRegExp.test(file);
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
  [parsed.command, parsed.commandFile, parsed.executableFile].filter(Boolean).forEach((file) => assertValidCommand(file));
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
function parse(command, args, options) {
  if (args && !Array.isArray(args)) {
    options = args;
    args = null;
  }
  args = args ? args.slice(0) : [];
  options = Object.assign({}, options);
  const parsed = {
    command,
    args,
    options,
    commandFile: void 0,
    executableFile: void 0,
    original: {
      command,
      args
    }
  };
  return options.shell ? parsed : parseNonShell(parsed);
}

// node_modules/cross-spawn/src/index.js
function spawnSync(command, args, options) {
  const parsed = parse(command, args, options);
  return cp.spawnSync(parsed.command, parsed.args, parsed.options);
}

// .typescript-build/hooks/runtime/process.mjs
function executable(command, searchPath = process.env.PATH) {
  const extensions = process.platform === "win32" && !/\.[^/\\]+$/.test(command) ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  for (const directory of (searchPath ?? "").split(delimiter).filter(Boolean)) {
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
function spawnOnHost(command, args, options) {
  if (process.platform !== "win32")
    return spawnSync2(command, args, options);
  const program = executable(command) ?? command;
  if (isWindowsExecutable(program))
    return spawnSync2(program, args, options);
  if ([program, ...args].some((argument) => /[\r\n]/.test(argument))) {
    throw new Error("Windows command interpreters cannot safely receive multiline arguments.");
  }
  return spawnSync(program, [...args], options);
}

// .typescript-build/src/installer/installer-commands.mjs
function run(command, args) {
  const result = runStatus(command, args);
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${command}${result.diagnostic ? `: ${result.diagnostic}` : ""}`, {
      cause: result.error
    });
  }
  return result.stdout.trim();
}
function runStatus(command, args) {
  const result = spawnOnHost(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 6e5,
    windowsHide: true
  });
  const diagnostic = result.error ? `spawn error ${"code" in result.error ? String(result.error.code) : "unknown"}` : result.stderr.trim().replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@").replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
  return { status: result.status ?? -1, stdout: result.stdout ?? "", diagnostic, error: result.error };
}

// .typescript-build/src/installer/files.mjs
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync as statSync2, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve as resolve2, sep } from "node:path";

// .typescript-build/hooks/runtime/value.mjs
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

// .typescript-build/src/installer/files.mjs
function resolved(path3) {
  try {
    return realpathSync(path3);
  } catch {
    return resolve2(path3);
  }
}

// .typescript-build/src/installer/node-runtime.mjs
function stableNode(execPath = process.execPath, onPath = executable("node")) {
  const current = resolved(execPath);
  const cellar = /^(.*)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/.exec(current);
  const candidates = [onPath, cellar ? `${cellar[1]}/opt/${cellar[2]}/bin/node` : void 0];
  return candidates.find((candidate) => Boolean(candidate) && resolved(candidate) === current) ?? execPath;
}

// .typescript-build/src/installer/control-task-xml.mjs
function controlTaskXml(definition, marker2, maintenance) {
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
<RegistrationInfo><Description>${xml(marker2)}</Description></RegistrationInfo>
<Triggers>${triggers}</Triggers>
<Principals><Principal id="Author"><UserId>${xml(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><ExecutionTimeLimit>PT0S</ExecutionTimeLimit>${recovery}<Enabled>true</Enabled><StartWhenAvailable>true</StartWhenAvailable></Settings>
<Actions Context="Author"><Exec><Command>${xml(definition.program)}</Command><Arguments>${xml(argumentsText).replaceAll('"', "&quot;")}</Arguments></Exec></Actions>
</Task>
`;
}

// .typescript-build/hooks/telemetry/service-transport.mjs
import { constants as constants2 } from "node:fs";
import { chmod, lstat, mkdir, open, rename, rm, stat } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { join as join2, resolve as resolve3 } from "node:path";
var recordName = "dashboard-service.json";
var rememberedBrowserFile = "browser-trust.json";
var keyName = "dashboard-service.key";
function dashboardInstallationStateDirectory(env = process.env) {
  return join2(resolve3(env.XDG_STATE_HOME ?? join2(homedir(), ".local", "state")), "agentkit");
}
function dashboardServiceDirectory(env = process.env) {
  const installationStateDirectory = dashboardInstallationStateDirectory(env);
  if (process.platform === "win32") {
    const identity = createHash("sha256").update(resolve3(installationStateDirectory)).digest("hex").slice(0, 16);
    return join2(env.LOCALAPPDATA ?? join2(homedir(), "AppData", "Local"), "Agentkit", "dashboard-service", identity);
  }
  return join2(installationStateDirectory, "dashboard-service");
}
function endpointFor(directory) {
  const stableDirectory = resolve3(directory);
  const identity = createHash("sha256").update(`${process.platform}:${stableDirectory}`).digest("hex").slice(0, 32);
  if (process.platform === "win32")
    return `\\\\.\\pipe\\agentkit-dashboard-${identity}`;
  const privatePath = join2(stableDirectory, "dashboard-service.sock");
  return Buffer.byteLength(privatePath) < 100 ? privatePath : join2("/tmp", `agentkit-dashboard-${identity}.sock`);
}
async function readRegularFile(path3, maximumBytes = 2048) {
  const before = await lstat(path3);
  if (!before.isFile() || before.isSymbolicLink())
    throw new Error("Dashboard service state is invalid.");
  const flags = constants2.O_RDONLY | (process.platform === "win32" ? 0 : constants2.O_NOFOLLOW);
  const file = await open(path3, flags);
  try {
    const opened = await file.stat();
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || opened.size > maximumBytes)
      throw new Error("Dashboard service state is invalid.");
    return await file.readFile();
  } finally {
    await file.close();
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
  const directory = resolve3(stateDirectory);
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
  const metadataPath = join2(directory, recordName);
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
  const directory = resolve3(stateDirectory);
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
  const metadataPath = join2(directory, recordName);
  const metadata = await readRegularFile(metadataPath).then((value) => JSON.parse(value.toString("utf8"))).catch((error) => {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  });
  const keyPath = join2(directory, keyName);
  const key = await readRegularFile(keyPath, 32).catch((error) => {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  });
  if (key && key.length !== 32)
    throw new Error("Dashboard service authentication is invalid.");
  const rememberedPath = join2(directory, rememberedBrowserFile);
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

// .typescript-build/hooks/runtime/tool-paths.mjs
import { existsSync as existsSync2, realpathSync as realpathSync2, readdirSync as readdirSync2, statSync as statSync3 } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { isAbsolute as isAbsolute2, join as join3, parse as parse2, relative as relative2, resolve as resolve4, sep as sep2 } from "node:path";
function resolved2(path3) {
  try {
    return realpathSync2(path3);
  } catch {
    return resolve4(path3);
  }
}
function within(path3, root) {
  const suffix = relative2(root, path3);
  return !isAbsolute2(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep2}`);
}
function customKiroProfile(home, configured) {
  if (!configured || !isAbsolute2(configured))
    return void 0;
  const profile = resolved2(configured);
  if (profile === parse2(profile).root || within(resolved2(home), profile) || profile === resolved2(join3(home, ".kiro")))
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
function installPaths(repo) {
  const home = homedir2();
  const env = process.env;
  const config = resolve4(env.XDG_CONFIG_HOME ?? join3(home, ".config"));
  const state = join3(resolve4(env.XDG_STATE_HOME ?? join3(home, ".local", "state")), "agentkit");
  const data = join3(resolve4(env.XDG_DATA_HOME ?? join3(home, ".local", "share")), "agentkit");
  const codex = resolve4(env.CODEX_HOME ?? join3(home, ".codex"));
  const claude = resolve4(env.CLAUDE_CONFIG_DIR ?? join3(home, ".claude"));
  const vibe = profileHome(home, env.VIBE_HOME, join3(home, ".vibe"));
  const toolPaths = {
    codex,
    claude,
    "kiro-ide": join3(home, ".kiro"),
    "kiro-cli": join3(home, ".kiro"),
    crew: join3(home, ".kiro", "crew"),
    cursor: join3(home, ".cursor"),
    kilo: join3(home, ".kilo"),
    opencode: join3(config, "opencode"),
    vibe,
    freehand: resolve4(env.FREEHAND_HOME || join3(home, ".freehand")),
    pi: profileHome(home, env.PI_CODING_AGENT_DIR, join3(home, ".pi", "agent"))
  };
  const kiroCliProfile = customKiroProfile(home, env.KIRO_HOME);
  return { repo, home, config, state, data, tools: toolPaths, ...kiroCliProfile ? { kiroCliProfile } : {} };
}

// .typescript-build/src/installer/paths.mjs
function profileEnvironment({ tools: tools2 }) {
  return { VIBE_HOME: tools2.vibe, FREEHAND_HOME: tools2.freehand, PI_CODING_AGENT_DIR: tools2.pi };
}

// .typescript-build/src/installer/control-service.mjs
function serviceRuntime(paths) {
  const normalizedEnvironment = {
    ...process.env,
    XDG_STATE_HOME: dirname2(paths.state),
    LOCALAPPDATA: process.env.LOCALAPPDATA ?? join4(paths.home, "AppData", "Local")
  };
  const directory = process.platform === "win32" ? dashboardServiceDirectory(normalizedEnvironment) : join4(paths.state, "dashboard-service");
  return {
    assertStopped: () => assertDashboardServiceStopped(directory),
    removeState: () => removeDashboardServiceState(directory)
  };
}
var marker = "Agentkit Control managed service";
var quotePlist = (value) => `<string>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</string>`;
var quoteSystemd = (value) => JSON.stringify(value.replaceAll("%", "%%").replaceAll("$", "$$"));
function canonicalPath(path3) {
  try {
    return realpathSync3(path3);
  } catch {
    const parent = dirname2(path3);
    if (parent === path3)
      return resolve5(path3);
    return join4(canonicalPath(parent), basename2(path3));
  }
}
function controlServiceDefinition(paths, platform = process.platform) {
  const directory = join4(paths.state, "control-service");
  const id = createHash2("sha256").update(resolve5(paths.state)).digest("hex").slice(0, 12);
  const label = `io.github.vladbutacu.agentkit.control.${id}`;
  const task = `Agentkit Control ${id}`;
  const unit = `agentkit-control-${id}`;
  let registration;
  let shortcut;
  if (platform === "darwin") {
    registration = join4(paths.home, "Library", "LaunchAgents", `${label}.plist`);
    shortcut = join4(paths.home, "Applications", "Agentkit Control.app");
  } else if (platform === "win32") {
    registration = join4(directory, "task.xml");
    shortcut = join4(paths.home, "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", `Agentkit Control ${id}.cmd`);
  } else {
    registration = join4(paths.config, "systemd", "user", `${unit}.service`);
    shortcut = join4(dirname2(paths.data), "applications", `agentkit-control-${id}.desktop`);
  }
  return {
    platform,
    id,
    label,
    task,
    unit,
    directory,
    launcher: join4(directory, "launcher.mjs"),
    record: join4(directory, "service-registration.json"),
    program: stableNode(),
    args: [join4(directory, "launcher.mjs"), "--service"],
    registration,
    shortcut
  };
}
function writePrivate(path3, value, mode) {
  mkdirSync2(dirname2(path3), { recursive: true, mode: 448 });
  writeFileSync2(path3, value, { mode });
  chmodSync2(path3, mode);
}
function readRecord(definition) {
  const file = lstatSync2(definition.record, { throwIfNoEntry: false });
  if (!file)
    return void 0;
  try {
    if (!file.isFile() || file.size > 64 * 1024)
      throw new Error("Invalid ownership file");
    const record = JSON.parse(readFileSync2(definition.record, "utf8"));
    if (typeof record !== "object" || record === null || Array.isArray(record))
      throw new Error("Invalid ownership record");
    return record;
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
function taskXml(definition) {
  return controlTaskXml(definition, `${marker}:${definition.id}`);
}
function plist(definition, runtime = definition.program) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key>${quotePlist(definition.label)}<key>ProgramArguments</key><array>${[runtime, ...definition.args].map(quotePlist).join("")}</array><key>EnvironmentVariables</key><dict><key>AGENTKIT_CONTROL_OWNER</key>${quotePlist(definition.id)}</dict><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key>${quotePlist(join4(dirname2(definition.directory), "control-service.log"))}<key>StandardErrorPath</key>${quotePlist(join4(dirname2(definition.directory), "control-service.log"))}</dict></plist>
`;
}
function unitFile(definition) {
  return `# ${marker}:${definition.id}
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
  const line = `# ${marker}:${definition.id}`;
  if (definition.platform === "darwin") {
    const app = definition.shortcut;
    const command = [definition.program, definition.launcher, "--open"].map((value) => `'${value.replaceAll("'", "'\\''")}'`).join(" ");
    return [
      { path: join4(app, "Contents", "Info.plist"), content: `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleName</key><string>Agentkit Control</string><key>CFBundleIdentifier</key><string>${definition.label}.shortcut</string><key>CFBundleExecutable</key><string>Agentkit Control</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>
`, mode: 384 },
      { path: join4(app, "Contents", "MacOS", "Agentkit Control"), content: `#!/bin/sh
${line}
exec ${command}
`, mode: 448 }
    ];
  }
  if (definition.platform === "win32") {
    const args2 = [definition.program, definition.launcher, "--open"].map((value) => `"${value}"`).join(" ");
    return [{ path: definition.shortcut, content: `@echo off\r
rem ${marker}:${definition.id}\r
start "" ${args2}\r
`, mode: 384 }];
  }
  const args = [definition.program, definition.launcher, "--open"].map((value) => value.replaceAll("\\", "\\\\").replaceAll(" ", "\\s")).join(" ");
  return [{ path: definition.shortcut, content: `[Desktop Entry]
Type=Application
Name=Agentkit Control
Comment=${line}
Exec=${args}
Terminal=false
Categories=Utility;
`, mode: 384 }];
}
function prepare(paths, definition, preserveEnvironment) {
  mkdirSync2(definition.directory, { recursive: true, mode: 448 });
  chmodSync2(definition.directory, 448);
  const environment = {
    XDG_STATE_HOME: dirname2(paths.state),
    XDG_CONFIG_HOME: paths.config,
    XDG_DATA_HOME: dirname2(paths.data),
    CODEX_HOME: paths.tools.codex,
    CLAUDE_CONFIG_DIR: paths.tools.claude,
    ...profileEnvironment(paths),
    LOCALAPPDATA: process.env.LOCALAPPDATA ?? join4(paths.home, "AppData", "Local")
  };
  const old = readRecord(definition);
  if (old && (old.owner !== marker || old.id !== definition.id || old.platform !== definition.platform)) {
    throw new Error("Agentkit Control service state belongs to another installation.");
  }
  if (preserveEnvironment && isRecord(old?.environment)) {
    for (const [name, value] of Object.entries(old.environment)) {
      if (Object.hasOwn(environment, name) && typeof value === "string" && isAbsolute3(value))
        environment[name] = value;
    }
  }
  if (definition.platform === "darwin") {
    environment.PATH = "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin";
  }
  const record = {
    owner: marker,
    id: definition.id,
    repo: resolved(paths.repo),
    runtime: definition.program,
    environment,
    registration: definition.registration,
    shortcut: definition.shortcut,
    platform: definition.platform
  };
  const source = launcherSource(definition);
  if (existsSync3(definition.launcher) && readFileSync2(definition.launcher, "utf8") !== source) {
    throw new Error("Refusing to replace an unowned Agentkit Control launcher.");
  }
  writePrivate(definition.record, `${JSON.stringify(record, null, 2)}
`, 384);
  writePrivate(definition.launcher, source, 384);
  if (definition.platform === "win32")
    writePrivate(definition.registration, taskXml(definition), 384);
}
function preflightInstall(paths, definition, command) {
  const record = readRecord(definition);
  if (record && (record.owner !== marker || record.id !== definition.id || record.platform !== definition.platform || record.registration !== definition.registration || record.shortcut !== definition.shortcut)) {
    throw new Error("Agentkit Control service state belongs to another installation.");
  }
  const previousRuntime = typeof record?.runtime === "string" && isAbsolute3(record.runtime) ? record.runtime : void 0;
  if (record && !previousRuntime)
    throw new Error("Agentkit Control runtime ownership record is invalid.");
  const source = launcherSource(definition);
  if (existsSync3(definition.launcher) && readFileSync2(definition.launcher, "utf8") !== source) {
    throw new Error("Refusing to replace an unowned Agentkit Control launcher.");
  }
  if (definition.platform !== "win32" && existsSync3(definition.registration)) {
    const current = readFileSync2(definition.registration, "utf8");
    const owned = definition.platform === "darwin" ? current === plist(definition, previousRuntime ?? definition.program) : current.includes(`${marker}:${definition.id}`);
    if (!owned)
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
    if (existsSync3(definition.registration) && !readFileSync2(definition.registration, "utf8").includes(`${marker}:${definition.id}`)) {
      throw new Error("The local Task Scheduler definition is not owned by this installation.");
    }
    const tasks = command("schtasks", ["/Query", "/FO", "CSV", "/NH"]);
    const exists = tasks.split(/\r?\n/).some((line) => {
      const name = /^"?([^",]+)"?,/.exec(line)?.[1]?.replace(/^\\+/, "").toLowerCase();
      return name === definition.task.toLowerCase();
    });
    if (exists) {
      const current = command("schtasks", ["/Query", "/TN", definition.task, "/XML"]);
      if (!current.includes(`${marker}:${definition.id}`))
        throw new Error("A Windows task with this name is not owned by this Agentkit installation.");
    }
  }
  const shortcuts = shortcutFiles(definition);
  if (definition.platform === "darwin" && existsSync3(definition.shortcut) && !existsSync3(join4(definition.shortcut, "Contents", "Info.plist"))) {
    throw new Error(`Refusing to modify an unowned Agentkit Control shortcut: ${definition.shortcut}`);
  }
  for (const file of shortcuts) {
    if (existsSync3(file.path)) {
      const current = readFileSync2(file.path, "utf8");
      if (!current.includes(`${marker}:${definition.id}`) && !current.includes(definition.label)) {
        throw new Error(`Refusing to replace an unowned Agentkit Control shortcut: ${file.path}`);
      }
    }
  }
  return previousRuntime;
}
function assertOwned(definition, command, strictFiles) {
  const record = readRecord(definition);
  if (!record)
    return false;
  if (record.owner !== marker || record.id !== definition.id || record.platform !== definition.platform || record.registration !== definition.registration || record.shortcut !== definition.shortcut) {
    throw new Error("Agentkit Control service ownership check failed. Refusing to modify registrations.");
  }
  if (definition.platform !== "win32" && existsSync3(definition.registration)) {
    const content = readFileSync2(definition.registration, "utf8");
    const owned = definition.platform === "darwin" ? content === plist(definition, String(record.runtime)) : content.includes(`${marker}:${definition.id}`);
    if (!owned) {
      throw new Error("The existing Agentkit Control service definition is not owned by this installation.");
    }
  }
  if (definition.platform === "win32") {
    const output = command("schtasks", ["/Query", "/TN", definition.task, "/XML"]);
    if (!output.includes(`${marker}:${definition.id}`))
      throw new Error("The Windows task is not owned by this installation.");
  }
  if (strictFiles && definition.platform === "darwin") {
    try {
      verifyLoadedLaunchAgent(definition, command, String(record.runtime));
    } catch (error) {
      if (!serviceAbsentError(error))
        throw error;
    }
  }
  if (strictFiles) {
    if (existsSync3(definition.launcher) && !readFileSync2(definition.launcher, "utf8").includes(marker)) {
      throw new Error("The Agentkit Control launcher is not owned by this installation.");
    }
    if (definition.platform === "win32" && existsSync3(definition.registration) && !readFileSync2(definition.registration, "utf8").includes(`${marker}:${definition.id}`)) {
      throw new Error("The local Task Scheduler definition is not owned by this installation.");
    }
    for (const file of shortcutFiles(definition)) {
      if (existsSync3(file.path)) {
        const content = readFileSync2(file.path, "utf8");
        if (!content.includes(`${marker}:${definition.id}`) && !content.includes(definition.label)) {
          throw new Error(`The Agentkit Control shortcut is not owned by this installation: ${file.path}`);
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
  const block = /^\s*arguments\s*=\s*\{\s*\r?\n([\s\S]*?)^\s*\}/m.exec(output)?.[1];
  const args = block?.split(/\r?\n/).map((line) => line.trim().replace(/^"|"$/g, "")).filter(Boolean);
  const expectedArgs = [runtime, ...definition.args];
  const samePath = (left, right) => Boolean(left) && (process.platform === "win32" ? canonicalPath(left).toLowerCase() === canonicalPath(right).toLowerCase() : canonicalPath(left) === canonicalPath(right));
  const argsMatch = args?.length === expectedArgs.length && args.every((value, index) => index < 2 ? samePath(value, expectedArgs[index]) : value === expectedArgs[index]);
  if (!samePath(source, definition.registration) || !samePath(program, runtime) || !argsMatch) {
    throw new Error(`The loaded LaunchAgent is not owned by this installation: ${definition.label}`);
  }
}
function installShortcut(definition) {
  for (const file of shortcutFiles(definition)) {
    if (existsSync3(file.path)) {
      const current = readFileSync2(file.path, "utf8");
      if (!current.includes(`${marker}:${definition.id}`) && !current.includes(definition.label)) {
        throw new Error(`Refusing to replace an unowned Agentkit Control shortcut: ${file.path}`);
      }
    }
    writePrivate(file.path, file.content, file.mode);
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
  rmSync2(definition.registration, { force: true });
  if (definition.platform === "linux")
    command("systemctl", ["--user", "daemon-reload"]);
  for (const file of shortcutFiles(definition)) {
    if (existsSync3(file.path)) {
      const content = readFileSync2(file.path, "utf8");
      if (!content.includes(`${marker}:${definition.id}`) && !content.includes(definition.label)) {
        throw new Error(`Refusing to remove an unowned Agentkit Control shortcut: ${file.path}`);
      }
      rmSync2(file.path, { force: true });
    }
  }
  rmSync2(definition.launcher, { force: true });
  rmSync2(definition.record, { force: true });
  if (definition.platform === "darwin") {
    for (const directory of [join4(definition.shortcut, "Contents", "MacOS"), join4(definition.shortcut, "Contents"), definition.shortcut]) {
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
function startupState(definition, command) {
  if (definition.platform === "darwin") {
    const output = command("launchctl", ["print-disabled", `gui/${process.getuid?.() ?? 0}`]);
    const entry = output.split(/\r?\n/).find((line) => line.trim().startsWith(`"${definition.label}"`));
    if (!entry)
      return true;
    if (/=>\s*(disabled|true|1)\s*$/i.test(entry))
      return false;
    if (/=>\s*(enabled|false|0)\s*$/i.test(entry))
      return true;
    return null;
  }
  if (definition.platform === "win32") {
    const xml = command("schtasks", ["/Query", "/TN", definition.task, "/XML"]);
    const settings = /<Settings>([\s\S]*?)<\/Settings>/i.exec(xml)?.[1];
    const enabled = /<Enabled>\s*(true|false)\s*<\/Enabled>/i.exec(settings ?? "")?.[1]?.toLowerCase();
    return enabled === void 0 ? null : enabled === "true";
  }
  const unit = `${definition.unit}.service`;
  const state = command("systemctl", ["--user", "show", unit, "--property=UnitFileState", "--value"]).trim();
  if (state === "enabled")
    return true;
  return ["enabled-runtime", "disabled"].includes(state) ? false : null;
}
async function readControlServiceSettings(paths, platform = process.platform, command = run) {
  const status = await controlServiceAction("status", paths, platform, command);
  const definition = controlServiceDefinition(paths, platform);
  let startAtLogin = null;
  if (status.installed && lstatSync2(definition.registration, { throwIfNoEntry: false })?.isFile()) {
    try {
      startAtLogin = startupState(definition, command);
    } catch {
    }
  }
  return { ...status, startAtLogin };
}
async function setControlServiceStartup(enabled, paths, platform = process.platform, command = run) {
  const definition = controlServiceDefinition(paths, platform);
  if (!assertOwned(definition, command, true) || !lstatSync2(definition.registration, { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Set up the owned Agentkit Control service before changing startup.");
  }
  const previous = startupState(definition, command);
  if (previous === null)
    throw new Error("Could not verify the current startup setting.");
  if (previous !== enabled) {
    if (platform === "darwin")
      command("launchctl", [enabled ? "enable" : "disable", `gui/${process.getuid?.() ?? 0}/${definition.label}`]);
    else if (platform === "win32")
      command("schtasks", ["/Change", "/TN", definition.task, enabled ? "/ENABLE" : "/DISABLE"]);
    else
      command("systemctl", ["--user", enabled ? "enable" : "disable", `${definition.unit}.service`]);
  }
  const status = await readControlServiceSettings(paths, platform, command);
  if (status.startAtLogin !== enabled)
    throw new Error("Could not verify the new startup setting.");
  return status;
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
  let owned;
  try {
    owned = assertOwned(definition, command, action !== "status");
  } catch (error) {
    if (action === "status")
      return { installed: false, running: false };
    throw error;
  }
  if (action === "status") {
    if (!owned)
      return { installed: false, running: false };
    try {
      const output = platformCommand(definition, action, command);
      const running = platform === "linux" ? output.trim() === "active" : platform === "darwin" ? /state\s*=\s*running/i.test(output) : /status:\s*running/i.test(output);
      return { installed: true, running };
    } catch {
      return { installed: true, running: false };
    }
  }
  if (!owned)
    return;
  platformCommand(definition, action, command);
  if (action === "stop" || action === "remove") {
    if (platform === "darwin") {
      const record = readRecord(definition);
      await waitForLaunchAgentStop(definition, command, String(record?.runtime ?? definition.program), lifecycle.assertStopped);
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

// .typescript-build/src/installer/control-worker-dispatch.mjs
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join5 } from "node:path";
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
function dispatchWindows(paths, kind, args, id, command) {
  if (!taskIdPattern.test(id) || args.some((arg) => /["\u0000-\u001f]/.test(arg)))
    throw new Error("Invalid Control worker arguments.");
  const name = taskName(kind, id);
  const definition = controlServiceDefinition(paths, "win32");
  const file = join5(paths.state, `control-${kind}-${id}.xml`);
  const quoted = [...args, id].map((arg) => /[ \t]/.test(arg) ? `"${arg.replace(/\\+$/, "$&$&")}"` : arg).join(" ");
  writeFileSync3(file, controlTaskXml(definition, name, quoted), { flag: "wx", mode: 384 });
  let created = false;
  try {
    command("schtasks", ["/Create", "/TN", name, "/XML", file]);
    created = true;
    command("schtasks", ["/Run", "/TN", name]);
  } catch (error) {
    if (created)
      deleteControlWorkerTask(kind, id, command);
    throw error;
  } finally {
    rmSync3(file, { force: true });
  }
}
function dispatchControlWorker(paths, kind, args, options = {}) {
  const { platform = process.platform, command = run, id = randomUUID(), env = [], onError = () => {
  } } = options;
  if (platform === "win32")
    return dispatchWindows(paths, kind, args, id, command);
  if (platform === "linux") {
    command("systemd-run", ["--user", "--collect", "--quiet", ...env, "--", process.execPath, ...args]);
    return;
  }
  const child = spawn(process.execPath, args, { cwd: paths.state, detached: true, stdio: ["ignore", "ignore", "inherit"] });
  child.once("error", onError);
  child.unref();
}

// .typescript-build/src/installer/updates/writer-lock.mjs
import { existsSync as existsSync4, mkdirSync as mkdirSync3, mkdtempSync as mkdtempSync2, readdirSync as readdirSync3, renameSync as renameSync2, rmSync as rmSync4, rmdirSync as rmdirSync2, unlinkSync as unlinkSync2, writeFileSync as writeFileSync4 } from "node:fs";
import { basename as basename3, join as join6 } from "node:path";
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
  mkdirSync3(state, { recursive: true });
  const path3 = join6(state, "update.lock");
  const candidate = mkdtempSync2(join6(state, ".update-lock-"));
  const nonce = basename3(candidate);
  const owner = `${process.pid}-${nonce}`;
  return withCleanup(`update lock candidate at ${candidate}`, () => {
    writeFileSync4(join6(candidate, owner), "");
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        renameSync2(candidate, path3);
        return {
          path: path3,
          release: () => {
            unlinkSync2(join6(path3, owner));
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
        previous = readdirSync3(path3);
      } catch (error) {
        if (error.code !== "ENOENT")
          throw error;
        continue;
      }
      if (previous.some((marker2) => {
        const pid = /^(\d+)-\.update-lock-[a-zA-Z0-9]+$/.exec(marker2)?.[1];
        return !pid || Number(pid) < 1 || processRunning(Number(pid));
      }))
        return void 0;
      for (const marker2 of previous)
        rmSync4(join6(path3, marker2), { force: true });
      removeEmptyLock(path3, true);
    }
    return void 0;
  }, () => rmSync4(candidate, { recursive: true, force: true }));
}

// .typescript-build/src/installer/control-maintenance.mjs
function dispatchControlMaintenance(paths, action, platform = process.platform, command = run) {
  const entry = join7(paths.repo, "hooks", "runtime", "control-service.mjs");
  const args = [entry, "--maintenance", action, paths.state];
  dispatchControlWorker(paths, "maintenance", args, {
    platform,
    command,
    env: [`--setenv=XDG_CONFIG_HOME=${paths.config}`, `--setenv=XDG_DATA_HOME=${dirname3(paths.data)}`],
    onError: () => console.error("Could not start Agentkit Control maintenance.")
  });
}

// .typescript-build/hooks/telemetry/control-settings-routes.mjs
import { isRecord as isRecord2 } from "../runtime/value.mjs";
import { managedInstallationRoot } from "./inventory.mjs";
var defaultOperations = {
  resolveRoot: managedInstallationRoot,
  readService: readControlServiceSettings,
  setStartup: setControlServiceStartup,
  dispatch: dispatchControlMaintenance
};
var unavailable = { installed: false, running: false, startAtLogin: null };
function startupChoice(value) {
  if (isRecord2(value) && Object.keys(value).length === 1 && typeof value.startAtLogin === "boolean") {
    return value.startAtLogin;
  }
}
function maintenanceChoice(value) {
  if (isRecord2(value) && Object.keys(value).length === 2 && value.confirmed === true && (value.action === "repair" || value.action === "remove"))
    return value.action;
}
async function controlSettingsRoute(request, path3, origin, readBody, state, afterReply, ops = defaultOperations) {
  const isSettings = path3 === "/api/control/settings";
  const read = isSettings && request.method === "GET";
  const write = isSettings && request.method === "PUT";
  const maintain = path3 === "/api/control/service" && request.method === "POST";
  if (!read && !write && !maintain)
    return;
  if (!read && request.headers.origin !== origin) {
    return { status: 403, body: { error: "Open Agentkit Control to make changes." } };
  }
  const input = read ? void 0 : await readBody(request);
  const startup = startupChoice(input);
  const action = maintenanceChoice(input);
  if (write && startup === void 0 || maintain && !action) {
    return { status: 400, body: { error: write ? "Choose whether Control starts at login." : "Confirm a repair or removal of the local service." } };
  }
  const installPath = ops.resolveRoot(state) ?? null;
  const supported = installPath !== null && ["darwin", "linux", "win32"].includes(process.platform);
  if (!supported || !installPath) {
    return read ? { status: 200, body: { installPath, supported, service: unavailable } } : { status: 409, body: { error: "Set up Agentkit Control in its permanent installation first." } };
  }
  const paths = installPaths(installPath);
  if (state)
    paths.state = state;
  try {
    const service = await ops.readService(paths);
    if (read)
      return { status: 200, body: { installPath, supported, service } };
    if (!service.installed)
      return { status: 409, body: { error: "Agentkit Control does not have an owned service to change." } };
    if (startup !== void 0) {
      const lock = acquireWriterLock(paths.state);
      if (!lock)
        return { status: 409, body: { error: "Wait for the other Agentkit operation to finish." } };
      try {
        return { status: 200, body: { installPath, supported, service: await ops.setStartup(startup, paths) } };
      } finally {
        lock.release();
      }
    }
    if (!action || !afterReply)
      return { status: 409, body: { error: "Service maintenance is unavailable from this launch." } };
    afterReply(() => {
      try {
        ops.dispatch(paths, action);
      } catch {
        console.error("Could not queue Agentkit Control maintenance.");
      }
    });
    return { status: 202, body: { accepted: true } };
  } catch {
    return { status: 409, body: { error: "Could not verify or change the owned Agentkit Control service." } };
  }
}
export {
  controlSettingsRoute
};
