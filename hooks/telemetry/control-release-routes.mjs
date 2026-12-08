import { createRequire as requireForBundle } from "node:module"; const require = requireForBundle(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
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

// node_modules/isexe/windows.js
var require_windows = __commonJS({
  "node_modules/isexe/windows.js"(exports, module) {
    module.exports = isexe;
    isexe.sync = sync;
    var fs = __require("fs");
    function checkPathExt(path, options) {
      var pathext = options.pathExt !== void 0 ? options.pathExt : process.env.PATHEXT;
      if (!pathext) {
        return true;
      }
      pathext = pathext.split(";");
      if (pathext.indexOf("") !== -1) {
        return true;
      }
      for (var i = 0; i < pathext.length; i++) {
        var p = pathext[i].toLowerCase();
        if (p && path.substr(-p.length).toLowerCase() === p) {
          return true;
        }
      }
      return false;
    }
    function checkStat(stat2, path, options) {
      if (!stat2.isSymbolicLink() && !stat2.isFile()) {
        return false;
      }
      return checkPathExt(path, options);
    }
    function isexe(path, options, cb) {
      fs.stat(path, function(er, stat2) {
        cb(er, er ? false : checkStat(stat2, path, options));
      });
    }
    function sync(path, options) {
      return checkStat(fs.statSync(path), path, options);
    }
  }
});

// node_modules/isexe/mode.js
var require_mode = __commonJS({
  "node_modules/isexe/mode.js"(exports, module) {
    module.exports = isexe;
    isexe.sync = sync;
    var fs = __require("fs");
    function isexe(path, options, cb) {
      fs.stat(path, function(er, stat2) {
        cb(er, er ? false : checkStat(stat2, options));
      });
    }
    function sync(path, options) {
      return checkStat(fs.statSync(path), options);
    }
    function checkStat(stat2, options) {
      return stat2.isFile() && checkMode(stat2, options);
    }
    function checkMode(stat2, options) {
      var mod = stat2.mode;
      var uid = stat2.uid;
      var gid = stat2.gid;
      var myUid = options.uid !== void 0 ? options.uid : process.getuid && process.getuid();
      var myGid = options.gid !== void 0 ? options.gid : process.getgid && process.getgid();
      var u = parseInt("100", 8);
      var g = parseInt("010", 8);
      var o = parseInt("001", 8);
      var ug = u | g;
      var ret = mod & o || mod & g && gid === myGid || mod & u && uid === myUid || mod & ug && myUid === 0;
      return ret;
    }
  }
});

// node_modules/isexe/index.js
var require_isexe = __commonJS({
  "node_modules/isexe/index.js"(exports, module) {
    var fs = __require("fs");
    var core;
    if (process.platform === "win32" || global.TESTING_WINDOWS) {
      core = require_windows();
    } else {
      core = require_mode();
    }
    module.exports = isexe;
    isexe.sync = sync;
    function isexe(path, options, cb) {
      if (typeof options === "function") {
        cb = options;
        options = {};
      }
      if (!cb) {
        if (typeof Promise !== "function") {
          throw new TypeError("callback not provided");
        }
        return new Promise(function(resolve9, reject) {
          isexe(path, options || {}, function(er, is) {
            if (er) {
              reject(er);
            } else {
              resolve9(is);
            }
          });
        });
      }
      core(path, options || {}, function(er, is) {
        if (er) {
          if (er.code === "EACCES" || options && options.ignoreErrors) {
            er = null;
            is = false;
          }
        }
        cb(er, is);
      });
    }
    function sync(path, options) {
      try {
        return core.sync(path, options || {});
      } catch (er) {
        if (options && options.ignoreErrors || er.code === "EACCES") {
          return false;
        } else {
          throw er;
        }
      }
    }
  }
});

// node_modules/which/which.js
var require_which = __commonJS({
  "node_modules/which/which.js"(exports, module) {
    var isWindows = process.platform === "win32" || process.env.OSTYPE === "cygwin" || process.env.OSTYPE === "msys";
    var path = __require("path");
    var COLON = isWindows ? ";" : ":";
    var isexe = require_isexe();
    var getNotFoundError = (cmd) => Object.assign(new Error(`not found: ${cmd}`), { code: "ENOENT" });
    var getPathInfo = (cmd, opt) => {
      const colon = opt.colon || COLON;
      const pathEnv = cmd.match(/\//) || isWindows && cmd.match(/\\/) ? [""] : [
        // windows always checks the cwd first
        ...isWindows ? [process.cwd()] : [],
        ...(opt.path || process.env.PATH || /* istanbul ignore next: very unusual */
        "").split(colon)
      ];
      const pathExtExe = isWindows ? opt.pathExt || process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM" : "";
      const pathExt = isWindows ? pathExtExe.split(colon) : [""];
      if (isWindows) {
        if (cmd.indexOf(".") !== -1 && pathExt[0] !== "")
          pathExt.unshift("");
      }
      return {
        pathEnv,
        pathExt,
        pathExtExe
      };
    };
    var which = (cmd, opt, cb) => {
      if (typeof opt === "function") {
        cb = opt;
        opt = {};
      }
      if (!opt)
        opt = {};
      const { pathEnv, pathExt, pathExtExe } = getPathInfo(cmd, opt);
      const found = [];
      const step = (i) => new Promise((resolve9, reject) => {
        if (i === pathEnv.length)
          return opt.all && found.length ? resolve9(found) : reject(getNotFoundError(cmd));
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        resolve9(subStep(p, i, 0));
      });
      const subStep = (p, i, ii) => new Promise((resolve9, reject) => {
        if (ii === pathExt.length)
          return resolve9(step(i + 1));
        const ext = pathExt[ii];
        isexe(p + ext, { pathExt: pathExtExe }, (er, is) => {
          if (!er && is) {
            if (opt.all)
              found.push(p + ext);
            else
              return resolve9(p + ext);
          }
          return resolve9(subStep(p, i, ii + 1));
        });
      });
      return cb ? step(0).then((res) => cb(null, res), cb) : step(0);
    };
    var whichSync = (cmd, opt) => {
      opt = opt || {};
      const { pathEnv, pathExt, pathExtExe } = getPathInfo(cmd, opt);
      const found = [];
      for (let i = 0; i < pathEnv.length; i++) {
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        for (let j = 0; j < pathExt.length; j++) {
          const cur = p + pathExt[j];
          try {
            const is = isexe.sync(cur, { pathExt: pathExtExe });
            if (is) {
              if (opt.all)
                found.push(cur);
              else
                return cur;
            }
          } catch (ex) {
          }
        }
      }
      if (opt.all && found.length)
        return found;
      if (opt.nothrow)
        return null;
      throw getNotFoundError(cmd);
    };
    module.exports = which;
    which.sync = whichSync;
  }
});

// node_modules/path-key/index.js
var require_path_key = __commonJS({
  "node_modules/path-key/index.js"(exports, module) {
    "use strict";
    var pathKey = (options = {}) => {
      const environment = options.env || process.env;
      const platform = options.platform || process.platform;
      if (platform !== "win32") {
        return "PATH";
      }
      return Object.keys(environment).reverse().find((key) => key.toUpperCase() === "PATH") || "Path";
    };
    module.exports = pathKey;
    module.exports.default = pathKey;
  }
});

// node_modules/cross-spawn/lib/util/resolveCommand.js
var require_resolveCommand = __commonJS({
  "node_modules/cross-spawn/lib/util/resolveCommand.js"(exports, module) {
    "use strict";
    var path = __require("path");
    var which = require_which();
    var getPathKey = require_path_key();
    function getPathExt(env) {
      const key = Object.keys(env).find((name) => name.toUpperCase() === "PATHEXT");
      return key ? env[key] : void 0;
    }
    function resolveCommandAttempt(parsed, withoutPathExt) {
      const env = parsed.options.env || process.env;
      const cwd = process.cwd();
      const hasCustomCwd = parsed.options.cwd != null;
      const shouldSwitchCwd = hasCustomCwd && process.chdir !== void 0 && !process.chdir.disabled;
      if (shouldSwitchCwd) {
        try {
          process.chdir(parsed.options.cwd);
        } catch (err) {
        }
      }
      let resolved3;
      try {
        resolved3 = which.sync(parsed.command, {
          path: env[getPathKey({ env })],
          pathExt: withoutPathExt ? path.delimiter : getPathExt(env)
        });
      } catch (e) {
      } finally {
        if (shouldSwitchCwd) {
          process.chdir(cwd);
        }
      }
      if (resolved3) {
        resolved3 = path.resolve(hasCustomCwd ? parsed.options.cwd : "", resolved3);
      }
      return resolved3;
    }
    function resolveCommand(parsed) {
      return resolveCommandAttempt(parsed) || resolveCommandAttempt(parsed, true);
    }
    module.exports = resolveCommand;
  }
});

// node_modules/cross-spawn/lib/util/escape.js
var require_escape = __commonJS({
  "node_modules/cross-spawn/lib/util/escape.js"(exports, module) {
    "use strict";
    var metaCharsRegExp = /([()\][!^"`<>&|;, *?])/g;
    var lineBreakRegExp = /[\r\n]/;
    function assertNoLineBreaks(arg) {
      if (lineBreakRegExp.test(arg)) {
        throw new TypeError("The command and its arguments cannot contain line breaks when executed through cmd.exe");
      }
    }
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
      assertNoLineBreaks(arg);
      return `"${escapePercent(arg)}"`;
    }
    function escapeArgument(arg) {
      arg = `${arg}`;
      assertNoLineBreaks(arg);
      arg = quoteArgument(arg, '\\"');
      arg = escapePercent(arg.replace(metaCharsRegExp, "^$1"));
      return arg;
    }
    function escapeBatchCommand(arg) {
      assertNoLineBreaks(arg);
      return `"${escapePercent(arg)}"`;
    }
    function escapeBatchArgument(arg) {
      arg = `${arg}`;
      assertNoLineBreaks(arg);
      return escapePercent(quoteArgument(arg, '""'));
    }
    module.exports.command = escapeCommand;
    module.exports.argument = escapeArgument;
    module.exports.batchCommand = escapeBatchCommand;
    module.exports.batchArgument = escapeBatchArgument;
  }
});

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
      const [path, argument] = match[0].replace(/#! ?/, "").split(" ");
      const binary = path.split("/").pop();
      if (binary === "env") {
        return argument;
      }
      return argument ? `${binary} ${argument}` : binary;
    };
  }
});

