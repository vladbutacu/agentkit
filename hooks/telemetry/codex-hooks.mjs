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
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) {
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
function spawn(command, args, options) {
  const parsed = parse(command, args, options);
  return cp.spawn(parsed.command, parsed.args, parsed.options);
}

// .typescript-build/hooks/telemetry/codex-hooks.mjs
import { homedir } from "node:os";
import { isRecord } from "../runtime/value.mjs";
var timeoutMs = 5e3;
var maxOutputChars = 4 * 1024 * 1024;
var pluginId = "agentkit@agentkit";
function summarizeCodexHooks(response) {
  if (!isRecord(response) || !isRecord(response.result) || !Array.isArray(response.result.data))
    return { status: "unknown" };
  const seen = /* @__PURE__ */ new Map();
  for (const entry of response.result.data) {
    if (!isRecord(entry) || !Array.isArray(entry.hooks))
      continue;
    for (const hook of entry.hooks) {
      if (!isRecord(hook) || hook.pluginId !== pluginId || typeof hook.key !== "string" || typeof hook.trustStatus !== "string")
        continue;
      seen.set(hook.key, hook.trustStatus);
    }
  }
  if (!seen.size)
    return { status: "unknown" };
  const pending = [...seen.values()].filter((status) => status === "untrusted" || status === "modified").length;
  return pending ? { status: "needs-review", total: seen.size, pending } : { status: "trusted", total: seen.size };
}
function readCodexHookTrust(command = "codex") {
  return new Promise((resolve) => {
    let output = "";
    let received = 0;
    let listed = false;
    let result;
    let forceTimer;
    const child = (() => {
      try {
        return spawn(command, ["app-server"], { cwd: homedir(), stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
      } catch {
        return void 0;
      }
    })();
    if (!child) {
      resolve({ status: "unknown" });
      return;
    }
    const finish = (value) => {
      if (result !== void 0)
        return;
      result = value;
      child.stdin.end();
      child.kill();
      forceTimer = setTimeout(() => {
        if (child.exitCode === null)
          child.kill("SIGKILL");
      }, 250);
    };
    const timer = setTimeout(() => finish({ status: "unknown" }), timeoutMs);
    child.on("error", () => finish({ status: "unknown" }));
    child.stdin.on("error", () => finish({ status: "unknown" }));
    child.once("close", () => {
      clearTimeout(timer);
      if (forceTimer)
        clearTimeout(forceTimer);
      resolve(result ?? { status: "unknown" });
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (result !== void 0)
        return;
      received += chunk.length;
      if (received > maxOutputChars) {
        finish({ status: "unknown" });
        return;
      }
      output += chunk;
      for (; ; ) {
        const end = output.indexOf("\n");
        if (end < 0)
          break;
        const line = output.slice(0, end);
        output = output.slice(end + 1);
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (!isRecord(message))
          continue;
        if (message.id === 1 && !listed) {
          listed = true;
          child.stdin.write(`${JSON.stringify({ method: "initialized" })}
`);
          child.stdin.write(`${JSON.stringify({ id: 2, method: "hooks/list", params: { cwds: [homedir()] } })}
`);
        } else if (message.id === 2) {
          finish(summarizeCodexHooks(message));
          return;
        }
      }
    });
    child.stdin.write(`${JSON.stringify({ id: 1, method: "initialize", params: { clientInfo: { name: "agentkit", version: "1" } } })}
`);
  });
}
export {
  readCodexHookTrust,
  summarizeCodexHooks
};