// node_modules/cross-spawn/lib/util/readShebang.js
var require_readShebang = __commonJS({
  "node_modules/cross-spawn/lib/util/readShebang.js"(exports, module) {
    "use strict";
    var fs = __require("fs");
    var shebangCommand = require_shebang_command();
    function readShebang(command) {
      const size = 150;
      const buffer = Buffer.alloc(size);
      let fd;
      try {
        fd = fs.openSync(command, "r");
        fs.readSync(fd, buffer, 0, size, 0);
      } catch (e) {
      } finally {
        if (fd !== void 0) {
          try {
            fs.closeSync(fd);
          } catch (e) {
          }
        }
      }
      return shebangCommand(buffer.toString());
    }
    module.exports = readShebang;
  }
});

// node_modules/cross-spawn/lib/parse.js
var require_parse = __commonJS({
  "node_modules/cross-spawn/lib/parse.js"(exports, module) {
    "use strict";
    var path = __require("path");
    var resolveCommand = require_resolveCommand();
    var escape = require_escape();
    var readShebang = require_readShebang();
    var isWin = process.platform === "win32";
    var isExecutableRegExp = /\.(?:com|exe)$/i;
    var isBatchFileRegExp = /\.(?:bat|cmd)$/i;
    var trailingDotsAndSpacesRegExp = /[.\s]+$/;
    function detectShebang(parsed) {
      parsed.file = resolveCommand(parsed);
      const shebang = parsed.file && readShebang(parsed.file);
      if (shebang) {
        parsed.args.unshift(parsed.file);
        parsed.command = shebang;
        return resolveCommand(parsed);
      }
      return parsed.file;
    }
    function isBatchFile(parsed, commandFile) {
      if (commandFile) {
        return isBatchFileRegExp.test(commandFile.replace(trailingDotsAndSpacesRegExp, ""));
      }
      const command = parsed.command.replace(trailingDotsAndSpacesRegExp, "");
      const file = command !== parsed.command ? resolveCommand(Object.assign({}, parsed, { command })) : null;
      return isBatchFileRegExp.test(file || command);
    }
    function parseNonShell(parsed) {
      if (!isWin) {
        return parsed;
      }
      parsed.command = parsed.command.replace(/"/g, "");
      const commandFile = detectShebang(parsed);
      const needsShell = !isExecutableRegExp.test(commandFile);
      if (parsed.options.forceShell || needsShell) {
        parsed.command = path.normalize(parsed.command);
        if (isBatchFile(parsed, commandFile)) {
          parsed.command = escape.batchCommand(commandFile ? path.normalize(commandFile) : parsed.command);
          parsed.args = parsed.args.map((arg) => escape.batchArgument(arg));
        } else {
          parsed.command = escape.command(parsed.command);
          parsed.args = parsed.args.map((arg) => escape.argument(arg));
        }
        const shellCommand = [parsed.command].concat(parsed.args).join(" ");
        parsed.args = ["/d", "/e:on", "/v:off", "/s", "/c", `"${shellCommand}"`];
        parsed.command = process.env.comspec || "cmd.exe";
        parsed.options.windowsVerbatimArguments = true;
      }
      return parsed;
    }
    function parse3(command, args, options) {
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
        file: void 0,
        original: {
          command,
          args
        }
      };
      return options.shell ? parsed : parseNonShell(parsed);
    }
    module.exports = parse3;
  }
});

// node_modules/cross-spawn/lib/enoent.js
var require_enoent = __commonJS({
  "node_modules/cross-spawn/lib/enoent.js"(exports, module) {
    "use strict";
    var isWin = process.platform === "win32";
    function notFoundError(original, syscall) {
      return Object.assign(new Error(`${syscall} ${original.command} ENOENT`), {
        code: "ENOENT",
        errno: "ENOENT",
        syscall: `${syscall} ${original.command}`,
        path: original.command,
        spawnargs: original.args
      });
    }
    function hookChildProcess(cp, parsed) {
      if (!isWin) {
        return;
      }
      const originalEmit = cp.emit;
      cp.emit = function(name, arg1) {
        if (name === "exit") {
          const err = verifyENOENT(arg1, parsed);
          if (err) {
            return originalEmit.call(cp, "error", err);
          }
        }
        return originalEmit.apply(cp, arguments);
      };
    }
    function verifyENOENT(status, parsed) {
      if (isWin && status === 1 && !parsed.file) {
        return notFoundError(parsed.original, "spawn");
      }
      return null;
    }
    function verifyENOENTSync(status, parsed) {
      if (isWin && status === 1 && !parsed.file) {
        return notFoundError(parsed.original, "spawnSync");
      }
      return null;
    }
    module.exports = {
      hookChildProcess,
      verifyENOENT,
      verifyENOENTSync,
      notFoundError
    };
  }
});

// node_modules/cross-spawn/index.js
var require_cross_spawn = __commonJS({
  "node_modules/cross-spawn/index.js"(exports, module) {
    "use strict";
    var cp = __require("child_process");
    var parse3 = require_parse();
    var enoent = require_enoent();
    function spawn2(command, args, options) {
      const parsed = parse3(command, args, options);
      const spawned = cp.spawn(parsed.command, parsed.args, parsed.options);
      enoent.hookChildProcess(spawned, parsed);
      return spawned;
    }
    function spawnSync2(command, args, options) {
      const parsed = parse3(command, args, options);
      const result = cp.spawnSync(parsed.command, parsed.args, parsed.options);
      result.error = result.error || enoent.verifyENOENTSync(result.status, parsed);
      return result;
    }
    module.exports = spawn2;
    module.exports.spawn = spawn2;
    module.exports.sync = spawnSync2;
    module.exports._parse = parse3;
    module.exports._enoent = enoent;
  }
});

// .typescript-build/hooks/telemetry/control-release-routes.mjs
import { fileURLToPath as fileURLToPath2 } from "node:url";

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

// .typescript-build/src/installer/files.mjs
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
var marker = ".agentkit-source";
var InvalidJsonContentError = class extends Error {
  constructor(path, cause) {
    super(`Invalid JSON object: ${path}`, { cause });
    this.name = "InvalidJsonContentError";
  }
};
function readJson(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      return {};
    throw error;
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new InvalidJsonContentError(path, error);
  }
  if (!isRecord(value))
    throw new InvalidJsonContentError(path, new TypeError("Expected a JSON object"));
  return value;
}
function readText(path) {
  return readFileSync(path, "utf8").replace(/\r\n?/g, "\n");
}
function isLink(path) {
  return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}
function present(path) {
  return lstatSync(path, { throwIfNoEntry: false }) !== void 0;
}
function resolved(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}
function resolvedWithMissing(path) {
  let current = resolve(path);
  const missing = [];
  while (!lstatSync(current, { throwIfNoEntry: false })) {
    const parent = dirname(current);
    if (parent === current)
      throw new Error(`Cannot resolve path: ${path}`);
    missing.unshift(basename(current));
    current = parent;
  }
  return resolve(realpathSync(current), ...missing);
}
function within(path, root) {
  const suffix = relative(root, path);
  return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`);
}
function readTargetSource(target) {
  if (isLink(target))
    return resolved(resolve(dirname(target), readlinkSync(target)));
  const origin = join(target, marker);
  if (statSync(origin, { throwIfNoEntry: false })?.isFile())
    return resolved(readText(origin).trim());
  return void 0;
}
function removeManagedTarget(target) {
  if (isLink(target))
    unlinkSync(target);
  else
    rmSync(target, { recursive: true });
}
var linkFallbackCodes = /* @__PURE__ */ new Set(["EACCES", "EPERM", "ENOSYS", "ENOTSUP", "EOPNOTSUPP"]);
function unavailableLink(error) {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" && linkFallbackCodes.has(error.code);
}
var ManagedTargetConflict = class extends Error {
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
    this.backup = join(state, "backups", `${(/* @__PURE__ */ new Date()).toISOString().replaceAll(/[:.]/g, "-")}-${process.pid}`);
  }
  writeJson(path, value, hostRoot) {
    this.validateNativePath(path, hostRoot);
    if (!isLink(path) && existsSync(path) && isDeepStrictEqual(readJson(path), value))
      return;
    this.writeText(path, JSON.stringify(value, null, 2) + "\n", hostRoot);
  }
  writeStateJson(name, value) {
    if (this.dryRun)
      return;
    if (!/^[a-z][a-z0-9-]*\.json(?![\s\S])/u.test(name))
      throw new Error(`Invalid installer state file: ${name}`);
    this.writeFile(join(this.state, name), JSON.stringify(value, null, 2) + "\n", false);
  }
  writeText(path, text, hostRoot) {
    this.writeFile(path, text, true, hostRoot);
  }
  validateNativePath(path, hostRoot) {
    this.validateNativeParent(path, hostRoot);
    if (hostRoot && isLink(path))
      throw new Error(`Refusing to rewrite symlinked native configuration: ${path}`);
  }
  validateNativeParent(path, hostRoot) {
    if (!hostRoot)
      return;
    const target = resolve(path);
    const lexicalRoot = resolve(hostRoot);
    if (!within(target, lexicalRoot))
      throw new Error(`Native configuration is outside its configured root: ${path}`);
    const canonicalRoot = resolvedWithMissing(lexicalRoot);
    const canonicalParent = resolvedWithMissing(dirname(target));
    if (!within(canonicalParent, canonicalRoot)) {
      throw new Error(`Native configuration parent escapes its configured root: ${path}`);
    }
  }
  writeFile(path, text, backup, hostRoot) {
    if (backup)
      this.validateNativePath(path, hostRoot);
    const old = lstatSync(path, { throwIfNoEntry: false });
    const kind = backup ? "native configuration" : "installer state";
    if (old?.isSymbolicLink())
      throw new Error(`Refusing to rewrite symlinked ${kind}: ${path}`);
    if (old && !old.isFile())
      throw new Error(`Expected a regular ${kind} file: ${path}`);
    if (old && readText(path) === text)
      return;
    if (backup)
      console.log(`Update ${path}`);
    if (this.dryRun)
      return;
    if (backup && old) {
      const suffix = within(resolve(path), resolve(this.home)) ? relative(resolve(this.home), resolve(path)) : this.externalBackupSuffix(path, hostRoot);
      const destination = join(this.backup, suffix);
      mkdirSync(dirname(destination), { mode: 448, recursive: true });
      if (!existsSync(destination)) {
        copyFileSync(path, destination);
        chmodSync(destination, 384);
      }
    }
    mkdirSync(dirname(path), { recursive: true });
    const temporary = mkdtempSync(join(dirname(path), ".agentkit-"));
    let operationFailure;
    let operationFailed = false;
    try {
      const pending = join(temporary, basename(path));
      writeFileSync(pending, text, { encoding: "utf8", mode: old ? old.mode & 511 : 384 });
      renameSync(pending, path);
    } catch (error) {
      operationFailed = true;
      operationFailure = error;
    }
    try {
      rmSync(temporary, { recursive: true, force: true });
    } catch (cleanupError) {
      if (operationFailed) {
        throw new AggregateError([operationFailure, cleanupError], `Could not publish ${path} or clean its staging directory ${temporary}`);
      }
      throw new Error(`Could not clean staging directory ${temporary} after publishing ${path}`, { cause: cleanupError });
    }
    if (operationFailed)
      throw operationFailure;
  }
  externalBackupSuffix(path, hostRoot) {
    if (!hostRoot)
      throw new Error(`Cannot back up native configuration outside the home: ${path}`);
    const root = resolve(hostRoot);
    const target = resolve(path);
    const suffix = relative(root, target);
    if (!within(target, root) || !suffix || isAbsolute(suffix)) {
      throw new Error(`Native configuration is outside its configured root: ${path}`);
    }
    const canonicalRoot = resolvedWithMissing(root);
    const key = createHash("sha256").update(canonicalRoot).digest("hex");
    return join("external", key, suffix);
  }
  removeFile(path, hostRoot) {
    this.validateNativeParent(path, hostRoot);
    console.log(`Remove ${path}`);
    if (!this.dryRun)
      unlinkSync(path);
  }
  owned(target) {
    const origin = readTargetSource(target);
    return origin !== void 0 && [this.repo, join(this.data, "plugins")].some((root) => within(origin, resolved(root)));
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
      const target = join(root, name);
      if (present(target) && !this.owned(target))
        throw new ManagedTargetConflict(target);
    }
    const keep = new Set(Object.keys(sources));
    if (existsSync(root)) {
      for (const name of readdirSync(root).sort()) {
        const target = join(root, name);
        if (!keep.has(name))
          this.removeOwned(target);
      }
    }
    for (const [name, source] of Object.entries(sources)) {
      this.syncManagedTarget(join(root, name), source);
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
    const temporary = mkdtempSync(join(root, ".agentkit-"));
    let removeTemporary = true;
    let operationFailure;
    let operationFailed = false;
    try {
      const pending = join(temporary, "link");
      let copy = delivery === "copy";
      if (!copy) {
        try {
          symlinkSync(resolve(source), pending, process.platform === "win32" ? "junction" : "dir");
        } catch (linkError) {
          if (!unavailableLink(linkError))
            throw linkError;
          copy = true;
          console.log(`PENDING: links are unavailable here, so ${target} is a copy; rerun the installer after each update`);
          try {
            cpSync(source, pending, { dereference: true, recursive: true, errorOnExist: true });
            writeFileSync(join(pending, marker), `${resolved(source)}
`, "utf8");
          } catch (copyError) {
            throw new AggregateError([linkError, copyError], `Could not link or copy managed content at ${target}`);
          }
        }
      }
      if (copy) {
        if (delivery === "copy") {
          cpSync(source, pending, { dereference: true, recursive: true, errorOnExist: true });
          writeFileSync(join(pending, marker), `${resolved(source)}
`, "utf8");
        }
      }
      const previous = join(temporary, "previous");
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
        rmSync(temporary, { recursive: true, force: true });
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

// .typescript-build/hooks/runtime/tool-paths.mjs
import { existsSync as existsSync2, realpathSync as realpathSync2, readdirSync as readdirSync2, statSync as statSync3 } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute as isAbsolute2, join as join2, parse, relative as relative2, resolve as resolve3, sep as sep2 } from "node:path";

// .typescript-build/hooks/runtime/process.mjs
var import_cross_spawn = __toESM(require_cross_spawn(), 1);
import { spawnSync } from "node:child_process";
import { accessSync, constants, statSync as statSync2 } from "node:fs";
import { delimiter, resolve as resolve2 } from "node:path";
function executable(command, searchPath2 = process.env.PATH) {
  const extensions = process.platform === "win32" && !/\.[^/\\]+$/.test(command) ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  for (const directory of (searchPath2 ?? "").split(delimiter).filter(Boolean)) {
    for (const suffix of extensions) {
      const candidate = resolve2(directory, command + suffix);
      try {
        if (statSync2(candidate).isFile()) {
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
    return spawnSync(command, args, options);
  const program = executable(command) ?? command;
  if (isWindowsExecutable(program))
    return spawnSync(program, args, options);
  if ([program, ...args].some((argument) => /[\r\n]/.test(argument))) {
    throw new Error("Windows command interpreters cannot safely receive multiline arguments.");
  }
  return import_cross_spawn.default.sync(program, args, options);
}

// .typescript-build/hooks/runtime/tool-paths.mjs
function resolved2(path) {
  try {
    return realpathSync2(path);
  } catch {
    return resolve3(path);
  }
}
function within2(path, root) {
  const suffix = relative2(root, path);
  return !isAbsolute2(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep2}`);
}
function customKiroProfile(home, configured) {
  if (!configured || !isAbsolute2(configured))
    return void 0;
  const profile = resolved2(configured);
  if (profile === parse(profile).root || within2(resolved2(home), profile) || profile === resolved2(join2(home, ".kiro")))
    return void 0;
  return profile;
}
function vibeHome(home, value) {
  if (!value)
    return join2(home, ".vibe");
  if (value === "~")
    return home;
  if (value.startsWith("~/") || value.startsWith(`~${sep2}`))
    return resolve3(home + value.slice(1));
  return resolve3(value);
}
var tools = ["codex", "claude", "kiro-ide", "kiro-cli", "crew", "cursor", "kilo", "opencode", "vibe", "freehand"];
function installPaths(repo) {
  const home = homedir();
  const env = process.env;
  const config = resolve3(env.XDG_CONFIG_HOME ?? join2(home, ".config"));
  const state = join2(resolve3(env.XDG_STATE_HOME ?? join2(home, ".local", "state")), "agentkit");
  const data = join2(resolve3(env.XDG_DATA_HOME ?? join2(home, ".local", "share")), "agentkit");
  const codex = resolve3(env.CODEX_HOME ?? join2(home, ".codex"));
  const claude = resolve3(env.CLAUDE_CONFIG_DIR ?? join2(home, ".claude"));
  const vibe = vibeHome(home, env.VIBE_HOME);
  const toolPaths = {
    codex,
    claude,
    "kiro-ide": join2(home, ".kiro"),
    "kiro-cli": join2(home, ".kiro"),
    crew: join2(home, ".kiro", "crew"),
    cursor: join2(home, ".cursor"),
    kilo: join2(home, ".kilo"),
    opencode: join2(config, "opencode"),
    vibe,
    freehand: resolve3(env.FREEHAND_HOME || join2(home, ".freehand"))
  };
  const kiroCliProfile = customKiroProfile(home, env.KIRO_HOME);
  return { repo, home, config, state, data, tools: toolPaths, ...kiroCliProfile ? { kiroCliProfile } : {} };
}
function isTool(value) {
  return typeof value === "string" && tools.includes(value);
}
function detectTools(paths, kiroApps = ["/Applications/Kiro.app", join2(paths.home, "Applications", "Kiro.app")]) {
  const selected = /* @__PURE__ */ new Set();
  for (const tool of Object.keys(paths.tools)) {
    if (tool === "kilo") {
      const editors = [".vscode", ".vscode-insiders", ".cursor", ".windsurf"];
      const extensions = editors.some((editor) => {
        const folder = join2(paths.home, editor, "extensions");
        return statSync3(folder, { throwIfNoEntry: false })?.isDirectory() && readdirSync2(folder).some((name) => name.startsWith("kilocode.kilo-code-"));
      });
      if (executable("kilo") || existsSync2(join2(paths.home, ".kilo")) || existsSync2(join2(paths.config, "kilo")) || extensions)
        selected.add(tool);
    } else if (tool === "kiro-ide") {
      if (executable("kiro") || kiroApps.some(existsSync2))
        selected.add(tool);
    } else if (tool === "kiro-cli") {
      if (executable(tool))
        selected.add(tool);
    } else if (executable(tool === "crew" ? "kirocrew" : tool) || existsSync2(paths.tools[tool]))
      selected.add(tool);
  }
  return selected;
}

// .typescript-build/src/installer/paths.mjs
function profileEnvironment({ tools: tools2 }) {
  return { VIBE_HOME: tools2.vibe, FREEHAND_HOME: tools2.freehand };
}

// .typescript-build/src/installer/updates/control-releases.mjs
import { lstatSync as lstatSync4, readFileSync as readFileSync3 } from "node:fs";
import { join as join8 } from "node:path";

// .typescript-build/hooks/runtime/control-record.mjs
import { lstatSync as lstatSync2, mkdirSync as mkdirSync2, mkdtempSync as mkdtempSync2, renameSync as renameSync2, rmSync as rmSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname2, join as join3 } from "node:path";
function writeControlRecord(file, value) {
  const existing = lstatSync2(file, { throwIfNoEntry: false });
  if (existing && !existing.isFile())
    throw new Error("Cannot replace non-file Control state.");
  const directory = dirname2(file);
  mkdirSync2(directory, { recursive: true, mode: 448 });
  const stage = mkdtempSync2(join3(directory, ".control-"));
  try {
    const temporary = join3(stage, "state.json");
    writeFileSync2(temporary, JSON.stringify(value) + "\n", { flag: "wx", mode: 384 });
    renameSync2(temporary, file);
  } finally {
    rmSync2(stage, { recursive: true, force: true });
  }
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

// .typescript-build/src/installer/updates/schedule.mjs
import { createHash as createHash3 } from "node:crypto";
import { dirname as dirname5, join as join6, resolve as resolve5 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual2 } from "node:util";

// .typescript-build/src/installer/updates/archive-update.mjs
import { createHash as createHash2 } from "node:crypto";
import { chmodSync as chmodSync2, lstatSync as lstatSync3, mkdirSync as mkdirSync3, mkdtempSync as mkdtempSync3, readFileSync as readFileSync2, readdirSync as readdirSync3, realpathSync as realpathSync3, renameSync as renameSync3, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { basename as basename2, dirname as dirname3, join as join4 } from "node:path";

// .typescript-build/src/installer/updates/archive-assets.mjs
var repository = "VladButacu/agentkit";
var releases = `https://api.github.com/repos/${repository}/releases`;
var maxArchiveSize = 32 * 1024 * 1024;
var maxTarSize = 64 * 1024 * 1024;

// .typescript-build/src/installer/updates/archive-update.mjs
var marker2 = ".agentkit-package";
var archiveEntry = join4("hooks", "runtime", "install.mjs");
function stat(path) {
  return lstatSync3(path, { throwIfNoEntry: false });
}
function isArchiveInstall(repo) {
  const file = join4(repo, marker2);
  return stat(repo)?.isDirectory() === true && !stat(join4(repo, ".git")) && stat(file)?.isFile() === true && readFileSync2(file, "utf8") === "agentkit\n";
}
function archiveBackup(repo) {
  return repo + ".agentkit-previous";
}
function archiveJournal(state, repo) {
  return join4(state, `archive-update-${createHash2("sha256").update(repo).digest("hex")}.json`);
}

// .typescript-build/src/installer/schedule.mjs
import { delimiter as delimiter2, dirname as dirname4, join as join5, resolve as resolve4 } from "node:path";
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
function searchPath(config) {
  const first = typeof config.executable === "string" ? [dirname4(config.executable)] : [];
  return [.../* @__PURE__ */ new Set([...first, ...(process.env.PATH ?? "").split(delimiter2)])].join(delimiter2);
}
function labelPath(paths, job) {
  return join5(paths.home, "Library", "LaunchAgents", `${job.label}.plist`);
}
function guiSession() {
  return `gui/${process.getuid?.() ?? 0}`;
}
function scheduleFiles(paths, platform, job) {
  if (platform === "darwin")
    return [labelPath(paths, job)];
  if (platform === "win32")
    return [];
  const units = join5(paths.config, "systemd", "user");
  return ["service", "timer"].map((suffix) => join5(units, `${job.unit}.${suffix}`));
}
function register(files, paths, platform, time, program, environment, command, job) {
  if (platform === "darwin") {
    const [hour, minute] = time.split(":").map(Number);
    const path = labelPath(paths, job);
    const logs = join5(paths.state, job.log);
    const escape = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const string = (value) => `<string>${escape(value)}</string>`;
    const variables = Object.entries(environment).map(([name, value]) => `<key>${name}</key>${string(value)}`);
    files.writeText(path, [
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
    command("launchctl", ["bootstrap", guiSession(), path]);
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
    const units = join5(paths.config, "systemd", "user");
    const quote = (value) => JSON.stringify(value.replaceAll("%", "%%"));
    const launch = program.map((part) => quote(part.replaceAll("$", () => "$$"))).join(" ");
    const variables = Object.entries(environment).map(([name, value]) => `Environment=${quote(`${name}=${value}`)}
`).join("");
    files.writeText(join5(units, `${job.unit}.service`), `[Unit]
Description=${job.description}

[Service]
Type=oneshot
` + variables + `ExecStart=${launch}
`);
    files.writeText(join5(units, `${job.unit}.timer`), `[Unit]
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
function removeScheduleFiles(files, paths, platform, job) {
  for (const path of scheduleFiles(paths, platform, job)) {
    if (present(path))
      files.removeFile(path);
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
    const options = ["--user", "--no-legend", "--no-pager"];
    const timer = `${job.unit}.timer`;
    return !command("systemctl", [...options, "list-units", "--all", timer]) && !command("systemctl", [...options, "list-unit-files", timer]);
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
function unregister(files, paths, platform, command, job) {
  try {
    command(...unregisterCommand(platform, job));
  } catch (error) {
    if (!absentScheduledJob(platform, command, job))
      throw error;
  }
  ;
  removeScheduleFiles(files, paths, platform, job);
  if (platform !== "darwin" && platform !== "win32")
    command("systemctl", ["--user", "daemon-reload"]);
}

// .typescript-build/src/installer/updates/schedule.mjs
var updateRecord = "update-schedule.json";
function updateScheduleChoice(paths) {
  const current = readJson(join6(paths.state, updateRecord));
  if (current.repo !== resolved(paths.repo) || typeof current.enabled !== "boolean")
    return void 0;
  return current.enabled;
}
function updateScheduleEnabled(paths) {
  return updateScheduleChoice(paths) === true;
}
function updateJob(paths) {
  const id = createHash3("sha256").update(paths.state).digest("hex").slice(0, 16);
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
  const entry = (root) => join6(root, "hooks", "runtime", "install.mjs");
  return [
    'const { existsSync, lstatSync, readFileSync, realpathSync } = require("node:fs");',
    'const { spawnSync } = require("node:child_process");',
    'const { createHash } = require("node:crypto");',
    `const installed = ${JSON.stringify(entry(repo))};`,
    'const args = [installed, "--run-auto-update"];',
    "if (!existsSync(installed)) {",
    `  const journal = ${JSON.stringify(archiveJournal(state, repo))};`,
    `  const previous = ${JSON.stringify(entry(archiveBackup(repo)))};`,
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
    `const result = spawnSync(process.execPath, args, { cwd: ${JSON.stringify(dirname5(repo))}, stdio: "inherit", windowsHide: true });`,
    "if (result.error) throw result.error;",
    "process.exitCode = result.status ?? 1;",
    ""
  ].join("\n");
}
function syncUpdateSchedule(files, paths, enabled, platform = process.platform, command = run) {
  const recordPath = join6(paths.state, updateRecord);
  const previous = readJson(recordPath);
  const repo = resolved(paths.repo);
  if (!enabled && previous.repo !== repo)
    return;
  if (present(recordPath) && previous.repo !== repo) {
    throw new Error("Automatic updates are already configured for another Agentkit installation.");
  }
  const job = updateJob(paths);
  const preload = join6(paths.state, "update-environment.cjs");
  const launcher = join6(paths.state, "update-launcher.cjs");
  const entry = join6(repo, "hooks", "runtime", "install.mjs");
  const archive = enabled && isArchiveInstall(repo);
  if (archive && (within(resolved(paths.state), repo) || within(resolved(paths.state), archiveBackup(repo)))) {
    throw new Error("Agentkit archive update state must be outside the installation");
  }
  const candidate = executable("node");
  const node = candidate && resolved(candidate) === resolved(process.execPath) ? candidate : process.execPath;
  const kiroAgents = process.env.KIRO_AGENT_CONFIG_DIR;
  const environment = {
    PATH: searchPath({ executable: node }),
    CODEX_HOME: paths.tools.codex,
    CLAUDE_CONFIG_DIR: paths.tools.claude,
    ...profileEnvironment(paths),
    XDG_CONFIG_HOME: paths.config,
    XDG_STATE_HOME: dirname5(paths.state),
    XDG_DATA_HOME: dirname5(paths.data),
    ...paths.kiroCliProfile ? { KIRO_HOME: paths.kiroCliProfile } : {},
    ...kiroAgents !== void 0 ? { KIRO_AGENT_CONFIG_DIR: resolve5(kiroAgents) } : {}
  };
  const target = archive ? [launcher] : [entry, "--run-auto-update"];
  const program = platform === "win32" ? [node, "--require", preload, ...target] : [node, ...target];
  const wanted = { repo, enabled: true, platform, time: "04:00", config: {}, environment, program };
  if (enabled && isDeepStrictEqual2(previous, wanted)) {
    const launcherOwned = Array.isArray(previous.program) && previous.program.includes(launcher);
    if (archive && launcherOwned) {
      const expected = archiveLauncher(repo, paths.state);
      if (present(launcher) && isLink(launcher))
        throw new Error(`Refusing to rewrite symlinked archive recovery launcher: ${launcher}`);
      if (!present(launcher) || readText(launcher) !== expected)
        files.writeText(launcher, expected);
    }
    return;
  }
  if (files.dryRun) {
    console.log(enabled ? "Schedule daily Agentkit updates at 04:00." : "Disable scheduled Agentkit updates.");
    return;
  }
  const previousConfig = previous.environment;
  if (previous.repo === repo && typeof previous.platform === "string") {
    const oldPaths = previousConfig && typeof previousConfig === "object" && "XDG_CONFIG_HOME" in previousConfig && typeof previousConfig.XDG_CONFIG_HOME === "string" ? { ...paths, config: previousConfig.XDG_CONFIG_HOME } : paths;
    files.writeStateJson(updateRecord, { ...previous, enabled: false });
    unregister(files, oldPaths, previous.platform, command, job);
    if (previous.platform === "win32" && present(preload))
      files.removeFile(preload);
    if (Array.isArray(previous.program) && previous.program.includes(launcher) && present(launcher))
      files.removeFile(launcher);
    files.removeFile(recordPath);
  }
  if (!enabled)
    return;
  const pendingFiles = [...platform === "win32" ? [preload] : scheduleFiles(paths, platform, job), ...archive ? [launcher] : []];
  const occupied = pendingFiles.find(present);
  if (occupied)
    throw new Error(`Refusing to replace an existing scheduler file: ${occupied}`);
  if (platform === "win32")
    files.writeText(preload, `Object.assign(process.env, ${JSON.stringify(environment)});
`);
  if (archive)
    files.writeText(launcher, archiveLauncher(repo, paths.state));
  let registered = false;
  try {
    register(files, paths, wanted.platform, wanted.time, wanted.program, environment, command, job);
    registered = true;
    files.writeStateJson(updateRecord, wanted);
  } catch (error) {
    const cleanup = platform === "win32" && !registered ? [] : [() => unregister(files, paths, platform, command, job)];
    if (platform === "win32")
      cleanup.push(() => files.removeFile(preload));
    else
      cleanup.push(() => removeScheduleFiles(files, paths, platform, job));
    if (platform !== "darwin" && platform !== "win32") {
      cleanup.push(() => command("systemctl", ["--user", "daemon-reload"]));
    }
    if (archive)
      cleanup.push(() => files.removeFile(launcher));
    throwRegistrationFailure(error, "Update schedule", cleanup);
  }
  console.log("Scheduled daily Agentkit updates at 04:00.");
}

// .typescript-build/src/installer/updates/writer-lock.mjs
import { existsSync as existsSync3, mkdirSync as mkdirSync4, mkdtempSync as mkdtempSync4, readdirSync as readdirSync4, renameSync as renameSync4, rmSync as rmSync4, rmdirSync, unlinkSync as unlinkSync2, writeFileSync as writeFileSync4 } from "node:fs";
import { basename as basename3, join as join7 } from "node:path";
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
function removeEmptyLock(path) {
  try {
    rmdirSync(path);
  } catch (error) {
    const code = error.code;
    if (code !== "ENOENT" && code !== "ENOTEMPTY" && code !== "EEXIST")
      throw error;
  }
}
function installerLeasePreload(path, nonce, owner) {
  return "data:text/javascript," + encodeURIComponent(`
    import { existsSync, rmSync, writeFileSync } from "node:fs";
    import { join, resolve } from "node:path";
    const path = ${JSON.stringify(path)};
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
  mkdirSync4(state, { recursive: true });
  const path = join7(state, "update.lock");
  const candidate = mkdtempSync4(join7(state, ".update-lock-"));
  const nonce = basename3(candidate);
  const owner = `${process.pid}-${nonce}`;
  return withCleanup(`update lock candidate at ${candidate}`, () => {
    writeFileSync4(join7(candidate, owner), "");
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        renameSync4(candidate, path);
        return {
          path,
          release: () => {
            unlinkSync2(join7(path, owner));
            removeEmptyLock(path);
          },
          preload: installerLeasePreload(path, nonce, owner)
        };
      } catch (error) {
        const code = error.code;
        if (code !== "EEXIST" && code !== "ENOTEMPTY" && !(process.platform === "win32" && code === "EPERM"))
          throw error;
      }
      let previous;
      try {
        previous = readdirSync4(path);
      } catch (error) {
        if (error.code !== "ENOENT")
          throw error;
        continue;
      }
      if (previous.some((marker4) => {
        const pid = /^(\d+)-\.update-lock-[a-zA-Z0-9]+$/.exec(marker4)?.[1];
        return !pid || Number(pid) < 1 || processRunning(Number(pid));
      }))
        return void 0;
      for (const marker4 of previous)
        rmSync4(join7(path, marker4), { force: true });
      removeEmptyLock(path);
    }
    return void 0;
  }, () => rmSync4(candidate, { recursive: true, force: true }));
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
function readControlRecord(file) {
  const stat2 = lstatSync4(file, { throwIfNoEntry: false });
  if (!stat2?.isFile() || stat2.size > maxResponse)
    return {};
  try {
    const data = JSON.parse(readFileSync3(file, "utf8"));
    return isRecord(data) ? data : {};
  } catch (error) {
    if (error instanceof SyntaxError)
      return {};
    throw error;
  }
}
function readCache(state) {
  const value = readControlRecord(join8(state, cacheFile));
  return {
    checkedAt: typeof value.checkedAt === "number" && Number.isFinite(value.checkedAt) ? value.checkedAt : null,
    attemptedAt: typeof value.attemptedAt === "number" && Number.isFinite(value.attemptedAt) ? value.attemptedAt : 0,
    error: typeof value.error === "string" ? value.error : null,
    releases: Array.isArray(value.releases) ? value.releases.flatMap((item) => isRecord(item) && typeof item.version === "string" && version(item.version) && typeof item.markdown === "string" ? [{ version: item.version, markdown: item.markdown.slice(0, maxNotesLength) }] : []) : []
  };
}
function controlInstalledVersion(repo) {
  const manifest = readControlRecord(join8(repo, ".codex-plugin", "plugin.json"));
  return manifest.name === "agentkit" && typeof manifest.version === "string" && version(manifest.version) ? manifest.version : null;
}
function controlPaths(context) {
  return { ...installPaths(context.repo), state: context.state };
}
function isReleasePolicy(value) {
  return value === "manual" || value === "check" || value === "automatic";
}
function getControlReleasePolicy(context) {
  if (updateScheduleEnabled(controlPaths(context)))
    return "automatic";
  const { policy } = readControlRecord(join8(context.state, policyFile));
  return policy === "manual" ? "manual" : "check";
}
function configureControlReleasePolicy(context, policy) {
  const current = getControlReleasePolicy(context);
  if (current === policy)
    return readControlReleases(context);
  const lock = acquireWriterLock(context.state);
  if (!lock)
    throw new Error("An Agentkit change is already running. Try again after it completes.");
  try {
    const paths = controlPaths(context);
    if (policy === "automatic" || current === "automatic") {
      const files = new InstallerFiles(paths.home, paths.repo, paths.state, paths.data);
      syncUpdateSchedule(files, paths, policy === "automatic");
    }
    writeControlRecord(join8(context.state, policyFile), { policy });
  } finally {
    lock.release();
  }
  return readControlReleases(context);
}
var scopeMarker = /^<!-- agentkit-scope: (.*?) -->[ \t]*$/gm;
function noteScopes(text) {
  return text.split(",").map((value) => value.trim());
}
function validReleaseNotesScope(markdown) {
  const starts = [...markdown.matchAll(/^<!-- agentkit-scope(?:\s|:)/gm)];
  const markers = [...markdown.matchAll(scopeMarker)];
  return starts.length === markers.length && markers.every((marker4) => noteScopes(marker4[1]).every((scope) => knownScopes.has(scope)));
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
  ].map((block) => block.trim()).filter(Boolean).join("\n\n");
}
function newer(candidate, current) {
  return compareVersions(version(candidate), version(current)) > 0;
}
function readControlReleases(context, scopes) {
  const cache = readCache(context.state);
  const installed = controlInstalledVersion(context.repo);
  const releases2 = installed ? cache.releases.filter((release) => newer(release.version, installed)) : [];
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
      const entry = await stream.read();
      if (entry.done)
        break;
      size += entry.value.length;
      if (size > maxResponse) {
        await stream.cancel();
        throw new Error("Release information exceeded its size limit.");
      }
      output.push(entry.value);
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
      if (!newer(number, installed)) {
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
      writeControlRecord(join8(context.state, cacheFile), { ...next, releases: releases2, checkedAt: now, attemptedAt: now, error: null });
    } catch {
      const next = readCache(context.state);
      writeControlRecord(join8(context.state, cacheFile), {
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
import { createHash as createHash5, randomUUID as randomUUID2 } from "node:crypto";
import { copyFileSync as copyFileSync2, lstatSync as lstatSync8, mkdirSync as mkdirSync7, mkdtempSync as mkdtempSync5, realpathSync as realpathSync6, rmSync as rmSync7 } from "node:fs";
import { dirname as dirname8, isAbsolute as isAbsolute5, join as join13, relative as relative3, resolve as resolve8, sep as sep3 } from "node:path";

// .typescript-build/hooks/telemetry/inventory.mjs
import { closeSync as closeSync2, constants as constants2, existsSync as existsSync5, fstatSync, lstatSync as lstatSync7, openSync as openSync2, readSync, readlinkSync as readlinkSync2, readdirSync as readdirSync5, realpathSync as realpathSync5, statSync as statSync4 } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename as basename5, dirname as dirname7, isAbsolute as isAbsolute4, join as join11, resolve as resolve7 } from "node:path";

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
  constructor(message, options) {
    const [line, column] = getLineColFromPtr(options.toml, options.ptr);
    const codeblock = makeCodeBlock(options.toml, line, column);
    super(`Invalid TOML document: ${message}

${codeblock}`, options);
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
function extractValue(ctx, end) {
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
    return parseNumber(ctx, ctx.p, ctx.s.charCodeAt(++ctx.p), 44 - c, end);
  }
  if (ctx.s.charCodeAt(ctx.p + 4) === 45 && ctx.s.charCodeAt(ctx.p + 7) === 45) {
    return parseDate(ctx, c, end);
  }
  if (ctx.s.charCodeAt(ctx.p + 2) === 58) {
    return parseTime(ctx, c, end);
  }
  return parseNumber(ctx, ctx.p, c, 0, end);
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
function parseKey(ctx, end = 61) {
  let startPtr;
  let state = 0;
  let parsed = [];
  let sliceStart;
  let c = ctx.s.charCodeAt(startPtr = ctx.p);
  do {
    if (c === end) {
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
function parse2(toml, options = {}) {
  let ctx = {
    s: toml,
    p: 0,
    d: options.maxDepth ?? 1e3,
    bi: options.integersAsBigInt ?? false,
    ld: options.useLegacyDate ?? true,
    uk: options.unsafeKeyBehaviour === "throw" ? 2 : options.unsafeKeyBehaviour === "drop" ? 1 : 0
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

// .typescript-build/src/installer/control-service.mjs
import { createHash as createHash4 } from "node:crypto";
import { chmodSync as chmodSync3, existsSync as existsSync4, lstatSync as lstatSync5, mkdirSync as mkdirSync5, readFileSync as readFileSync4, realpathSync as realpathSync4, rmSync as rmSync5, rmdirSync as rmdirSync2, writeFileSync as writeFileSync5 } from "node:fs";
import { basename as basename4, dirname as dirname6, isAbsolute as isAbsolute3, join as join9, resolve as resolve6 } from "node:path";

// .typescript-build/src/installer/control-task-xml.mjs
function controlTaskXml(definition, marker4, maintenance) {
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
<RegistrationInfo><Description>${xml(marker4)}</Description></RegistrationInfo>
<Triggers>${triggers}</Triggers>
<Principals><Principal id="Author"><UserId>${xml(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><ExecutionTimeLimit>PT0S</ExecutionTimeLimit>${recovery}<Enabled>true</Enabled><StartWhenAvailable>true</StartWhenAvailable></Settings>
<Actions Context="Author"><Exec><Command>${xml(definition.program)}</Command><Arguments>${xml(argumentsText).replaceAll('"', "&quot;")}</Arguments></Exec></Actions>
</Task>
`;
}

// .typescript-build/src/installer/control-service.mjs
var marker3 = "Agentkit Control managed service";
var quotePlist = (value) => `<string>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</string>`;
var quoteSystemd = (value) => JSON.stringify(value.replaceAll("%", "%%").replaceAll("$", "$$"));
function controlServiceDefinition(paths, platform = process.platform) {
  const directory = join9(paths.state, "control-service");
  const id = createHash4("sha256").update(resolve6(paths.state)).digest("hex").slice(0, 12);
  const label = `io.github.vladbutacu.agentkit.control.${id}`;
  const task = `Agentkit Control ${id}`;
  const unit = `agentkit-control-${id}`;
  let registration;
  let shortcut;
  if (platform === "darwin") {
    registration = join9(paths.home, "Library", "LaunchAgents", `${label}.plist`);
    shortcut = join9(paths.home, "Applications", "Agentkit Control.app");
  } else if (platform === "win32") {
    registration = join9(directory, "task.xml");
    shortcut = join9(paths.home, "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", `Agentkit Control ${id}.cmd`);
  } else {
    registration = join9(paths.config, "systemd", "user", `${unit}.service`);
    shortcut = join9(dirname6(paths.data), "applications", `agentkit-control-${id}.desktop`);
  }
  return {
    platform,
    id,
    label,
    task,
    unit,
    directory,
    launcher: join9(directory, "launcher.mjs"),
    record: join9(directory, "service-registration.json"),
    program: resolve6(process.execPath),
    args: [join9(directory, "launcher.mjs"), "--service"],
    registration,
    shortcut
  };
}
function readRecord(definition) {
  const file = lstatSync5(definition.record, { throwIfNoEntry: false });
  if (!file)
    return void 0;
  try {
    if (!file.isFile() || file.size > 64 * 1024)
      throw new Error("Invalid ownership file");
    const record = JSON.parse(readFileSync4(definition.record, "utf8"));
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
function ownsControlServiceLauncher(paths) {
  const definition = controlServiceDefinition(paths);
  try {
    const record = readRecord(definition);
    if (record?.owner !== marker3 || record.id !== definition.id || record.platform !== definition.platform || record.repo !== resolved(paths.repo) || typeof record.runtime !== "string" || !isAbsolute3(record.runtime) || typeof record.registration !== "string" || !isAbsolute3(record.registration) || basename4(record.registration) !== basename4(definition.registration))
      return false;
    for (const path of [definition.record, definition.launcher, record.registration]) {
      const file = lstatSync5(path);
      if (!file.isFile() || file.size > 64 * 1024 || process.platform !== "win32" && (file.uid !== process.getuid?.() || (file.mode & 18) !== 0))
        return false;
    }
    if (readFileSync4(definition.launcher, "utf8") !== launcherSource(definition))
      return false;
    const recorded = { ...definition, program: record.runtime };
    const expected = recorded.platform === "darwin" ? plist(recorded) : recorded.platform === "win32" ? taskXml(recorded) : unitFile(recorded);
    return readFileSync4(record.registration, "utf8") === expected;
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
<plist version="1.0"><dict><key>Label</key>${quotePlist(definition.label)}<key>ProgramArguments</key><array>${[runtime, ...definition.args].map(quotePlist).join("")}</array><key>EnvironmentVariables</key><dict><key>AGENTKIT_CONTROL_OWNER</key>${quotePlist(definition.id)}</dict><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key>${quotePlist(join9(dirname6(definition.directory), "control-service.log"))}<key>StandardErrorPath</key>${quotePlist(join9(dirname6(definition.directory), "control-service.log"))}</dict></plist>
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

// .typescript-build/hooks/telemetry/store.mjs
import { closeSync, lstatSync as lstatSync6, mkdirSync as mkdirSync6, openSync } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { join as join10 } from "node:path";
import { DatabaseSync } from "node:sqlite";

// .typescript-build/hooks/telemetry/contracts.mjs
var hosts = ["claude", "codex", "cursor"];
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
function requirePrivateState(path, directory) {
  const state = lstatSync6(path);
  if (state.isSymbolicLink() || (directory ? !state.isDirectory() : !state.isFile()) || process.platform !== "win32" && (state.uid !== process.getuid?.() || (state.mode & 63) !== 0)) {
    throw new Error(`unsafe telemetry state permissions: ${path}`);
  }
}
function lstatIfPresent(path) {
  try {
    return lstatSync6(path);
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT")
      return void 0;
    throw error;
  }
}
function openExistingStore(directory = join10(process.env.XDG_STATE_HOME ?? join10(homedir2(), ".local", "state"), "agentkit", "telemetry")) {
  if (!lstatIfPresent(directory))
    return void 0;
  requirePrivateState(directory, true);
  const path = join10(directory, "telemetry.sqlite");
  if (!lstatIfPresent(path))
    return void 0;
  requirePrivateState(path, false);
  const deadline = performance.now() + readBudgetMs;
  for (; ; ) {
    const db = new DatabaseSync(path, { readOnly: true, timeout: writeTimeoutMs });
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
  const env_3 = { stack: [], error: void 0, hasError: false };
  try {
    const db = __addDisposableResource(env_3, openExistingStore(stateDirectory), false);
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
  } catch (e_3) {
    env_3.error = e_3;
    env_3.hasError = true;
  } finally {
    __disposeResources(env_3);
  }
}

// .typescript-build/hooks/telemetry/inventory.mjs
function smallFile(path) {
  const sizeLimit = 1024 * 1024;
  const entry = lstatSync7(path);
  if (!entry.isFile() || entry.size > sizeLimit)
    throw new RangeError("Unsafe inventory evidence");
  const file = openSync2(path, constants2.O_RDONLY | constants2.O_NONBLOCK);
  try {
    const info = fstatSync(file);
    if (!info.isFile() || info.size > sizeLimit)
      throw new RangeError("Unsafe inventory evidence");
    const buffer = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(file, buffer, offset, buffer.length - offset, offset);
      if (!count)
        break;
      offset += count;
    }
    if (offset !== info.size)
      throw new Error("Inventory evidence changed while reading");
    return buffer.subarray(0, offset);
  } finally {
    closeSync2(file);
  }
}
function readRecord2(path) {
  try {
    const value = JSON.parse(smallFile(path).toString("utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function matchesCopy(target, source, root = true) {
  const actual = lstatSync7(target);
  const expected = statSync4(source);
  if (actual.isDirectory() && expected.isDirectory()) {
    const names2 = readdirSync5(target).filter((name) => !root || name !== ".agentkit-source").sort();
    const expectedNames = readdirSync5(source).sort();
    return names2.length === expectedNames.length && names2.every((name, i) => name === expectedNames[i] && matchesCopy(join11(target, name), join11(source, name), false));
  }
  return actual.isFile() && expected.isFile() && actual.size === expected.size && smallFile(target).equals(smallFile(source));
}
function projectionStatus(target, expectedSource) {
  try {
    const info = lstatSync7(target, { throwIfNoEntry: false });
    if (!info)
      return "missing";
    const source = info.isSymbolicLink() ? resolve7(dirname7(target), readlinkSync2(target)) : smallFile(join11(target, ".agentkit-source")).toString("utf8").trim();
    if (!isAbsolute4(source))
      return "unmanaged";
    if (!existsSync5(source) || !existsSync5(expectedSource) || realpathSync5(source) !== realpathSync5(expectedSource)) {
      return info.isSymbolicLink() && existsSync5(source) ? "unmanaged" : "drifted";
    }
    return info.isSymbolicLink() || matchesCopy(target, expectedSource) ? "enabled" : "drifted";
  } catch (error) {
    return error.code === "ENOENT" ? "unmanaged" : "unknown";
  }
}
function strings(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string" && /^[a-z][a-z0-9-]*$/.test(item)).sort() : [];
}
function packageVersion(value) {
  return typeof value === "string" && /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(value) ? value : void 0;
}
function crewRoots(path) {
  const skills = readRecord2(join11(path, "config.json")).skills;
  const roots = isRecord(skills) && Array.isArray(skills.extra_paths) ? skills.extra_paths : [];
  return roots.filter((root) => typeof root === "string" && isAbsolute4(root)).map((root) => {
    try {
      return realpathSync5(root);
    } catch {
      return resolve7(root);
    }
  });
}
function targetSource(target) {
  try {
    return lstatSync7(target).isSymbolicLink() ? resolve7(dirname7(target), readlinkSync2(target)) : smallFile(join11(target, ".agentkit-source")).toString("utf8").trim();
  } catch {
    return void 0;
  }
}
function linkedCoreStatus(path, repo) {
  try {
    const root = join11(repo, "skills");
    const names2 = readdirSync5(root).filter((name) => statSync4(join11(root, name, "SKILL.md"), { throwIfNoEntry: false })?.isFile());
    const evidence = names2.map((name) => projectionStatus(join11(path, "skills", name), join11(root, name)));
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
function codexEvidence(path, repo) {
  try {
    const settings = parse2(smallFile(join11(path, "config.toml")).toString("utf8"));
    const plugin = isRecord(settings.plugins) ? settings.plugins["agentkit@agentkit"] : void 0;
    if (!isRecord(plugin))
      return { status: "missing" };
    if (plugin.enabled === false)
      return { status: "disabled" };
    const source = isRecord(settings.marketplaces) ? settings.marketplaces.agentkit : void 0;
    if (!isRecord(source) || source.source_type !== "local" || typeof source.source !== "string" || !isAbsolute4(source.source) || realpathSync5(source.source) !== realpathSync5(repo))
      return { status: "unmanaged" };
    const cache = join11(path, "plugins", "cache", "agentkit", "agentkit");
    const versions = readdirSync5(cache).flatMap((name) => {
      const manifest = readRecord2(join11(cache, name, ".codex-plugin", "plugin.json"));
      const value = manifest.name === "agentkit" ? packageVersion(manifest.version) : void 0;
      return value ? [value] : [];
    });
    return versions.length === 1 ? { status: "installed", version: versions[0] } : { status: "unknown" };
  } catch (error) {
    return { status: error.code === "ENOENT" ? "missing" : "unknown" };
  }
}
function toolEvidence(path, id, mode, repo, current) {
  if (mode === "links") {
    const skillsRoot = join11(repo, "skills");
    const hasCrewCore = id === "crew" && crewRoots(path).includes(skillsRoot) && existsSync5(join11(skillsRoot, "design", "SKILL.md"));
    const status2 = id === "crew" ? hasCrewCore ? "current" : "missing" : linkedCoreStatus(path, repo);
    return { status: status2, version: status2 === "current" && current ? { value: current, status: status2 } : null };
  }
  let version2;
  let disabled = false;
  if (id === "codex") {
    const observed = codexEvidence(path, repo);
    if (!observed.version)
      return { status: observed.status, version: null };
    version2 = observed.version;
  }
  if (id === "cursor") {
    const manifest = readRecord2(join11(path, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"));
    if (manifest.name === "agentkit")
      version2 = packageVersion(manifest.version);
  }
  if (id === "claude") {
    const enabled = readRecord2(join11(path, "settings.json")).enabledPlugins;
    disabled = isRecord(enabled) && enabled["agentkit@agentkit"] === false;
    const plugins = readRecord2(join11(path, "plugins", "installed_plugins.json")).plugins;
    const entries = plugins?.["agentkit@agentkit"];
    if (Array.isArray(entries) && entries.length === 1 && typeof entries[0]?.installPath === "string" && existsSync5(entries[0].installPath)) {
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
  const recorded = readRecord2(join11(state, "installation.json")).repo ?? managedInstallationRoot(state);
  const configured = readRecord2(join11(state, "update-schedule.json")).repo;
  const skillsRoots = Object.entries(toolPaths).flatMap(([tool, path]) => {
    if (!path)
      return [];
    if (tool === "crew")
      return crewRoots(path).filter((root) => basename5(root) === "skills");
    const source = targetSource(join11(path, "skills", "design"));
    return source && isAbsolute4(source) && basename5(source) === "design" && basename5(dirname7(source)) === "skills" ? [dirname7(source)] : [];
  });
  const candidates = [recorded, configured, ...skillsRoots.map(dirname7), join11(home, ".agentkit")];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !isAbsolute4(candidate))
      continue;
    const manifest = readRecord2(join11(candidate, ".codex-plugin", "plugin.json"));
    if (manifest.name === "agentkit" && packageVersion(manifest.version))
      return realpathSync5(candidate);
  }
  return fallback;
}
function managedInstallationRoot(stateOverride) {
  const local = fileURLToPath(new URL("../../", import.meta.url));
  const paths = installPaths(local);
  const state = stateOverride ?? paths.state;
  const receipt = join11(state, "installation.json");
  try {
    const repo = lstatSync7(receipt, { throwIfNoEntry: false }) ? readRecord2(receipt).repo : ownsControlServiceLauncher({ ...paths, state }) ? local : void 0;
    if (typeof repo !== "string" || !isAbsolute4(repo))
      return;
    const manifest = readRecord2(join11(repo, ".codex-plugin", "plugin.json"));
    if (manifest.name !== "agentkit" || !packageVersion(manifest.version))
      return;
    const source = realpathSync5(repo);
    const worker = lstatSync7(join11(source, "hooks", "runtime", "install.mjs"));
    return worker.isFile() ? source : void 0;
  } catch {
    return;
  }
}
function readInstallationInventory(options = {}) {
  const defaultRepo = fileURLToPath(new URL("../../", import.meta.url));
  const suppliedRepo = resolve7(options.repo ?? defaultRepo);
  const paths = installPaths(suppliedRepo);
  const state = options.state ?? paths.state;
  const root = options.toolPaths ?? paths.tools;
  const repo = installationRoot(suppliedRepo, state, options.state ? dirname7(state) : paths.home, root);
  let detectedTools;
  try {
    if (!options.toolPaths)
      detectedTools = detectTools(paths);
  } catch {
  }
  const runtime = observedVersions(options.telemetry ?? join11(state, "telemetry"));
  const selection = readRecord2(join11(state, "plugins.json"));
  const selected = strings(selection.selected);
  const savedDelivery = readRecord2(join11(state, "delivery.json"));
  const resolvedDelivery = savedDelivery.resolved !== null && typeof savedDelivery.resolved === "object" ? savedDelivery.resolved : {};
  const savedProfiles = readRecord2(join11(state, "vault-profiles.json")).tools;
  const current = packageVersion(readRecord2(join11(repo, ".codex-plugin", "plugin.json")).version);
  const cachedPlugins = Object.entries(readRecord2(join11(state, "checkouts.json"))).flatMap(([id, value]) => {
    if (!value || typeof value !== "object")
      return [];
    const { ref, sha } = value;
    return typeof ref === "string" && typeof sha === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha) ? [{ id, ref, revision: sha }] : [];
  });
  return {
    agentkit: { version: current ?? "unknown" },
    globalSelection: { features: selected, offered: strings(selection.offered) },
    cachedPlugins,
    tools: tools.map((id) => {
      const path = root[id];
      const detected = detectedTools?.has(id) ?? Boolean(path && existsSync5(path));
      const mode = resolvedDelivery[id];
      const delivery = mode === "plugin" || mode === "links" ? mode : null;
      const enrolled = delivery !== null && savedDelivery.complete !== false;
      const features = [.../* @__PURE__ */ new Set(["obsidian", ...selected])].map((feature) => {
        let status = "unknown";
        if (!path)
          status = "missing";
        else if (feature === "desloppify")
          status = selected.includes(feature) ? "enabled" : "missing";
        else if (feature === "obsidian" && id === "crew") {
          const expected = join11(repo, "features", "obsidian");
          status = crewRoots(path).includes(expected) && existsSync5(join11(expected, "vault", "SKILL.md")) ? "enabled" : "missing";
        } else if (feature === "obsidian") {
          status = projectionStatus(join11(path, "skills", "vault"), join11(repo, "features", "obsidian", "vault"));
        }
        const configured = feature === "obsidian" && isRecord(savedProfiles) && typeof savedProfiles[id] === "boolean" ? savedProfiles[id] : void 0;
        const managed = feature === "obsidian" && ["codex", "claude", "cursor", "crew", "kilo", "opencode", "vibe", "freehand"].includes(id);
        return {
          id: feature,
          status,
          managed,
          scope: feature === "desloppify" ? "shared" : "per-tool",
          ...!managed && feature === "obsidian" ? { controlNotice: "Kiro CLI and Kiro IDE share Agentkit's skill root. Change Vault for both through setup." } : {},
          ...feature === "desloppify" ? { controlNotice: "Desloppify is a shared CLI dependency. Change it in Agentkit setup." } : {},
          ...configured === void 0 ? {} : { configured }
        };
      });
      const evidence = path && delivery ? toolEvidence(path, id, delivery, repo, current) : void 0;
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

// .typescript-build/src/installer/control-worker-dispatch.mjs
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync as rmSync6, writeFileSync as writeFileSync6 } from "node:fs";
import { join as join12 } from "node:path";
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
  const file = join12(paths.state, `control-${kind}-${id}.xml`);
  const quoted = [...args, id].map((arg) => /[ \t]/.test(arg) ? `"${arg.replace(/\\+$/, "$&$&")}"` : arg).join(" ");
  writeFileSync6(file, controlTaskXml(definition, name, quoted), { flag: "wx", mode: 384 });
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
    rmSync6(file, { force: true });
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

// .typescript-build/src/installer/updates/control-update-jobs.mjs
var uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
var jobFile = "control-release-update.json";
var lifetime = 2 * 60 * 1e3;
var plans = /* @__PURE__ */ new Map();
var names = {
  codex: "Codex",
  claude: "Claude Code",
  cursor: "Cursor",
  crew: "Kiro Crew",
  "kiro-cli": "Kiro CLI",
  "kiro-ide": "Kiro IDE",
  kilo: "Kilo",
  opencode: "OpenCode",
  vibe: "Vibe",
  freehand: "Freehand"
};
function enrolledTools(context) {
  return readInstallationInventory(context).tools.filter((tool) => tool.enrolled);
}
function controlUpdateBaseline(context) {
  const projection = enrolledTools(context).map((tool) => [tool.id, tool.delivery, tool.version, tool.features]);
  return createHash5("sha256").update(JSON.stringify([controlInstalledVersion(context.repo), projection])).digest("hex");
}
function readControlUpdateJob(context, id) {
  const data = readControlRecord(join13(context.state, jobFile));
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
    job.results = data.results.flatMap((result) => isRecord(result) && isTool(result.id) && typeof result.state === "string" && (typeof result.version === "string" || result.version === null) && (typeof result.observed === "string" || result.observed === null) ? [{ id: result.id, name: names[result.id], state: result.state, version: result.version, observed: result.observed }] : []);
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
  writeControlRecord(join13(context.state, jobFile), { ...job, repo: context.repo });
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
    tools: enrolledTools(context).map((tool) => ({ id: tool.id, name: names[tool.id], version: tool.version?.value ?? null })),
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
    const source = join13(context.repo, "hooks", "runtime", "control-update.mjs");
    if (!lstatSync8(source, { throwIfNoEntry: false })?.isFile() || realpathSync6(source) !== source) {
      throw new Error("The Control update worker is unavailable. Repair Agentkit Control first.");
    }
    const state = realpathSync6(context.state);
    const fromRepo = relative3(context.repo, state);
    if (!isAbsolute5(fromRepo) && fromRepo !== ".." && !fromRepo.startsWith(".." + sep3)) {
      throw new Error("The Control update state must be outside the installation.");
    }
    const root = join13(state, "control-update-worker");
    mkdirSync7(root, { recursive: true, mode: 448 });
    if (realpathSync6(root) !== root)
      throw new Error("The Control worker directory is not a real directory.");
    const directory = mkdtempSync5(join13(root, "job-"));
    const worker = join13(directory, "worker.mjs");
    try {
      copyFileSync2(source, worker);
      const paths = { ...installPaths(context.repo), state };
      writeControlRecord(join13(directory, "environment.json"), {
        XDG_STATE_HOME: dirname8(state),
        XDG_CONFIG_HOME: paths.config,
        XDG_DATA_HOME: dirname8(paths.data),
        CODEX_HOME: paths.tools.codex,
        CLAUDE_CONFIG_DIR: paths.tools.claude,
        ...profileEnvironment(paths),
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        ...paths.kiroCliProfile ? { KIRO_HOME: paths.kiroCliProfile } : {},
        ...process.env.KIRO_AGENT_CONFIG_DIR ? { KIRO_AGENT_CONFIG_DIR: resolve8(process.env.KIRO_AGENT_CONFIG_DIR) } : {}
      });
      dispatchControlWorker(paths, "update", [worker, context.repo, state, job.id], { id: job.id, onError: () => {
        try {
          failQueuedJob(context, job.id);
          rmSync7(directory, { force: true, recursive: true });
        } catch {
        }
      } });
    } catch (error) {
      rmSync7(directory, { force: true, recursive: true });
      throw error;
    }
  } catch (error) {
    failQueuedJob(context, job.id);
    throw error;
  }
}

// .typescript-build/hooks/telemetry/control-release-routes.mjs
function releaseContext(stateOverride) {
  const local = fileURLToPath2(new URL("../../", import.meta.url));
  const state = stateOverride ?? installPaths(local).state;
  const repo = managedInstallationRoot(state);
  return repo ? { repo, state } : void 0;
}
function view(context) {
  const inventory = readInstallationInventory(context);
  const scopes = /* @__PURE__ */ new Set();
  for (const tool of inventory.tools) {
    if (!tool.enrolled)
      continue;
    scopes.add(`tool:${tool.id}`);
    for (const feature of tool.features) {
      if (!(feature.configured ?? feature.status === "enabled"))
        continue;
      scopes.add(`feature:${feature.id}`);
      if (feature.id === "obsidian")
        scopes.add("feature:vault");
    }
  }
  return { ...readControlReleases(context, scopes), job: readControlUpdateJob(context) ?? null };
}
async function refreshView(context) {
  if (getControlReleasePolicy(context) !== "manual")
    await checkControlReleases(context);
  return { status: 200, body: view(context) };
}
async function controlReleaseRoute(request, path, origin, readBody, stateOverride) {
  const method = request.method;
  const listing = method === "GET" && path === "/api/releases";
  const policy = method === "PUT" && path === "/api/releases";
  const check = method === "POST" && path === "/api/check";
  const plan = method === "POST" && path === "/api/update/plan";
  const apply = method === "POST" && path === "/api/update/apply";
  const jobMatch = method === "GET" && /^\/api\/update\/jobs\/([a-f0-9-]{36})$/.exec(path);
  if (!listing && !policy && !check && !plan && !apply && !jobMatch)
    return;
  if (method !== "GET" && request.headers.origin !== origin) {
    return { status: 403, body: { error: "Open Agentkit Control to make changes." } };
  }
  const context = releaseContext(stateOverride);
  if (!context) {
    if (listing)
      return { status: 200, body: {
        installed: null,
        latest: null,
        policy: "manual",
        checkedAt: null,
        error: null,
        releases: [],
        job: null
      } };
    return { status: 409, body: { error: "Run Agentkit setup from the permanent installation to manage updates." } };
  }
  try {
    if (listing)
      return await refreshView(context);
    if (jobMatch) {
      const job = readControlUpdateJob(context, jobMatch[1]);
      return job ? { status: 200, body: job } : { status: 404, body: { error: "The update operation is unavailable." } };
    }
    const input = await readBody(request);
    if (!isRecord(input))
      return { status: 400, body: { error: "Use a JSON release request." } };
    const keys = Object.keys(input).length;
    if (policy && keys === 1 && isReleasePolicy(input.policy)) {
      configureControlReleasePolicy(context, input.policy);
      return await refreshView(context);
    }
    if (check && keys === 0) {
      await checkControlReleases(context, { force: true });
      return { status: 200, body: view(context) };
    }
    if (plan && keys === 1 && typeof input.version === "string" && input.version.length <= 60) {
      return { status: 200, body: createControlUpdatePlan(context, input.version) };
    }
    if (apply && keys === 1 && typeof input.id === "string" && input.id.length === 36) {
      const job = acceptControlUpdatePlan(context, input.id);
      return { status: 202, body: job, afterResponse: () => {
        try {
          startControlUpdateJob(context, job);
        } catch {
        }
      } };
    }
    return { status: 400, body: { error: "Choose a valid release or update policy." } };
  } catch (error) {
    return { status: 409, body: { error: error instanceof Error ? error.message : "The release operation is unavailable." } };
  }
}
export {
  controlReleaseRoute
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
