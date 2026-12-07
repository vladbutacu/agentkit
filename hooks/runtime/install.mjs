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
    function checkPathExt(path, options2) {
      var pathext = options2.pathExt !== void 0 ? options2.pathExt : process.env.PATHEXT;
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
    function checkStat(stat2, path, options2) {
      if (!stat2.isSymbolicLink() && !stat2.isFile()) {
        return false;
      }
      return checkPathExt(path, options2);
    }
    function isexe(path, options2, cb) {
      fs.stat(path, function(er, stat2) {
        cb(er, er ? false : checkStat(stat2, path, options2));
      });
    }
    function sync(path, options2) {
      return checkStat(fs.statSync(path), path, options2);
    }
  }
});

// node_modules/isexe/mode.js
var require_mode = __commonJS({
  "node_modules/isexe/mode.js"(exports, module) {
    module.exports = isexe;
    isexe.sync = sync;
    var fs = __require("fs");
    function isexe(path, options2, cb) {
      fs.stat(path, function(er, stat2) {
        cb(er, er ? false : checkStat(stat2, options2));
      });
    }
    function sync(path, options2) {
      return checkStat(fs.statSync(path), options2);
    }
    function checkStat(stat2, options2) {
      return stat2.isFile() && checkMode(stat2, options2);
    }
    function checkMode(stat2, options2) {
      var mod = stat2.mode;
      var uid = stat2.uid;
      var gid = stat2.gid;
      var myUid = options2.uid !== void 0 ? options2.uid : process.getuid && process.getuid();
      var myGid = options2.gid !== void 0 ? options2.gid : process.getgid && process.getgid();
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
    function isexe(path, options2, cb) {
      if (typeof options2 === "function") {
        cb = options2;
        options2 = {};
      }
      if (!cb) {
        if (typeof Promise !== "function") {
          throw new TypeError("callback not provided");
        }
        return new Promise(function(resolve9, reject) {
          isexe(path, options2 || {}, function(er, is) {
            if (er) {
              reject(er);
            } else {
              resolve9(is);
            }
          });
        });
      }
      core(path, options2 || {}, function(er, is) {
        if (er) {
          if (er.code === "EACCES" || options2 && options2.ignoreErrors) {
            er = null;
            is = false;
          }
        }
        cb(er, is);
      });
    }
    function sync(path, options2) {
      try {
        return core.sync(path, options2 || {});
      } catch (er) {
        if (options2 && options2.ignoreErrors || er.code === "EACCES") {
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
    var pathKey = (options2 = {}) => {
      const environment = options2.env || process.env;
      const platform = options2.platform || process.platform;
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
      let resolved2;
      try {
        resolved2 = which.sync(parsed.command, {
          path: env[getPathKey({ env })],
          pathExt: withoutPathExt ? path.delimiter : getPathExt(env)
        });
      } catch (e) {
      } finally {
        if (shouldSwitchCwd) {
          process.chdir(cwd);
        }
      }
      if (resolved2) {
        resolved2 = path.resolve(hasCustomCwd ? parsed.options.cwd : "", resolved2);
      }
      return resolved2;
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
    function parse3(command, args, options2) {
      if (args && !Array.isArray(args)) {
        options2 = args;
        args = null;
      }
      args = args ? args.slice(0) : [];
      options2 = Object.assign({}, options2);
      const parsed = {
        command,
        args,
        options: options2,
        file: void 0,
        original: {
          command,
          args
        }
      };
      return options2.shell ? parsed : parseNonShell(parsed);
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
    function spawn(command, args, options2) {
      const parsed = parse3(command, args, options2);
      const spawned = cp.spawn(parsed.command, parsed.args, parsed.options);
      enoent.hookChildProcess(spawned, parsed);
      return spawned;
    }
    function spawnSync3(command, args, options2) {
      const parsed = parse3(command, args, options2);
      const result = cp.spawnSync(parsed.command, parsed.args, parsed.options);
      result.error = result.error || enoent.verifyENOENTSync(result.status, parsed);
      return result;
    }
    module.exports = spawn;
    module.exports.spawn = spawn;
    module.exports.sync = spawnSync3;
    module.exports._parse = parse3;
    module.exports._enoent = enoent;
  }
});

// .typescript-build/src/installer/install.mjs
import { existsSync as existsSync14, readdirSync as readdirSync9, statSync as statSync10 } from "node:fs";
import { dirname as dirname9, join as join27 } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// .typescript-build/src/installer/updates/archive-update.mjs
import { createHash as createHash3 } from "node:crypto";
import { chmodSync as chmodSync2, lstatSync as lstatSync4, mkdirSync as mkdirSync2, mkdtempSync as mkdtempSync2, readFileSync as readFileSync3, readdirSync as readdirSync3, realpathSync as realpathSync3, renameSync as renameSync2, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { basename as basename2, dirname as dirname2, join as join5 } from "node:path";

// .typescript-build/src/installer/updates/archive-assets.mjs
import { createHash } from "node:crypto";
import { lstatSync as lstatSync2, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join as join2, resolve as resolve2 } from "node:path";
import { gunzipSync } from "node:zlib";

// .typescript-build/hooks/runtime/process.mjs
var import_cross_spawn = __toESM(require_cross_spawn(), 1);
import { spawnSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";
function executable(command) {
  const extensions = process.platform === "win32" && !/\.[^/\\]+$/.test(command) ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  for (const directory of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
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
function spawnOnHost(command, args, options2) {
  if (process.platform !== "win32")
    return spawnSync(command, args, options2);
  const program = executable(command) ?? command;
  if (isWindowsExecutable(program))
    return spawnSync(program, args, options2);
  if ([program, ...args].some((argument) => /[\r\n]/.test(argument))) {
    throw new Error("Windows command interpreters cannot safely receive multiline arguments.");
  }
  return import_cross_spawn.default.sync(program, args, options2);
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
function commandLine(args) {
  return args.map((part) => process.platform === "win32" ? `"${part}"` : shellQuote(part)).join(" ");
}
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
function describe(checkout2, ...args) {
  const result = runStatus("git", [...checkout2, "describe", "--tags", ...args]);
  if (result.status === 0)
    return result.stdout.trim();
  const diagnostic = result.diagnostic ?? `git exited ${result.status}`;
  if ((args.includes("--exact-match") || args.includes("--abbrev=0")) && /no tag exactly matches|no names found/i.test(diagnostic))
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
async function fetchReleaseFile(url, fetcher, asset = false) {
  const signal = AbortSignal.timeout(3e4);
  const headers = asset ? { "User-Agent": "Agentkit" } : {
    "User-Agent": "Agentkit",
    Accept: "application/vnd.github+json"
  };
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await fetcher(url, { redirect: "manual", signal, headers });
    if (response.ok)
      return response;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (response.status < 300 || response.status >= 400 || !location) {
      throw new Error(`GitHub returned HTTP ${response.status} while reading the Agentkit release.`);
    }
    url = new URL(location, url);
    if (!asset || url.protocol !== "https:" || url.port || url.username || url.password || !assetHosts.has(url.hostname)) {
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
async function releaseMetadata(url, fetcher, expected) {
  const release = JSON.parse((await bytes(await fetchReleaseFile(url, fetcher), 2 * 1024 * 1024)).toString());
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
function tar(directory, args) {
  const result = spawnOnHost("tar", args, {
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
    const operation = args.some((argument) => argument.startsWith("-t")) ? "list" : "extract";
    const diagnostic = result.error ? `spawn error ${"code" in result.error ? String(result.error.code) : "unknown"}` : result.stderr.trim().replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@").replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
    throw new Error(`Could not ${operation} the verified Agentkit archive (exit ${result.status ?? -1}): ${diagnostic || "tar reported an error"}.`, {
      cause: result.error
    });
  }
  return result.stdout.replace(/\r?\n$/, "");
}
function checkTar(directory, file) {
  const names = tar(directory, ["-tf", file]).split(/\r?\n/);
  const entries = tar(directory, ["-tvf", file]).split(/\r?\n/);
  const seen = /* @__PURE__ */ new Set();
  if (names.length !== entries.length)
    throw new Error("The Agentkit archive directory listing is invalid.");
  for (const [index, name] of names.entries()) {
    const relative3 = name.replace(/\/$/, "");
    const parts = relative3.split("/");
    if (parts[0] !== "agentkit" || parts.some((part) => !/^[a-zA-Z0-9._-][a-zA-Z0-9._ -]*$/.test(part) || /[. ]$/.test(part) || /^(?:\.git|(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\..*)?)$/i.test(part)) || seen.has(relative3.toLowerCase())) {
      throw new Error("The Agentkit archive contains an unsafe or duplicate path.");
    }
    const entry2 = entries[index] ?? "";
    const kind = name.endsWith("/") ? "d" : "-";
    if (entry2[0] !== kind || !entry2.endsWith(` ${name}`) || !/^[drwx-]+$/.test(entry2.slice(0, 10)) || relative3 === "agentkit" && kind !== "d") {
      throw new Error("The Agentkit archive must contain only regular files and directories.");
    }
    seen.add(relative3.toLowerCase());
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
  const file = join2(stage, "verified.tar");
  writeFileSync(file, gunzipSync(contents, { maxOutputLength: maxTarSize }), { flag: "wx", mode: 384 });
  const root = join2(stage, "agentkit");
  let stagingError;
  try {
    checkTar(stage, file);
    tar(stage, ["--no-same-owner", "--no-same-permissions", "--no-xattrs", "--no-acls", "-xkf", file]);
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
      rmSync(file, { force: true });
    } catch (cleanupError) {
      const path = `Could not remove staged Agentkit archive ${file}`;
      if (stagingError === void 0)
        throw new Error(`${path}.`, { cause: cleanupError });
      const detail = (error) => error instanceof Error ? error.message : String(error);
      throw new AggregateError([stagingError, cleanupError], `Could not stage the verified Agentkit archive: ${detail(stagingError)}. ${path}: ${detail(cleanupError)}.`);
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
  constructor(path, cause) {
    super(`Invalid JSON object: ${path}`, { cause });
    this.name = "InvalidJsonContentError";
  }
};
function readJson(path) {
  let text;
  try {
    text = readFileSync2(path, "utf8");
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
  return readFileSync2(path, "utf8").replace(/\r\n?/g, "\n");
}
function isLink(path) {
  return lstatSync3(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}
function present(path) {
  return lstatSync3(path, { throwIfNoEntry: false }) !== void 0;
}
function resolved(path) {
  try {
    return realpathSync2(path);
  } catch {
    return resolve3(path);
  }
}
function resolvedWithMissing(path) {
  let current = resolve3(path);
  const missing = [];
  while (!lstatSync3(current, { throwIfNoEntry: false })) {
    const parent = dirname(current);
    if (parent === current)
      throw new Error(`Cannot resolve path: ${path}`);
    missing.unshift(basename(current));
    current = parent;
  }
  return resolve3(realpathSync2(current), ...missing);
}
function within(path, root) {
  const suffix = relative(root, path);
  return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`);
}
function filterHookGroups(groups, remove) {
  return groups.flatMap((group) => {
    if (!isRecord(group) || !Array.isArray(group.hooks))
      return [group];
    const hooks = group.hooks.filter((hook) => !remove(hook));
    if (hooks.length === group.hooks.length)
      return [group];
    return hooks.length ? [{ ...group, hooks }] : [];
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
  writeJson(path, value, hostRoot) {
    this.validateNativePath(path, hostRoot);
    if (!isLink(path) && existsSync2(path) && isDeepStrictEqual(readJson(path), value))
      return;
    this.writeText(path, JSON.stringify(value, null, 2) + "\n", hostRoot);
  }
  writeStateJson(name, value) {
    if (this.dryRun)
      return;
    if (!/^[a-z][a-z0-9-]*\.json(?![\s\S])/u.test(name))
      throw new Error(`Invalid installer state file: ${name}`);
    this.writeFile(join3(this.state, name), JSON.stringify(value, null, 2) + "\n", false);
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
    const target = resolve3(path);
    const lexicalRoot = resolve3(hostRoot);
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
    const old = lstatSync3(path, { throwIfNoEntry: false });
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
      const suffix = within(resolve3(path), resolve3(this.home)) ? relative(resolve3(this.home), resolve3(path)) : this.externalBackupSuffix(path, hostRoot);
      const destination = join3(this.backup, suffix);
      mkdirSync(dirname(destination), { mode: 448, recursive: true });
      if (!existsSync2(destination)) {
        copyFileSync(path, destination);
        chmodSync(destination, 384);
      }
    }
    mkdirSync(dirname(path), { recursive: true });
    const temporary = mkdtempSync(join3(dirname(path), ".agentkit-"));
    let operationFailure;
    let operationFailed = false;
    try {
      const pending = join3(temporary, basename(path));
      writeFileSync2(pending, text, { encoding: "utf8", mode: old ? old.mode & 511 : 384 });
      renameSync(pending, path);
    } catch (error) {
      operationFailed = true;
      operationFailure = error;
    }
    try {
      rmSync2(temporary, { recursive: true, force: true });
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
    const root = resolve3(hostRoot);
    const target = resolve3(path);
    const suffix = relative(root, target);
    if (!within(target, root) || !suffix || isAbsolute(suffix)) {
      throw new Error(`Native configuration is outside its configured root: ${path}`);
    }
    const canonicalRoot = resolvedWithMissing(root);
    const key = createHash2("sha256").update(canonicalRoot).digest("hex");
    return join3("external", key, suffix);
  }
  removeFile(path, hostRoot) {
    this.validateNativeParent(path, hostRoot);
    console.log(`Remove ${path}`);
    if (!this.dryRun)
      unlinkSync(path);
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
        throw new Error(`Refusing to replace existing content: ${target}`);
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
      throw new Error(`Refusing to replace existing content: ${target}`);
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
          throw new Error(`Refusing to replace existing content: ${target}`);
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
import { homedir, tmpdir } from "node:os";
import { isAbsolute as isAbsolute2, join as join4, parse, resolve as resolve4, sep as sep2 } from "node:path";
function customKiroProfile(home, configured) {
  if (!configured || !isAbsolute2(configured))
    return void 0;
  const profile = resolved(configured);
  if (profile === parse(profile).root || within(resolved(home), profile) || profile === resolved(join4(home, ".kiro"))) {
    return void 0;
  }
  return profile;
}
function vibeHome(home, value) {
  if (!value)
    return join4(home, ".vibe");
  if (value === "~")
    return home;
  if (value.startsWith("~/") || value.startsWith(`~${sep2}`))
    return resolve4(home + value.slice(1));
  return resolve4(value);
}
function installPaths(repo) {
  const home = homedir();
  const env = process.env;
  const config = resolve4(env.XDG_CONFIG_HOME ?? join4(home, ".config"));
  const state = join4(resolve4(env.XDG_STATE_HOME ?? join4(home, ".local", "state")), "agentkit");
  const data = join4(resolve4(env.XDG_DATA_HOME ?? join4(home, ".local", "share")), "agentkit");
  const codex = resolve4(env.CODEX_HOME ?? join4(home, ".codex"));
  const claude = resolve4(env.CLAUDE_CONFIG_DIR ?? join4(home, ".claude"));
  const vibe = vibeHome(home, env.VIBE_HOME);
  const tools2 = {
    codex,
    claude,
    "kiro-ide": join4(home, ".kiro"),
    "kiro-cli": join4(home, ".kiro"),
    crew: join4(home, ".kiro", "crew"),
    cursor: join4(home, ".cursor"),
    kilo: join4(home, ".kilo"),
    opencode: join4(config, "opencode"),
    vibe,
    freehand: resolve4(env.FREEHAND_HOME || join4(home, ".freehand"))
  };
  const kiroCliProfile = customKiroProfile(home, env.KIRO_HOME);
  return { repo, home, config, state, data, tools: tools2, ...kiroCliProfile ? { kiroCliProfile } : {} };
}
var tools = ["codex", "claude", "kiro-ide", "kiro-cli", "crew", "cursor", "kilo", "opencode", "vibe", "freehand"];
function profileEnvironment({ tools: tools2 }) {
  return { VIBE_HOME: tools2.vibe, FREEHAND_HOME: tools2.freehand };
}
function isTool(value) {
  return typeof value === "string" && tools.includes(value);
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
      throw new Error(`Agentkit is in a temporary directory: ${source}. Set up the release in an unused permanent directory such as ${join4(home, ".agentkit")}, then rerun from there.`);
    }
  }
}
var sharedReaders = /* @__PURE__ */ new Set(["codex", "cursor", "kilo", "opencode", "vibe", "freehand"]);

// .typescript-build/src/installer/diagnostics.mjs
function recoveryDiagnostic(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@").replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
}

// .typescript-build/src/installer/updates/archive-update.mjs
var marker2 = ".agentkit-package";
var archiveEntry = join5("hooks", "runtime", "install.mjs");
var official = { latest: latestArchive, published: publishedArchive, stage: stageArchive };
function stat(path) {
  return lstatSync4(path, { throwIfNoEntry: false });
}
function isArchiveInstall(repo) {
  const file = join5(repo, marker2);
  return stat(repo)?.isDirectory() === true && !stat(join5(repo, ".git")) && stat(file)?.isFile() === true && readFileSync3(file, "utf8") === "agentkit\n";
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
  const manifest = join5(root, ".codex-plugin", "plugin.json");
  if (realpathSync3(manifest) !== manifest)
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
  return newer(latest.version, current) ? `agentkit v${latest.version} available (running v${current}). Run: node ${shellQuote2(join5(repo, archiveEntry))} --update` : "";
}
function treeHash(root) {
  const hash = createHash3("sha256");
  let size = 0;
  let count = 0;
  for (const item of readdirSync3(root, { recursive: true, encoding: "utf8" }).sort()) {
    const path = join5(root, item);
    const info = lstatSync4(path);
    if (++count > 1e4 || !info.isDirectory() && !info.isFile())
      return "";
    size += info.isFile() ? info.size : 0;
    if (size > 128 * 1024 * 1024)
      return "";
    const ownerMode = process.platform === "win32" ? 0 : info.mode & 448;
    hash.update(JSON.stringify([item, info.isDirectory() ? "directory" : info.size, ownerMode]));
    if (info.isFile())
      hash.update(readFileSync3(path));
  }
  return hash.digest("hex");
}
function archiveJournal(state, repo) {
  return join5(state, `archive-update-${createHash3("sha256").update(repo).digest("hex")}.json`);
}
function readJournal(path) {
  const info = stat(path);
  if (!info)
    return void 0;
  if (!info.isFile() || info.size > 1024)
    throw new Error(`Invalid Agentkit archive recovery record: ${path}`);
  const text = readFileSync3(path, "utf8");
  let value;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    throw new Error(`Invalid Agentkit archive recovery record: ${path}`, { cause });
  }
  if (!isRecord(value))
    throw new Error(`Invalid Agentkit archive recovery record: ${path}`);
  const { version: version2, before, after, installer } = value;
  const tools2 = value.tools;
  if (typeof version2 !== "string" || typeof before !== "string" || typeof after !== "string" || typeof installer !== "string" || ![before, after, installer].every((entry2) => /^[a-f0-9]{64}$/.test(entry2)) || tools2 !== void 0 && !validToolSelection(tools2)) {
    throw new Error(`Invalid Agentkit archive recovery record: ${path}`);
  }
  try {
    if (!version(version2))
      throw new Error("Invalid Agentkit archive version");
  } catch (cause) {
    throw new Error(`Invalid Agentkit archive recovery record version: ${path}`, { cause });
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
function writeJournal(path, record) {
  const folder = mkdtempSync2(join5(dirname2(path), ".archive-recovery-"));
  withCleanup(`archive recovery journal at ${path}`, () => {
    const pending = join5(folder, "recovery.json");
    writeFileSync3(pending, JSON.stringify(record), { flag: "wx", mode: 384 });
    if (stat(path))
      throw new Error("An Agentkit archive recovery record already exists");
    renameSync2(pending, path);
  }, () => rmSync3(folder, { recursive: true, force: true }));
}
function finishArchive(previous, journalFile, before) {
  if (treeHash(previous) !== before)
    throw new Error(`Agentkit was updated. A locally modified backup remains at ${previous}`);
  const cleanup = mkdtempSync2(join5(dirname2(previous), ".agentkit-cleanup-"));
  const staged = join5(cleanup, "previous");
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
function refreshAndFinalize(previous, journalFile, before, refresh) {
  const status = refresh();
  if (status === 0)
    finishArchive(previous, journalFile, before);
  return status;
}
async function updateArchive(repo, state, options2) {
  repo = join5(realpathSync3(dirname2(repo)), basename2(repo));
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
      const status = refreshAndFinalize(previous, journalFile, journal.before, () => options2.refresh(effectiveTools));
      return status;
    }
  }
  if (journal)
    rmSync3(journalFile);
  const current = installedVersion(repo);
  const source = options2.source ?? official;
  const latest = await source.latest();
  if (!newer(latest.version, current))
    return 0;
  const scratch = mkdtempSync2(join5(dirname2(repo), ".agentkit-update-"));
  try {
    const beforeDir = join5(scratch, "current");
    const afterDir = join5(scratch, "next");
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
    const installer = createHash3("sha256").update(readFileSync3(join5(beforePackage, archiveEntry))).digest("hex");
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
    const status = refreshAndFinalize(previous, journalFile, before, () => options2.refresh(effectiveTools));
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
import { existsSync as existsSync3, readFileSync as readFileSync4, readdirSync as readdirSync4, statSync as statSync5 } from "node:fs";
import { join as join6 } from "node:path";

// .typescript-build/src/installer/instructions.mjs
import { statSync as statSync4 } from "node:fs";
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
function isFile(path) {
  return statSync4(path, { throwIfNoEntry: false })?.isFile() ?? false;
}
function foreignInstructions(path, writer, hostRoot) {
  writer?.validateNativeParent(path, hostRoot);
  return !isLink(path) && isFile(path) && !split(readText(path));
}
function syncInstructions(writer, path, source, body, mode, former = source, hostRoot) {
  writer.validateNativeParent(path, hostRoot);
  const legacy = isLink(path) && resolved(path) === resolved(former);
  if (legacy)
    writer.removeFile(path, hostRoot);
  else if (isLink(path)) {
    console.log(`PENDING: ${path} is a symlink you manage; agentkit leaves it alone`);
    return;
  }
  const text = renderInstructions(!legacy && isFile(path) ? readText(path) : void 0, source, body, mode);
  if (text === void 0)
    console.log(`Keep your ${path}; rerun with --instructions append or replace to change it`);
  else if (legacy && writer.dryRun)
    console.log(`Update ${path}`);
  else
    writer.writeText(path, text, hostRoot);
}
function removeInstructions(writer, path, former, hostRoot) {
  writer.validateNativeParent(path, hostRoot);
  if (isLink(path)) {
    if (resolved(path) === resolved(former))
      writer.removeFile(path, hostRoot);
  } else if (isFile(path)) {
    const rest = stripInstructions(readText(path));
    if (rest === "")
      writer.removeFile(path, hostRoot);
    else if (rest !== void 0)
      writer.writeText(path, rest, hostRoot);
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
    const { repository: repository2, ref, marketplace: marketplace3, skills: skills2, opencode, cli, description: description2 } = entry2;
    if (typeof repository2 !== "string" || !/^https:\/\/[^/\s]+\/[^\s]+\.git$(?![\s\S])/.test(repository2)) {
      throw new Error(`Invalid repository URL for ${name}: ${String(repository2)}`);
    }
    if (ref !== void 0 && ref !== null && (typeof ref !== "string" || !/^[^\s-][^\s]*$(?![\s\S])/.test(ref))) {
      throw new Error(`Invalid ref for ${name}: ${JSON.stringify(ref)}`);
    }
    if (marketplace3 !== void 0 && (typeof marketplace3 !== "string" || !/^[a-z0-9][a-z0-9-]*$(?![\s\S])/.test(marketplace3))) {
      throw new Error(`Invalid marketplace for ${name}`);
    }
    for (const [key, path] of [["skills", skills2], ["opencode", opencode]]) {
      if (path !== void 0 && (typeof path !== "string" || !path || path.startsWith("/") || /[\\:\r\n\0]/.test(path) || path.split("/").includes(".."))) {
        throw new Error(`Invalid ${key} path for ${name}`);
      }
    }
    if (cli !== void 0 && typeof cli !== "boolean")
      throw new Error(`Invalid cli for ${name}`);
    if (description2 !== void 0 && typeof description2 !== "string")
      throw new Error(`Invalid description for ${name}`);
    entries.push([name, {
      repository: repository2,
      ...typeof ref === "string" ? { ref } : {},
      ...typeof marketplace3 === "string" ? { marketplace: marketplace3 } : {},
      ...typeof skills2 === "string" ? { skills: skills2 } : {},
      ...typeof opencode === "string" ? { opencode } : {},
      ...typeof cli === "boolean" ? { cli } : {},
      ...typeof description2 === "string" ? { description: description2 } : {}
    }]);
  }
  return Object.fromEntries(entries);
}
function loadManifest(paths) {
  return {
    ...validateManifest(JSON.parse(readFileSync4(join6(paths.repo, "hooks", "runtime", "plugins", "manifest.json"), "utf8"))),
    obsidian: {
      feature: "features/obsidian",
      description: "an Obsidian knowledge vault agents share with you: agentkit's vault skill, with setup, capture, recall, lint, prune and a nightly dream"
    }
  };
}
function strings(value) {
  return Array.isArray(value) && value.every((entry2) => typeof entry2 === "string") ? value : void 0;
}
function storedSelection(state) {
  const path = join6(state, "plugins.json");
  if (!existsSync3(path))
    return void 0;
  let saved;
  try {
    saved = readJson(path);
  } catch (error) {
    if (error instanceof InvalidJsonContentError)
      return void 0;
    throw error;
  }
  const selected = strings(saved.selected) ?? [];
  const offered = strings(saved.offered) ?? selected;
  return { selected: new Set(selected), offered: new Set(offered) };
}
function catalog(manifest, names) {
  return [...names].sort().map((name) => `${name} (${manifest[name]?.description ?? "no description"})`).join(", ");
}
function requestedPlugins(manifest, requested) {
  const names = new Set(Object.keys(manifest));
  const wanted = new Set(requested.split(",").map((name) => name.trim()).filter(Boolean));
  if (wanted.size === 1 && wanted.has("all"))
    return names;
  if (wanted.size === 1 && wanted.has("none"))
    return /* @__PURE__ */ new Set();
  const unknown = [...wanted].filter((name) => !names.has(name)).sort();
  if (unknown.length)
    throw new Error(`Unknown plugins: ${unknown.join(", ")}. Available: ${catalog(manifest, names)}`);
  return wanted;
}
async function selectPlugins(manifest, requested, files, prompt, useSaved = false, validate) {
  const names = new Set(Object.keys(manifest));
  const decided = (plugins, offered2) => {
    validate?.(plugins);
    return { selected: plugins, preference: { selected: [...plugins].sort(), offered: [...offered2].sort() } };
  };
  if (requested)
    return decided(requestedPlugins(manifest, requested), names);
  const saved = storedSelection(files.state);
  const selected = new Set([...saved?.selected ?? []].filter((name) => names.has(name)));
  const offered = saved?.offered ?? /* @__PURE__ */ new Set();
  const unasked = [...names].filter((name) => !offered.has(name)).sort();
  if (!unasked.length || useSaved && saved) {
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
    return decided(selected, /* @__PURE__ */ new Set([...offered, ...names]));
  }
  if (!saved) {
    throw new Error(`Choose the plugins and features to install. Available: ${catalog(manifest, names)}. Ask the user, then rerun with --plugins <comma-separated-names>, --plugins all or --plugins none.`);
  }
  const add = [.../* @__PURE__ */ new Set([...selected, ...unasked])].sort().join(",");
  const keep = [...selected].sort().join(",") || "none";
  throw new Error(`New plugins to choose: ${catalog(manifest, unasked)}. Ask the user, then rerun with --plugins ${add} to add them, or --plugins ${keep} to skip them.`);
}
function persistPluginSelection(files, manifest, selected) {
  const names = new Set(Object.keys(manifest));
  const previous = storedSelection(files.state);
  files.writeStateJson("plugins.json", {
    selected: [...selected].sort(),
    offered: [.../* @__PURE__ */ new Set([...previous?.offered ?? [], ...names])].sort()
  });
}
function detectTools(paths, kiroApps = ["/Applications/Kiro.app", join6(paths.home, "Applications", "Kiro.app")]) {
  const selected = /* @__PURE__ */ new Set();
  for (const tool of Object.keys(paths.tools)) {
    if (tool === "kilo") {
      const editors = [".vscode", ".vscode-insiders", ".cursor", ".windsurf"];
      const extensions = editors.some((editor) => {
        const folder = join6(paths.home, editor, "extensions");
        return statSync5(folder, { throwIfNoEntry: false })?.isDirectory() && readdirSync4(folder).some((name) => name.startsWith("kilocode.kilo-code-"));
      });
      if (executable("kilo") || existsSync3(join6(paths.home, ".kilo")) || existsSync3(join6(paths.config, "kilo")) || extensions)
        selected.add(tool);
    } else if (tool === "kiro-ide") {
      if (executable("kiro") || kiroApps.some(existsSync3))
        selected.add(tool);
    } else if (tool === "kiro-cli") {
      if (executable(tool))
        selected.add(tool);
    } else if (executable(tool === "crew" ? "kirocrew" : tool) || existsSync3(paths.tools[tool])) {
      selected.add(tool);
    }
  }
  return selected;
}
function keptInstructionFiles(state) {
  return new Set(strings(readJson(join6(state, "instructions.json")).keep) ?? []);
}
async function chooseInstructionModes(paths, requested, files, prompt, hostRootFor) {
  const modes = /* @__PURE__ */ new Map();
  const kept = keptInstructionFiles(files.state);
  for (const path of paths.filter((path2) => foreignInstructions(path2, files, hostRootFor?.(path2)))) {
    if (requested)
      modes.set(path, requested);
    else if (kept.has(path))
      modes.set(path, "keep");
    else if (prompt) {
      console.log(`WARNING: ${path} already holds your own instructions.
  keep     leave it as it is, without agentkit's instructions
  append   add agentkit's instructions below yours
  replace  use only agentkit's instructions; yours are backed up first`);
      const answer = (await prompt("Choose keep, append or replace [keep]: ")).trim().toLowerCase() || "keep";
      const mode = instructionModes.find((choice) => choice === answer);
      if (!mode)
        throw new Error(`Unknown choice for ${path}: ${answer}`);
      modes.set(path, mode);
    } else {
      throw new Error(`${path} already holds your own instructions. Ask the user, then rerun with --instructions keep (leave it), --instructions append (add agentkit's below yours) or --instructions replace (yours are backed up first).`);
    }
  }
  return modes;
}
function persistInstructionModes(files, modes) {
  if (files.dryRun || !modes.size)
    return;
  const kept = keptInstructionFiles(files.state);
  for (const [path, mode] of modes) {
    if (mode === "keep")
      kept.add(path);
    else
      kept.delete(path);
  }
  files.writeStateJson("instructions.json", { keep: [...kept].sort() });
}
function dreamQuestion(available) {
  const names = Object.keys(available).sort();
  const found = names.join(", ") || "none of the supported agent CLIs";
  const example = names[0] ?? "<cli>";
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
  const store = join6(state, "dream.json");
  if (!existsSync3(store))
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
async function chooseDream(requested, available, files, prompt) {
  if (!requested) {
    const saved = savedDream(files.state, available);
    if (saved)
      return saved;
  }
  if (!requested) {
    if (!prompt)
      throw new Error(dreamQuestion(available));
    const names = [...Object.keys(available).sort(), "command", "none"].join("/");
    const runner = (await prompt(`Run the nightly vault dream with [${names}] (none): `)).trim().toLowerCase() || "none";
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
function persistDream(files, dream) {
  files.writeStateJson("dream.json", dream);
}

// .typescript-build/src/installer/codex-models.mjs
var import_cross_spawn2 = __toESM(require_cross_spawn(), 1);
import { mkdtempSync as mkdtempSync3, rmSync as rmSync4 } from "node:fs";
import { tmpdir as tmpdir2 } from "node:os";
import { join as join8 } from "node:path";

// .typescript-build/src/installer/subagent-preferences.mjs
import { join as join7 } from "node:path";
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
  return resolveCodexSubagentRecord(readJson(join7(stateDirectory, preferenceFilename)), requested, models, askForMissing);
}
function isCodexReasoningEffort(value) {
  return typeof value === "string" && standardCodexEfforts.includes(value);
}
function selectedCodexSubagentPreferences(files, requested, models = []) {
  const choice = resolveCodexSubagentChoice(files.state, requested, models, false);
  if (choice.step !== "done")
    throw new Error("Codex subagent preferences are incomplete");
  return choice.preferences;
}
function validateRequestedCodexSubagentPreferences(requested, models = []) {
  const model = requested.model === void 0 || requested.model === "inherit" ? null : requested.model;
  const reasoningEffort = requested.reasoningEffort === void 0 || requested.reasoningEffort === "inherit" ? null : validateCodexEffort(requested.reasoningEffort);
  validateCodexSubagentPreferences({ model, reasoningEffort }, models);
}
function saveCodexSubagentPreferences(files, preferences) {
  files.writeStateJson(preferenceFilename, {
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
  const isolatedHome = mkdtempSync3(join8(tmpdir2(), "agentkit-codex-models-"));
  return new Promise((resolve9) => {
    let output = "";
    let receivedChars = 0;
    let requestedModels = false;
    let result;
    let timer;
    let forceTimer;
    const child = (0, import_cross_spawn2.default)("codex", ["app-server"], {
      env: { ...process.env, CODEX_HOME: isolatedHome },
      stdio: ["pipe", "pipe", "ignore"]
    });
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
      try {
        rmSync4(isolatedHome, { recursive: true, force: true });
      } catch {
        console.error("Agentkit could not remove its temporary Codex model directory.");
      }
      resolve9(result ?? []);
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
        const end2 = output.indexOf("\n");
        if (end2 < 0)
          break;
        const line = output.slice(0, end2);
        output = output.slice(end2 + 1);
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
import { existsSync as existsSync6, lstatSync as lstatSync5, readdirSync as readdirSync5, statSync as statSync6 } from "node:fs";
import { join as join12 } from "node:path";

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
function extractValue(ctx, end2) {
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
    return parseNumber(ctx, ctx.p, ctx.s.charCodeAt(++ctx.p), 44 - c, end2);
  }
  if (ctx.s.charCodeAt(ctx.p + 4) === 45 && ctx.s.charCodeAt(ctx.p + 7) === 45) {
    return parseDate(ctx, c, end2);
  }
  if (ctx.s.charCodeAt(ctx.p + 2) === 58) {
    return parseTime(ctx, c, end2);
  }
  return parseNumber(ctx, ctx.p, c, 0, end2);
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
function parseKey(ctx, end2 = 61) {
  let startPtr;
  let state = 0;
  let parsed = [];
  let sliceStart;
  let c = ctx.s.charCodeAt(startPtr = ctx.p);
  do {
    if (c === end2) {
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
function parse2(toml, options2 = {}) {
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
import { existsSync as existsSync4, mkdirSync as mkdirSync3, mkdtempSync as mkdtempSync4, renameSync as renameSync3, rmSync as rmSync5, symlinkSync as symlinkSync2 } from "node:fs";
import { dirname as dirname3, isAbsolute as isAbsolute3, join as join9, resolve as resolve5 } from "node:path";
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
  if (existsSync4(target) && !existsSync4(join9(target, ".git"))) {
    if (!replaceStaleCache)
      throw new Error(`Refusing to replace existing folder without a Git checkout: ${target}`);
    console.log(`Replace stale cache ${target}`);
    if (writer.dryRun)
      return target;
    rmSync5(target, { recursive: true });
  }
  if (existsSync4(target)) {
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
    const temp = mkdtempSync4(join9(dirname3(target), ".agentkit-checkout-"));
    withCleanup(`dependency checkout at ${target}`, () => {
      const source = join9(temp, "source");
      run("git", ["init", "-q", source]);
      run("git", ["-C", source, "remote", "add", "origin", repository2]);
      run("git", ["-C", source, "fetch", "--depth", "1", "origin", ref]);
      run("git", ["-C", source, "reset", "-q", "--hard", "FETCH_HEAD"]);
      renameSync3(source, target);
    }, () => rmSync5(temp, { recursive: true, force: true }));
  }
  const sha = run("git", [...verifiedGitDirectoryArgs(target), "rev-parse", "HEAD"]);
  const marker4 = join9(writer.state, "checkouts.json");
  writer.writeStateJson("checkouts.json", { ...readJson(marker4), [receiptKey]: { ref, sha } });
  return target;
}
function nativeSettings(writer, paths, tool) {
  const config = tool === "codex" ? join9(paths.tools.codex, "config.toml") : join9(paths.tools.claude, "settings.json");
  writer.validateNativePath(config, paths.tools[tool]);
  if (!existsSync4(config))
    return void 0;
  return tool === "codex" ? parse2(readText(config)) : readJson(config);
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
      const cache = join9(paths.tools.claude, "plugins", "known_marketplaces.json");
      writer.validateNativePath(cache, paths.tools.claude);
      const cached = readJson(cache);
      return Object.hasOwn(cached, "agentkit") ? { kind: "foreign" } : { kind: "unconfigured" };
    }
    const pending = readJson(join9(paths.state, codexMigration));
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
      writer.writeJson(join9(paths.tools.claude, "settings.json"), {
        ...settings,
        extraKnownMarketplaces: {
          ...settings.extraKnownMarketplaces,
          agentkit: { ...current, ...before, source: current.source }
        }
      }, paths.tools.claude);
    }
    return;
  }
  const marker4 = join9(paths.state, codexMigration);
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
      if (existsSync4(marker4))
        writer.removeFile(marker4);
    } catch (recoveryError) {
      throw new Error(`Could not register the pinned Codex marketplace (${recoveryDiagnostic(error)}); recovery failed while trying to restore its previous source or clear migration state (${recoveryDiagnostic(recoveryError)}). Retry the install.`, { cause: new AggregateError([error, recoveryError]) });
    }
    throw new Error(`Could not register the pinned Codex marketplace (${recoveryDiagnostic(error)}); the previous marketplace state was restored. Retry the install.`, { cause: error });
  }
  if (existsSync4(marker4))
    writer.removeFile(marker4);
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
  const environment = join9(writer.data, "desloppify");
  const scripts = join9(environment, windows ? "Scripts" : "bin");
  const command = join9(scripts, windows ? "desloppify.exe" : "desloppify");
  const link = join9(writer.home, ".local", "bin", "desloppify");
  const installed = executable("desloppify");
  if (installed && resolved(installed) !== resolved(command)) {
    console.log("Keep installed Desloppify CLI; upstream owns its version");
    return;
  }
  const checkout2 = readJson(join9(writer.state, "checkouts.json")).desloppify;
  const sha = isRecord(checkout2) && typeof checkout2.sha === "string" ? checkout2.sha : void 0;
  const installedPin = readJson(join9(writer.state, "desloppify-install.json"));
  if (!windows && present(link) && (!isLink(link) || readTargetSource(link) !== resolve5(command))) {
    throw new Error(`Refusing to replace existing executable: ${link}`);
  }
  if (sha && installedPin.ref === ref && installedPin.sha === sha && existsSync4(command)) {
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
  if (existsSync4(environment) && !existsSync4(join9(environment, "pyvenv.cfg"))) {
    rmSync5(environment, { recursive: true });
  }
  if (!existsSync4(command)) {
    const python = compatiblePython();
    if (!python)
      throw new Error("Managed Desloppify requires Python 3.11 or newer to create its isolated environment");
    run(python, ["-m", "venv", environment]);
  }
  run(join9(scripts, windows ? "python.exe" : "python"), ["-m", "pip", "install", "--upgrade", `${source}[full]`]);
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
import { existsSync as existsSync5, mkdirSync as mkdirSync4, renameSync as renameSync4 } from "node:fs";
import { join as join11 } from "node:path";

// .typescript-build/src/installer/hosts/cursor/hooks.mjs
import { join as join10, sep as sep3 } from "node:path";
var engineeringEvents = ["sessionStart", "beforeSubmitPrompt"];
var telemetryEvents = [...engineeringEvents, "sessionEnd", "stop", "postToolUse", "postToolUseFailure", "subagentStart", "subagentStop"];
function syncCursorHooks(writer, paths, enabled) {
  const path = join10(paths.tools.cursor, "hooks.json");
  writer.validateNativePath(path, paths.tools.cursor);
  if (!enabled && !present(path))
    return;
  const settings = readJson(path);
  if (settings.hooks !== void 0 && !isRecord(settings.hooks))
    throw new Error("Invalid Cursor hooks configuration");
  const hooks = { ...settings.hooks };
  const entry2 = join10("hooks", "engineering", "engineering-mode.mjs");
  const recorder = join10("hooks", "telemetry", "record.mjs");
  const args = ["cursor", "--agentkit-managed"];
  const command = commandLine([process.execPath, join10(paths.repo, entry2), ...args]);
  const record = commandLine([process.execPath, join10(paths.repo, recorder), ...args]);
  const suffix = ` ${commandLine(args)}`;
  const owns = (hook) => {
    if (!isRecord(hook) || typeof hook.command !== "string" || !hook.command.endsWith(suffix))
      return false;
    const executablePath = hook.command.slice(0, -suffix.length).replace(/["']$/, "");
    return [entry2, recorder].some((script) => executablePath.endsWith(`${sep3}${script}`));
  };
  let changed = false;
  for (const event of telemetryEvents) {
    const entries = hooks[event];
    if (entries !== void 0 && !Array.isArray(entries))
      throw new Error(`Invalid Cursor ${event} hooks configuration`);
    const retained = (entries ?? []).filter((hook) => !owns(hook));
    if (!enabled && retained.length === (entries?.length ?? 0))
      continue;
    changed = true;
    if (enabled && engineeringEvents.includes(event))
      retained.push({ command });
    if (enabled)
      retained.push({ command: record, timeout: 2 });
    if (retained.length)
      hooks[event] = retained;
    else
      delete hooks[event];
  }
  if (changed)
    writer.writeJson(path, { ...settings, version: settings.version ?? 1, hooks }, paths.tools.cursor);
}
function syncCursorDashboard(writer, paths, enabled) {
  const target = join10(paths.tools.cursor, "extensions", "vladbutacu.agentkit-dashboard-1.0.0");
  if (!enabled) {
    writer.removeOwned(target);
    return;
  }
  const source = join10(paths.repo, "hooks", "cursor", "extension");
  if (!present(join10(source, "package.json")))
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
  return join11(paths.tools.cursor, "plugins", "local", marketplace);
}
function cursorPluginPresent(paths) {
  return existsSync5(join11(pluginPath(paths), ".cursor-plugin", "plugin.json"));
}
function ownsCursorPlugin(paths, repository2) {
  const target = pluginPath(paths);
  return repository2 !== void 0 && (repository2 === paths.repo && readTargetSource(target) === resolved(paths.repo) || !isLink(target) && existsSync5(join11(target, ".git")) && run("git", [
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
  if (!existsSync5(target))
    return true;
  if (!ownsCursorPlugin(paths, repository2)) {
    console.log(`PENDING: ${target} is not this repository's clone; move it yourself`);
    return false;
  }
  const backup = join11(writer.backup, "cursor-plugin");
  console.log(`Move ${target} to ${backup}`);
  if (!writer.dryRun) {
    mkdirSync4(writer.backup, { mode: 448, recursive: true });
    renameSync4(target, backup);
  }
  return true;
}
function installCursor(writer, paths, options2) {
  writer.syncManagedTargets(join11(paths.tools.cursor, "skills"), {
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

// .typescript-build/src/installer/delivery.mjs
var nativeChannels = /* @__PURE__ */ new Set(["claude", "codex", "cursor"]);
var marketplace2 = "agentkit";
var corePlugin = "agentkit@agentkit";
function deliveryState(paths) {
  return join12(paths.state, "delivery.json");
}
function persisted(paths) {
  const saved = readJson(deliveryState(paths));
  const resolved2 = {};
  const preferences = {};
  const preference = saved.preference === "links" ? "links" : "native";
  if (isRecord(saved.resolved)) {
    for (const tool of Object.keys(paths.tools)) {
      const mode = saved.resolved[tool];
      if (mode !== "plugin" && mode !== "links")
        continue;
      resolved2[tool] = mode;
      const setting = isRecord(saved.preferences) ? saved.preferences[tool] : void 0;
      preferences[tool] = setting === "native" || setting === "links" ? setting : preference;
    }
  }
  return { complete: saved.complete !== false, preference, preferences, resolved: resolved2 };
}
function installedDeliveryTools(paths) {
  const saved = persisted(paths);
  return saved.complete ? Object.keys(saved.resolved) : [];
}
function hasCompletedDelivery(paths) {
  return existsSync6(deliveryState(paths)) && persisted(paths).complete;
}
function legacySharedSkills(paths) {
  return join12(paths.home, ".agents", "skills");
}
function packageSource(path) {
  const origin = lstatSync5(join12(path, ".git"), { throwIfNoEntry: false }) ? gitOrigin(path) : void 0;
  return origin ?? (existsSync6(join12(path, ".agentkit-package")) ? path : void 0);
}
function removeNative(writer, paths, tool, repository2) {
  if (tool === "cursor")
    return removeCursorPlugin(writer, paths, repository2);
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
    const config = tool === "codex" ? join12(paths.tools.codex, "config.toml") : join12(paths.tools.claude, "settings.json");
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
function reconcileTool(writer, paths, tool, wanted, savedMode, repository2, refreshNative) {
  const existingCursor = tool === "cursor" && cursorPluginPresent(paths);
  if (wanted === "links" || !nativeChannels.has(tool)) {
    const external = tool === "codex" || tool === "claude" ? enabledNativePlugins(writer, paths, tool, marketplace2)?.some((id) => savedMode !== "plugin" || id !== corePlugin || agentkitMarketplaceOwnership(writer, paths, tool) !== "owned") : existingCursor && savedMode !== "plugin";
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
    const source = existsSync6(join12(paths.repo, manifest)) ? paths.repo : repository2;
    const nativeDeliveryHandled = source && reconcileNativePlugin(writer, paths, tool, {
      name: marketplace2,
      repository: source,
      marketplace: marketplace2,
      policy: refreshNative && savedMode === "plugin" ? "managed-refresh" : "install"
    });
    if (refreshNative && savedMode === "plugin" && !nativeDeliveryHandled) {
      throw new Error(`Could not refresh the Agentkit plugin for ${tool}.`);
    }
    return nativeDeliveryHandled ? "plugin" : "links";
  }
  if (tool === "cursor") {
    return reconcileCursorPlugin(writer, paths, repository2, existingCursor, refreshNative) ? "plugin" : savedMode ?? "links";
  }
  return savedMode ?? "links";
}
function applyDeliveryPreferences(writer, paths, selected, override, refreshNative = false) {
  const saved = persisted(paths);
  const preference = override ?? saved.preference;
  const deliveryTools = new Set(selected);
  const shared = legacySharedSkills(paths);
  if (statSync6(shared, { throwIfNoEntry: false })?.isDirectory() && readdirSync5(shared).some((name) => writer.owned(join12(shared, name)))) {
    for (const tool of Object.keys(saved.resolved)) {
      if (sharedReaders.has(tool))
        deliveryTools.add(tool);
    }
  }
  const preferences = { ...saved.preferences };
  const resolved2 = { ...saved.resolved };
  const repository2 = packageSource(paths.repo);
  const desired = new Map([...deliveryTools].map((tool) => [
    tool,
    selected.has(tool) ? override ?? preferences[tool] ?? preference : preferences[tool] ?? preference
  ]));
  for (const [tool, wanted] of desired)
    preferences[tool] = wanted;
  const sorted = (entries) => Object.fromEntries(Object.entries(entries).sort());
  const state = () => ({ preference, preferences: sorted(preferences), resolved: sorted(resolved2) });
  writer.writeStateJson("delivery.json", { ...state(), complete: false });
  for (const tool of deliveryTools) {
    const wanted = desired.get(tool);
    resolved2[tool] = reconcileTool(writer, paths, tool, wanted, resolved2[tool], repository2, refreshNative);
    writer.writeStateJson("delivery.json", { ...state(), complete: false });
  }
  const completedState = state();
  return { modes: resolved2, deliveryTools, complete: () => writer.writeStateJson("delivery.json", { ...completedState, complete: true }) };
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
  if (existsSync6(state))
    writer.removeFile(state);
}

// .typescript-build/src/installer/engineering-wiring.mjs
import { existsSync as existsSync7 } from "node:fs";
import { join as join13 } from "node:path";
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
  const args = [script, host];
  return host === "claude" && process.platform !== "win32" ? { type: "command", command: executable2, args } : { type: "command", command: commandLine([executable2, ...args]) };
}
function syncHooks(settings, host, enabled, repo, legacyLauncher) {
  if (settings.hooks !== void 0 && !isRecord(settings.hooks))
    throw new Error(`Invalid ${host} hooks configuration`);
  const hooks = { ...settings.hooks };
  const script = join13(repo, "hooks", "engineering", "engineering-mode.mjs");
  const recorder = join13(repo, "hooks", "telemetry", "record.mjs");
  const policy = hookPolicy(host);
  const events2 = policy.keys();
  const node = enabled && host === "codex" ? executable("node") : void 0;
  const launcher = node && resolved(node) === resolved(process.execPath) ? node : process.execPath;
  const command = handler(host, launcher, script);
  const record = { ...handler(host, launcher, recorder), timeout: 2 };
  const legacyScript = join13(repo, "scripts", "engineering_mode.py");
  const managedArgs = [script, recorder].map((entry2) => [entry2, host]);
  const matches = (hook) => {
    if (!isRecord(hook) || hook.type !== "command" || typeof hook.command !== "string")
      return false;
    if (hook.command === legacyLauncher && Array.isArray(hook.args) && isDeepStrictEqual2(hook.args, [legacyScript, host]))
      return true;
    if (hook.command === commandLine([legacyLauncher, legacyScript, host]))
      return true;
    const line = hook.command;
    return managedArgs.some((args) => isDeepStrictEqual2(hook.args, args) || line.endsWith(` ${commandLine(args)}`));
  };
  for (const event of events2) {
    const value = hooks[event];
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
      groups.push({ hooks: [record] });
    if (groups.length)
      hooks[event] = groups;
    else
      delete hooks[event];
  }
  if (Object.keys(hooks).length)
    settings.hooks = hooks;
  else
    delete settings.hooks;
}
function syncCodexHooks(writer, paths, enabled, legacyLauncher) {
  const path = join13(paths.tools.codex, "hooks.json");
  writer.validateNativePath(path, paths.tools.codex);
  const settings = readJson(path);
  const before = settings.hooks;
  syncHooks(settings, "codex", enabled, paths.repo, legacyLauncher);
  if (!enabled && isDeepStrictEqual2(before ?? {}, settings.hooks ?? {}))
    return;
  if (Object.keys(settings).length)
    writer.writeJson(path, settings, paths.tools.codex);
  else if (existsSync7(path))
    writer.removeFile(path, paths.tools.codex);
}
function legacyLauncherReferenced(writer, paths, launcher) {
  const configs = [join13(paths.tools.claude, "settings.json"), join13(paths.tools.codex, "hooks.json")];
  const encoded = JSON.stringify(launcher).slice(1, -1);
  return configs.some((path, index) => {
    writer.validateNativePath(path, index === 0 ? paths.tools.claude : paths.tools.codex);
    return existsSync7(path) && JSON.stringify(readJson(path)).includes(encoded);
  });
}

// .typescript-build/src/installer/host-settings.mjs
import { cpSync as cpSync2, mkdirSync as mkdirSync5, renameSync as renameSync5, statSync as statSync7, unlinkSync as unlinkSync2 } from "node:fs";
import { dirname as dirname4, join as join14 } from "node:path";

// .typescript-build/hooks/runtime/prose-instruction.mjs
function proseInstruction(rules) {
  return /^## Prose\r?\n\r?\n([^\r\n]+)/m.exec(rules)?.[1]?.trim() ?? "";
}

// .typescript-build/src/installer/host-settings.mjs
var rulesPath = (paths) => join14(paths.repo, "instructions", "global.md");
var formerRules = (paths) => join14(paths.repo, "AGENTS.md");
var portable = (path) => path.replaceAll("\\", "/");
function instructionFiles(paths, selected) {
  const found = /* @__PURE__ */ new Map();
  if (selected.has("codex"))
    found.set(join14(paths.tools.codex, "AGENTS.md"), readText(rulesPath(paths)));
  if (selected.has("claude"))
    found.set(join14(paths.tools.claude, "CLAUDE.md"), "@" + portable(rulesPath(paths)).replaceAll(" ", "\\ "));
  for (const tool of ["vibe", "freehand"]) {
    if (selected.has(tool))
      found.set(join14(paths.tools[tool], "AGENTS.md"), readText(rulesPath(paths)));
  }
  return found;
}
function localNotes(writer, paths) {
  const old = join14(paths.repo, "AGENTS.local.md");
  const target = join14(paths.config, "agentkit", "AGENTS.local.md");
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
  const args = Array.isArray(hook.args) ? hook.args : [];
  if (args[0] === join14(paths.repo, "hooks", "runtime", "release.mjs"))
    return true;
  return args[0] === join14(paths.repo, "scripts", "install.py") && args[1] === "--check-update";
}
function syncUpdateHook(settings, paths, enabled) {
  if (settings.hooks === void 0 && !enabled)
    return;
  const hooks = ensureChildObject(settings, "hooks");
  const groups = filterHookGroups(childList(hooks.SessionStart, "SessionStart"), (hook) => updateCommand(hook, paths));
  if (enabled)
    groups.push({
      matcher: "startup",
      hooks: [{
        type: "command",
        command: process.execPath,
        args: [join14(paths.repo, "hooks", "runtime", "release.mjs"), paths.repo, join14(paths.state, "update-check.json")]
      }]
    });
  if (groups.length)
    hooks.SessionStart = groups;
  else
    delete hooks.SessionStart;
  if (!Object.keys(hooks).length)
    delete settings.hooks;
}
function syncProseFile(writer, paths, file, hostRoot) {
  writer.validateNativeParent(file, hostRoot);
  const source = rulesPath(paths);
  const prose = proseInstruction(readText(source));
  if (!prose)
    return false;
  if (present(file) && (isLink(file) || !statSync7(file).isFile() || foreignInstructions(file, writer, hostRoot))) {
    console.log(`PENDING: Keeping unmanaged instructions at ${file}`);
    return false;
  }
  syncInstructions(writer, file, source, prose, "keep", source, hostRoot);
  return true;
}
function removeProseFile(writer, file, source, hostRoot) {
  writer.validateNativePath(file, hostRoot);
  if (!present(file))
    return true;
  if (isLink(file) || !statSync7(file).isFile())
    return false;
  const current = readText(file);
  if (source && !current.split("\n").includes(block(source, "").split("\n", 1)[0]))
    return false;
  const remaining = stripInstructions(current);
  if (remaining === void 0)
    return false;
  if (remaining)
    writer.writeText(file, remaining, hostRoot);
  else
    writer.removeFile(file, hostRoot);
  return !remaining;
}
function legacyPythonLauncher(paths) {
  return join14(paths.data, "bin", process.platform === "win32" ? "python.cmd" : "python");
}

// .typescript-build/src/installer/hosts/opencode/settings.mjs
import { existsSync as existsSync8, readdirSync as readdirSync6, statSync as statSync8 } from "node:fs";
import { join as join15 } from "node:path";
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
  const path = join15(root, "opencode.json");
  const proseFile = join15(root, "agentkit-prose.md");
  writer.validateNativePath(path, root);
  writer.validateNativePath(proseFile, root);
  const companion = join15(root, "opencode.jsonc");
  writer.validateNativePath(companion, root);
  if (remove && !existsSync8(path)) {
    removeProseFile(writer, proseFile, void 0, root);
    return;
  }
  if (!remove && existsSync8(companion) && Object.keys(readJson(companion)).some((key2) => key2 !== "$schema")) {
    throw new Error("OpenCode JSONC needs a reviewed structural edit; refusing to guess precedence");
  }
  const settings = readJson(path);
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
      writer.writeJson(path, settings, root);
      return;
    }
  }
  const key = opencodeKey(settings);
  const core = join15(paths.repo, "hooks", "opencode");
  const pluginRoot = join15(paths.data, "plugins");
  const entries = childList(settings[key], `OpenCode ${key}`).filter((entry2) => typeof entry2 !== "string" || entry2 !== core && !within(entry2, pluginRoot));
  if (!remove) {
    for (const [name, target] of Object.entries(upstreams)) {
      let source = target;
      if (key === "plugin" && statSync8(source, { throwIfNoEntry: false })?.isDirectory()) {
        const script = readdirSync6(source).filter((file) => file.endsWith(".mjs")).sort()[0];
        if (script)
          source = join15(source, script);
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
  writer.writeJson(path, settings, root);
}

// .typescript-build/src/installer/hosts/claude/settings.mjs
import { existsSync as existsSync9 } from "node:fs";
import { join as join16 } from "node:path";
function syncClaudeSettings(files, paths, skills2, enabled, linked, refreshNative) {
  const config = join16(paths.tools.claude, "settings.json");
  files.validateNativePath(config, paths.tools.claude);
  const settings = readJson(config);
  const overrides = settings.skillOverrides;
  if (enabled && !refreshNative && isRecord(overrides)) {
    for (const skill of Object.keys(skills2))
      delete overrides[skill];
  }
  syncUpdateHook(settings, paths, enabled && existsSync9(join16(paths.repo, ".git")));
  syncHooks(settings, "claude", enabled && linked, paths.repo, legacyPythonLauncher(paths));
  files.writeJson(config, settings, paths.tools.claude);
}

// .typescript-build/src/installer/hosts/kilo/hooks.mjs
import { lstatSync as lstatSync6 } from "node:fs";
import { join as join17 } from "node:path";
import { pathToFileURL } from "node:url";
var managedEntry = /^\/\/ Generated by the Agentkit installer\.\nexport \{ default \} from "file:[^"\n]*\/hooks\/kilo\/server\.mjs";\n$/;
function syncKiloEngineeringHooks(writer, paths, enabled) {
  const entry2 = join17(paths.config, "kilo", "plugin", "agentkit-engineering-mode.ts");
  writer.validateNativePath(entry2, paths.config);
  const server = pathToFileURL(join17(paths.repo, "hooks", "kilo", "server.mjs")).href;
  const content = `// Generated by the Agentkit installer.
export { default } from ${JSON.stringify(server)};
`;
  const existing = lstatSync6(entry2, { throwIfNoEntry: false });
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

// .typescript-build/src/installer/hosts/kiro/installation.mjs
import { join as join21 } from "node:path";

// .typescript-build/src/installer/hosts/kiro/settings.mjs
import { existsSync as existsSync11 } from "node:fs";
import { join as join19 } from "node:path";

// .typescript-build/src/installer/subagents.mjs
import { existsSync as existsSync10, readdirSync as readdirSync7, statSync as statSync9 } from "node:fs";
import { basename as basename3, dirname as dirname5, join as join18 } from "node:path";
var marker3 = "agentkit: generated from agents/";
var readTools = /* @__PURE__ */ new Set(["Read", "Glob", "Grep"]);
function parseAgent(path) {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readText(path));
  if (!match?.[1] || match[2] === void 0)
    throw new Error(`Invalid agent frontmatter: ${path}`);
  const field = (name2) => match[1]?.match(new RegExp(`^${name2}: (.+)$`, "m"))?.[1]?.trim();
  const name = field("name");
  const description2 = field("description");
  if (!name || !/^[a-z][a-z0-9-]*$/.test(name) || !description2)
    throw new Error(`Invalid agent name or description: ${path}`);
  const tools2 = (field("tools") ?? "").split(",").map((tool) => tool.trim()).filter(Boolean);
  return { name, description: description2, tools: tools2, readonly: field("readonly") === "true", body: `${match[2].trim()}
` };
}
function renderAgent(tool, agent, codexPreferences = {}) {
  const { name, description: description2, tools: tools2, body } = agent;
  const readOnly = agent.readonly || tools2.length > 0 && tools2.every((name2) => readTools.has(name2));
  const note = `${marker3}${name}.md; install replaces this file`;
  if (tool === "vibe") {
    return [
      `# ${note}`,
      `agent_type = "subagent"`,
      `description = ${JSON.stringify(description2)}`,
      `instructions = ${JSON.stringify(body)}`,
      ...readOnly ? [`enabled_tools = ["read_file", "grep", "skill"]`] : [],
      ""
    ].join("\n");
  }
  const described = [`name: ${name}`, `description: ${JSON.stringify(description2)}`];
  if (tool === "codex") {
    return [
      `# ${note}`,
      `name = ${JSON.stringify(name)}`,
      `description = ${JSON.stringify(description2)}`,
      ...codexPreferences.model ? [`model = ${JSON.stringify(codexPreferences.model)}`] : [],
      ...codexPreferences.reasoningEffort ? [`model_reasoning_effort = ${JSON.stringify(codexPreferences.reasoningEffort)}`] : [],
      `developer_instructions = ${JSON.stringify(body)}`,
      ...name === "web-researcher" ? ["", "[features]", "shell_tool = false", "apps = false", "plugins = false", "memories = false"] : readOnly && name !== "scout" ? ["", "[features]", "shell_tool = false"] : [],
      ""
    ].join("\n");
  }
  const head = tool === "claude" ? [...described, ...tools2.length ? [`tools: ${tools2.join(", ")}`] : []] : tool === "cursor" ? [...described, ...readOnly ? ["readonly: true"] : []] : tool === "kiro-cli" || tool === "kiro-ide" ? [...described, ...tools2.length ? [`tools: ${JSON.stringify([...new Set(tools2.map((name2) => name2 === "WebSearch" || name2 === "WebFetch" ? "web" : name2.toLowerCase()))])}`] : []] : (tool === "opencode" || tool === "kilo") && ["scout", "web-researcher"].includes(name) ? [
    `description: ${JSON.stringify(description2)}`,
    "mode: subagent",
    "permission:",
    '  "*": deny',
    ...tools2.map((name2) => `  ${name2.toLowerCase()}: allow`)
  ] : [`description: ${JSON.stringify(description2)}`, "mode: subagent", ...readOnly ? ["permission:", "  edit: deny", "  bash: deny"] : []];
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
  const folder = process.env.KIRO_AGENT_CONFIG_DIR ?? join18(paths.tools["kiro-cli"], "agents");
  return join18(folder, "agentkit.json");
}
function directories(paths) {
  const kiro = dirname5(kiroAgentFile(paths));
  const opencode = join18(paths.config, "opencode");
  const kilo = join18(paths.config, "kilo");
  return {
    claude: { path: join18(paths.tools.claude, "agents"), root: paths.tools.claude },
    codex: { path: join18(paths.tools.codex, "agents"), root: paths.tools.codex },
    cursor: { path: join18(paths.tools.cursor, "agents"), root: paths.tools.cursor },
    "kiro-cli": { path: kiro, root: kiroAgentRoot(paths) },
    "kiro-ide": { path: kiro, root: kiroAgentRoot(paths) },
    opencode: { path: join18(opencode, "agents"), root: opencode },
    kilo: { path: join18(kilo, "agents"), root: kilo },
    vibe: { path: join18(paths.tools.vibe, "agents"), root: paths.tools.vibe }
  };
}
function owned(path) {
  return !isLink(path) && (statSync9(path, { throwIfNoEntry: false })?.isFile() ?? false) && readText(path).includes(marker3);
}
function ownedVibeAgent(path) {
  if (isLink(path) || !statSync9(path, { throwIfNoEntry: false })?.isFile())
    return false;
  return readText(path).startsWith(`# ${marker3}${basename3(path, ".toml")}.md; install replaces this file
`);
}
function syncAgents(writer, paths, selected, modes, uninstall2 = false, codexPreferences = {}) {
  const places = directories(paths);
  const root = join18(paths.repo, "agents");
  const agents = uninstall2 || !existsSync10(root) ? [] : readdirSync7(root).sort().filter((name) => name.endsWith(".md")).map((name) => parseAgent(join18(root, name)));
  const wanted = /* @__PURE__ */ new Map();
  const scans = /* @__PURE__ */ new Map();
  for (const tool of uninstall2 ? Object.keys(places) : [...selected].sort()) {
    const destination = places[tool];
    if (!destination)
      continue;
    const { path: folder } = destination;
    const suffix = tool === "codex" || tool === "vibe" ? ".toml" : ".md";
    scans.set(folder, { suffix, root: destination.root });
    if ((tool === "claude" || tool === "cursor") && modes[tool] === "plugin")
      continue;
    for (const agent of agents) {
      if (tool === "vibe" && ["scout", "web-researcher"].includes(agent.name))
        continue;
      wanted.set(join18(folder, agent.name + suffix), {
        text: renderAgent(tool, agent, tool === "codex" ? codexPreferences : {}),
        root: destination.root
      });
    }
  }
  for (const [folder, { suffix, root: root2 }] of scans) {
    if (folder === root2)
      writer.validateNativeParent(join18(folder, ".agentkit-root-boundary"), root2);
    else
      writer.validateNativePath(folder, root2);
    if (!existsSync10(folder))
      continue;
    for (const file of readdirSync7(folder).filter((name) => name.endsWith(suffix)).sort()) {
      const path = join18(folder, file);
      writer.validateNativeParent(path, root2);
      const isOwned = root2 === paths.tools.vibe ? ownedVibeAgent(path) : owned(path);
      if (!wanted.has(path) && isOwned)
        writer.removeFile(path, root2);
    }
  }
  for (const [path, { text, root: root2 }] of wanted) {
    writer.validateNativeParent(path, root2);
    if ((existsSync10(path) || isLink(path)) && !owned(path)) {
      console.log(`PENDING: ${path} is an agent you wrote; agentkit leaves it alone`);
    } else {
      writer.writeText(path, text, root2);
    }
  }
}

// .typescript-build/src/installer/hosts/kiro/settings.mjs
var portable2 = (path) => path.replaceAll("\\", "/");
function managed(path, paths) {
  const full = resolved(path.replace(/^~(?=$|[/\\])/, paths.home));
  return [paths.repo, join19(paths.data, "plugins")].some((root) => within(full, resolved(root)));
}
function syncKiroAgent(writer, paths, remove = false) {
  const path = kiroAgentFile(paths);
  const hostRoot = kiroAgentRoot(paths);
  writer.validateNativePath(path, hostRoot);
  const current = "file://" + portable2(rulesPath(paths));
  const former = "file://" + portable2(formerRules(paths));
  if (remove) {
    if (existsSync11(path)) {
      const existing = readJson(path);
      if (existing.name === "agentkit" && Array.isArray(existing.resources) && existing.resources.some((resource) => resource === current || resource === former))
        writer.removeFile(path, hostRoot);
    }
    return;
  }
  if (!existsSync11(path)) {
    writer.writeJson(path, {
      name: "agentkit",
      description: "Kiro CLI agent for agentkit: shared instructions and skills",
      resources: [current, "file://.kiro/steering/**/*.md", "skill://~/.kiro/skills/*/SKILL.md"],
      tools: ["*"],
      allowedTools: [],
      includeMcpJson: true
    }, hostRoot);
    return;
  }
  const config = readJson(path);
  if (Array.isArray(config.resources) && config.resources.includes(former)) {
    writer.writeJson(path, { ...config, resources: config.resources.map((item) => item === former ? current : item) }, hostRoot);
  }
}
function syncKiroProse(writer, paths, remove = false) {
  const file = join19(paths.home, ".kiro", "steering", "agentkit-prose.md");
  if (remove)
    removeProseFile(writer, file);
  else
    syncProseFile(writer, paths, file);
}
function syncKiroCliProfileProse(writer, paths, remove = false) {
  const profile = paths.kiroCliProfile;
  if (!profile)
    return;
  const scoped = new InstallerFiles(profile, paths.repo, paths.state, paths.data, writer.dryRun);
  const rule = join19(profile, "steering", "agentkit-prose.md");
  const writing = join19(profile, "skills", "writing");
  if (remove) {
    removeProseFile(scoped, rule, rulesPath(paths));
    scoped.removeOwned(writing);
    return;
  }
  const source = join19(paths.repo, "skills", "writing");
  if (!existsSync11(join19(source, "SKILL.md")))
    return;
  if (present(writing) && !scoped.owned(writing)) {
    console.log(`PENDING: Keeping unmanaged writing skill at ${writing}`);
    return;
  }
  if (syncProseFile(scoped, paths, rule))
    scoped.syncManagedTarget(writing, source);
}
function syncCrew(writer, paths, roots, remove = false) {
  const config = join19(paths.tools.crew, "config.json");
  if (remove && !existsSync11(config))
    return;
  const settings = readJson(config);
  if (remove && !isRecord(settings.skills))
    return;
  const crew = ensureChildObject(settings, "skills");
  const current = new Set(roots.map(resolved));
  const existing = childList(crew.extra_paths, "skills.extra_paths").filter((path) => typeof path !== "string" || !managed(path, paths) || current.has(resolved(path)));
  for (const root of roots) {
    if (!existing.some((path) => typeof path === "string" && resolved(path) === resolved(root)))
      existing.push(root);
  }
  crew.extra_paths = existing;
  writer.writeJson(config, settings);
  if (!remove)
    console.log("Crew: external skill roots configured; native projections and specialist scopes preserved");
}

// .typescript-build/src/installer/hosts/kiro/hooks.mjs
import { join as join20 } from "node:path";
var events = { startup: "SessionStart", prompt: "UserPromptSubmit", compact: "PostCompact" };
var description = "Agentkit engineering mode (managed by Agentkit)";
function syncKiroHooks(writer, paths, enabled) {
  const hostRoot = paths.tools["kiro-cli"];
  const file = join20(hostRoot, "hooks", "agentkit-engineering-mode.json");
  writer.validateNativePath(file, hostRoot);
  if (present(file)) {
    let saved;
    try {
      saved = isLink(file) ? void 0 : readJson(file);
    } catch (error) {
      if (enabled)
        throw error;
      return;
    }
    const owned2 = saved?.version === "v1" && Array.isArray(saved.hooks) && saved.hooks.length > 0 && saved.hooks.every((hook) => isRecord(hook) && hook.description === description);
    if (!owned2) {
      if (enabled)
        throw new Error(`Refusing to replace an unmanaged Kiro hook file: ${file}`);
      return;
    }
    if (!enabled)
      writer.removeFile(file, hostRoot);
  }
  if (!enabled)
    return;
  const command = commandLine([process.execPath, join20(paths.repo, "hooks", "engineering", "kiro-mode.mjs")]);
  writer.writeJson(file, {
    version: "v1",
    hooks: Object.entries(events).map(([name, trigger]) => ({
      name: `agentkit-engineering-mode-${name}`,
      description,
      trigger,
      action: { type: "command", command },
      timeout: 5
    }))
  }, hostRoot);
}

// .typescript-build/src/installer/hosts/kiro/installation.mjs
function installKiro(writer, paths, selected, own, allPluginSkills, crewRoots) {
  if (selected.has("kiro-ide") || selected.has("kiro-cli")) {
    writer.syncManagedTargets(join21(paths.tools["kiro-cli"], "skills"), { ...own, ...allPluginSkills });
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
    syncCrew(writer, paths, [...crewRoots]);
  }
}
function uninstallKiro(writer, paths) {
  syncKiroProse(writer, paths, true);
  syncKiroCliProfileProse(writer, paths, true);
  syncKiroHooks(writer, paths, false);
  syncCrew(writer, paths, [], true);
  syncKiroAgent(writer, paths, true);
}

// .typescript-build/src/installer/updates/notice.mjs
import { join as join22 } from "node:path";
var checkPeriod = 24 * 3600;
function checkForUpdate(repo) {
  const checkout2 = verifiedGitDirectoryArgs(repo);
  run("git", [...checkout2, "fetch", "-q", "--tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
  const current = exactCheckoutTag(checkout2);
  const latest = latestPublishedRelease(checkout2)?.tag;
  return latest && current !== latest && !isGitAncestor(checkout2, latest, "HEAD", "Git ancestry check failed") ? `agentkit ${latest} available (running ${current ?? "an unreleased tree"}). Run: node ${shellQuote2(join22(repo, "hooks", "runtime", "install.mjs"))} --update` : "";
}

// .typescript-build/src/installer/schedule.mjs
import { existsSync as existsSync12 } from "node:fs";
import { delimiter as delimiter2, dirname as dirname6, join as join23, resolve as resolve6 } from "node:path";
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
var featureScripts = (paths) => join23(paths.repo, "features", "obsidian", "scripts");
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
  const binaries = readJson(join23(featureScripts(paths), "runner-binaries.json"));
  return Object.fromEntries(Object.entries(binaries).flatMap(([name, binary]) => {
    const path = typeof binary === "string" ? executable(binary) : void 0;
    return path ? [[name, path]] : [];
  }));
}
function assertVaultScheduleOwnership(paths) {
  const previous = readJson(join23(paths.state, "dream-schedule.json"));
  const owner = typeof previous.repo === "string" ? previous.repo : Array.isArray(previous.program) && typeof previous.program[1] === "string" ? resolve6(dirname6(previous.program[1]), "../../..") : void 0;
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
  const first = typeof config.executable === "string" ? [dirname6(config.executable)] : [];
  return [.../* @__PURE__ */ new Set([...first, ...(process.env.PATH ?? "").split(delimiter2)])].join(delimiter2);
}
function labelPath(paths, job) {
  return join23(paths.home, "Library", "LaunchAgents", `${job.label}.plist`);
}
function guiSession() {
  return `gui/${process.getuid?.() ?? 0}`;
}
function scheduleFiles(paths, platform, job) {
  if (platform === "darwin")
    return [labelPath(paths, job)];
  if (platform === "win32")
    return [];
  const units = join23(paths.config, "systemd", "user");
  return ["service", "timer"].map((suffix) => join23(units, `${job.unit}.${suffix}`));
}
function register(files, paths, platform, time, program, environment, command, job) {
  if (platform === "darwin") {
    const [hour, minute] = time.split(":").map(Number);
    const path = labelPath(paths, job);
    const logs = join23(paths.state, job.log);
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
    const units = join23(paths.config, "systemd", "user");
    const quote = (value) => JSON.stringify(value.replaceAll("%", "%%"));
    const launch = program.map((part) => quote(part.replaceAll("$", () => "$$"))).join(" ");
    const variables = Object.entries(environment).map(([name, value]) => `Environment=${quote(`${name}=${value}`)}
`).join("");
    files.writeText(join23(units, `${job.unit}.service`), `[Unit]
Description=${job.description}

[Service]
Type=oneshot
` + variables + `ExecStart=${launch}
`);
    files.writeText(join23(units, `${job.unit}.timer`), `[Unit]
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
function syncVaultSchedule(files, paths, dream, platform = process.platform, command = run) {
  const recordPath = join23(paths.state, "dream-schedule.json");
  const previous = readJson(recordPath);
  assertVaultScheduleOwnership(paths);
  const runner = join23(paths.state, "dream-runner.json");
  let wanted;
  if (dream.runner !== "none") {
    const time = dream.time;
    if (!time || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))
      throw new Error("Dream time must be HH:MM.");
    wanted = {
      repo: resolved(paths.repo),
      platform,
      time,
      config: runnerConfig(dream, paths, platform),
      program: [process.execPath, join23(featureScripts(paths), "vault-dream.mjs"), "run", "--config", runner]
    };
  }
  const previousPlatform = previous.platform;
  if (isDeepStrictEqual3(previous, wanted ?? {}) && (wanted || !existsSync12(runner)))
    return;
  if (files.dryRun) {
    console.log(`Schedule the vault dream: ${wanted ? JSON.stringify(wanted) : "none"}`);
    return;
  }
  if (typeof previousPlatform === "string")
    unregister(files, paths, previousPlatform, command, vaultJob);
  if (existsSync12(recordPath))
    files.removeFile(recordPath);
  if (!wanted) {
    if (existsSync12(runner))
      files.removeFile(runner);
    return;
  }
  files.writeStateJson("dream-runner.json", wanted.config);
  try {
    register(files, paths, wanted.platform, wanted.time, wanted.program, { PATH: searchPath(wanted.config) }, command, vaultJob);
    files.writeStateJson("dream-schedule.json", wanted);
  } catch (error) {
    throwRegistrationFailure(error, "Vault dream schedule", [
      () => unregister(files, paths, wanted.platform, command, vaultJob),
      () => {
        if (existsSync12(recordPath))
          files.removeFile(recordPath);
      },
      () => files.removeFile(runner)
    ]);
  }
  console.log(`Scheduled the vault dream daily at ${wanted.time} with ${dream.runner}`);
}

// .typescript-build/src/installer/updates/schedule.mjs
import { createHash as createHash4 } from "node:crypto";
import { dirname as dirname7, join as join24, resolve as resolve7 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual4 } from "node:util";
var updateRecord = "update-schedule.json";
function updateScheduleChoice(paths) {
  const current = readJson(join24(paths.state, updateRecord));
  if (current.repo !== resolved(paths.repo) || typeof current.enabled !== "boolean")
    return void 0;
  return current.enabled;
}
function updateScheduleEnabled(paths) {
  return updateScheduleChoice(paths) === true;
}
function updateJob(paths) {
  const id = createHash4("sha256").update(paths.state).digest("hex").slice(0, 16);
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
  const entry2 = (root) => join24(root, "hooks", "runtime", "install.mjs");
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
    `const result = spawnSync(process.execPath, args, { cwd: ${JSON.stringify(dirname7(repo))}, stdio: "inherit", windowsHide: true });`,
    "if (result.error) throw result.error;",
    "process.exitCode = result.status ?? 1;",
    ""
  ].join("\n");
}
function syncUpdateSchedule(files, paths, enabled, platform = process.platform, command = run) {
  const recordPath = join24(paths.state, updateRecord);
  const previous = readJson(recordPath);
  const repo = resolved(paths.repo);
  if (!enabled && previous.repo !== repo)
    return;
  if (present(recordPath) && previous.repo !== repo) {
    throw new Error("Automatic updates are already configured for another Agentkit installation.");
  }
  const job = updateJob(paths);
  const preload = join24(paths.state, "update-environment.cjs");
  const launcher = join24(paths.state, "update-launcher.cjs");
  const entry2 = join24(repo, "hooks", "runtime", "install.mjs");
  const archive2 = enabled && isArchiveInstall(repo);
  if (archive2 && (within(resolved(paths.state), repo) || within(resolved(paths.state), archiveBackup(repo)))) {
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
    XDG_STATE_HOME: dirname7(paths.state),
    XDG_DATA_HOME: dirname7(paths.data),
    ...paths.kiroCliProfile ? { KIRO_HOME: paths.kiroCliProfile } : {},
    ...kiroAgents !== void 0 ? { KIRO_AGENT_CONFIG_DIR: resolve7(kiroAgents) } : {}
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
  const pendingFiles = [...platform === "win32" ? [preload] : scheduleFiles(paths, platform, job), ...archive2 ? [launcher] : []];
  const occupied = pendingFiles.find(present);
  if (occupied)
    throw new Error(`Refusing to replace an existing scheduler file: ${occupied}`);
  if (platform === "win32")
    files.writeText(preload, `Object.assign(process.env, ${JSON.stringify(environment)});
`);
  if (archive2)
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
    if (archive2)
      cleanup.push(() => files.removeFile(launcher));
    throwRegistrationFailure(error, "Update schedule", cleanup);
  }
  console.log("Scheduled daily Agentkit updates at 04:00.");
}

// .typescript-build/src/installer/updates/update.mjs
import { spawnSync as spawnSync2 } from "node:child_process";
import { createHash as createHash5 } from "node:crypto";
import { lstatSync as lstatSync7, mkdirSync as mkdirSync6, mkdtempSync as mkdtempSync5, readdirSync as readdirSync8, readFileSync as readFileSync5, realpathSync as realpathSync4, renameSync as renameSync6, rmdirSync, rmSync as rmSync6, unlinkSync as unlinkSync3, writeFileSync as writeFileSync4 } from "node:fs";
import { tmpdir as tmpdir3 } from "node:os";
import { basename as basename4, dirname as dirname8, join as join25 } from "node:path";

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
  if (!Array.isArray(value) || !value.every((file) => typeof file === "string" && packageModule.test(file) && !file.split("/").some((part) => part === "." || part === ".."))) {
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
function tagFile(checkout2, tag, file) {
  const paths = run("git", [...checkout2, "--literal-pathspecs", "ls-tree", "-r", "--name-only", tag, "--", file]);
  if (!paths.split(/\r?\n/).includes(file))
    return void 0;
  return run("git", [...checkout2, "show", `${tag}:${file}`]);
}
function checkAutomaticInstaller(tag, installer, required, dependencies) {
  const stage = mkdtempSync5(join25(realpathSync4(tmpdir3()), "agentkit-upgrade-check-"));
  withCleanup(`automatic installer check at ${stage}`, () => {
    const stagedEntry = join25(stage, entry);
    mkdirSync6(dirname8(stagedEntry), { recursive: true });
    writeFileSync4(stagedEntry, installer);
    for (const { file, contents } of dependencies) {
      const target = join25(stage, file);
      mkdirSync6(dirname8(target), { recursive: true });
      writeFileSync4(target, contents);
    }
    writeFileSync4(join25(stage, ".node-version"), required + "\n");
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    const check = spawnSync2(process.execPath, [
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
  }, () => rmSync6(stage, { recursive: true, force: true }));
}
function releaseInstallerDependencies(git, commit) {
  const manifest = tagFile(git, commit, installerDependencyManifest);
  if (!manifest)
    throw new Error(`Missing installer runtime dependency manifest for ${commit}`);
  return parseInstallerDependencies(manifest).map((file) => {
    const contents = tagFile(git, commit, file);
    if (contents === void 0)
      throw new Error(`Missing installer runtime dependency ${file} for ${commit}`);
    return { file, contents };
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
  const args = native && lock ? ["--import", lock.preload] : [];
  args.push(join25(repo, native ? entry : "install.sh"));
  if (native && options2.tools?.length)
    args.push("--tools", options2.tools.join(","));
  if (options2.automatic || canRefresh)
    args.push("--refresh-native");
  const result = spawnSync2(native ? process.execPath : "sh", args, {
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
function readPending(path, repo) {
  const info = lstatSync7(path, { throwIfNoEntry: false });
  if (!info)
    return void 0;
  if (!info.isFile() || info.isSymbolicLink())
    throw new Error(`Invalid pending Agentkit update record: ${path}`);
  const text = readFileSync5(path, "utf8");
  let value;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    const commit = text.trim();
    if (/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(commit))
      return { version: 0, repo, commit };
    throw new Error(`Invalid pending Agentkit update record: ${path}`, { cause });
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`Invalid pending Agentkit update record: ${path}`);
  const record = value;
  if (record.version !== 1 || record.repo !== repo || typeof record.commit !== "string" || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(record.commit) || !validToolSelection(record.tools)) {
    throw new Error(`Pending Agentkit update record does not match this installation: ${path}`);
  }
  return { version: 1, repo, commit: record.commit, tools: record.tools };
}
function writePending(path, record) {
  const folder = mkdtempSync5(join25(dirname8(path), ".pending-update-"));
  withCleanup(`pending update publication at ${path}`, () => {
    const pending = join25(folder, "record.json");
    writeFileSync4(pending, JSON.stringify(record) + "\n", { flag: "wx", mode: 384 });
    renameSync6(pending, path);
  }, () => rmSync6(folder, { recursive: true, force: true }));
}
function installWithPendingUpdate(path, record, install2) {
  if (path && record)
    writePending(path, record);
  const status = install2();
  if (path && record && status === 0)
    rmSync6(path, { force: true });
  return status;
}
function pendingPath(state, gitDirectory) {
  return join25(state, `pending-update-${createHash5("sha256").update(gitDirectory).digest("hex")}`);
}
function automaticUpdate(repo, git, state, environment, lock, tools2) {
  const head = run("git", [...git, "rev-parse", "HEAD"]);
  const releases2 = publishedReleases(git);
  const current = releases2.find(({ commit }) => commit === head);
  if (!current)
    throw new Error("Automatic updates require a checkout pinned to a published Agentkit release");
  const latest = latestPublishedRelease(git, releases2);
  if (!latest)
    throw new Error("No published Agentkit release found on origin/main");
  const pending = pendingPath(state, git[1]);
  const existing = readPending(pending, realpathSync4(repo));
  const legacyRetry = existing?.version === 0 && existing.commit === head;
  const pendingRelease = existing?.version === 1 ? releases2.find(({ commit }) => commit === existing.commit) : void 0;
  if (existing?.version === 1 && !pendingRelease)
    throw new Error("Pending Agentkit update release is no longer published");
  const newer2 = compareVersions(latest.version, current.version) > 0;
  if (!newer2 && existing?.version !== 1 && !legacyRetry)
    return 0;
  const target = pendingRelease ?? (legacyRetry ? current : latest);
  const selectedTools = existing?.version === 1 ? existing.tools : [...tools2];
  if (!validToolSelection(selectedTools)) {
    throw new Error("Automatic update requires valid saved Agentkit host selections");
  }
  const releaseOptions = { automatic: true, tools: selectedTools, environment };
  const plan = prepareRelease(git, target.tag, target.commit, releaseOptions.automatic);
  return installWithPendingUpdate(pending, { version: 1, repo: realpathSync4(repo), commit: target.commit, tools: [...selectedTools] }, () => installRelease(repo, git, target.tag, target.commit, releaseOptions, lock, plan));
}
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
function removeEmptyLock(lock) {
  try {
    rmdirSync(lock);
  } catch (error) {
    const code = error.code;
    if (code !== "ENOENT" && code !== "ENOTEMPTY" && code !== "EEXIST")
      throw error;
  }
}
function installerLease(lock, nonce, owner) {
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
function tryAcquireUpdateLock(state) {
  mkdirSync6(state, { recursive: true });
  const lock = join25(state, "update.lock");
  const candidate = mkdtempSync5(join25(state, ".update-lock-"));
  const nonce = basename4(candidate);
  const owner = `${process.pid}-${nonce}`;
  return withCleanup(`update lock candidate at ${candidate}`, () => {
    writeFileSync4(join25(candidate, owner), "");
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        renameSync6(candidate, lock);
        return {
          path: lock,
          release: () => {
            unlinkSync3(join25(lock, owner));
            removeEmptyLock(lock);
          },
          preload: installerLease(lock, nonce, owner)
        };
      } catch (error) {
        const code = error.code;
        if (code !== "EEXIST" && code !== "ENOTEMPTY" && !(process.platform === "win32" && code === "EPERM"))
          throw error;
      }
      let previous;
      try {
        previous = readdirSync8(lock);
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
        rmSync6(join25(lock, marker4), { force: true });
      removeEmptyLock(lock);
    }
    return void 0;
  }, () => rmSync6(candidate, { recursive: true, force: true }));
}
async function update(repo, options2 = {}) {
  const { automatic, state, tools: tools2 } = options2;
  const environment = options2.profiles ? { ...process.env, ...options2.profiles } : void 0;
  if (automatic && !state)
    throw new Error("Automatic updates require installer state");
  const lock = state ? tryAcquireUpdateLock(state) : void 0;
  if (state && !lock) {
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
        ...automaticContext ? { requireTools: true } : {},
        validate(folder, tag) {
          const required = readFileSync5(join25(folder, ".node-version"), "utf8").trim();
          if (!supportsNode(required))
            throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
          const manifest = readFileSync5(join25(folder, installerDependencyManifest), "utf8");
          const dependencies = parseInstallerDependencies(manifest).map((file) => ({
            file,
            contents: readFileSync5(join25(folder, file), "utf8")
          }));
          checkAutomaticInstaller(tag, readFileSync5(join25(folder, entry), "utf8"), required, dependencies);
        },
        refresh(savedTools) {
          const refreshTools2 = savedTools ?? selectedTools;
          if (automaticContext && !validToolSelection(refreshTools2)) {
            throw new Error("Automatic updates require valid saved Agentkit host selections");
          }
          const args = ["--import", lock.preload, join25(repo, entry), "--refresh-native"];
          if (refreshTools2.length)
            args.push("--tools", refreshTools2.join(","));
          const result = spawnSync2(process.execPath, args, {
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
      return rememberStatus(automaticUpdate(repo, git, automaticContext.state, environment, automaticContext.lock, selectedTools));
    const published = publishedReleases(git);
    const latest = latestPublishedRelease(git, published);
    const pending = state ? pendingPath(state, realpathSync4(repo)) : void 0;
    const existing = pending ? readPending(pending, realpathSync4(repo)) : void 0;
    const target = existing?.version === 1 ? published.find(({ commit }) => commit === existing.commit) : latest;
    if (!target && !existing)
      throw new Error("No published stable Agentkit release found on origin/main");
    if (!target)
      throw new Error("Pending Agentkit update release is no longer published");
    const refreshTools = existing?.version === 1 ? existing.tools : tools2 ?? [];
    const plan = prepareRelease(git, target.tag, target.commit, false);
    const shouldJournal = Boolean(pending && (existing?.version === 1 || plan.canRefresh && validToolSelection(refreshTools)));
    const status = installWithPendingUpdate(shouldJournal ? pending : void 0, shouldJournal ? { version: 1, repo: realpathSync4(repo), commit: target.commit, tools: [...refreshTools] } : void 0, () => installRelease(repo, git, target.tag, target.commit, { automatic: false, tools: refreshTools, environment }, lock, plan));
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
import { existsSync as existsSync13, lstatSync as lstatSync8 } from "node:fs";
import { basename as basename5, isAbsolute as isAbsolute4, join as join26, relative as relative2, resolve as resolve8, sep as sep4 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual5 } from "node:util";
function removeVaultHooks(files, paths) {
  const legacy = join26(paths.data, "hooks");
  const scripts = ["features", "plugins"].map((root) => join26(paths.repo, root, "obsidian", "scripts", "vault_hook.py"));
  const markers = [legacy, ...scripts].map((path) => JSON.stringify(path).slice(1, -1));
  const isOurs = (entry2) => {
    const value = JSON.stringify(entry2);
    return markers.some((marker4) => value.includes(marker4));
  };
  const legacyFiles = /* @__PURE__ */ new Set();
  const retainedFiles = /* @__PURE__ */ new Set();
  const collectLegacyFiles = (value, destination) => {
    if (typeof value === "string") {
      const quoted = [...value.matchAll(/["']([^"']+)["']/g)].map((match) => match[1]);
      const candidates = quoted.length ? quoted : [value, ...value.split(/\s+/)];
      for (const candidate of candidates) {
        const path = resolve8(candidate);
        const offset = relative2(legacy, path);
        if (isAbsolute4(candidate) && offset && offset !== ".." && !offset.startsWith(`..${sep4}`) && basename5(path).startsWith("vault-")) {
          files.validateNativePath(path, legacy);
          destination.add(path);
        }
      }
    } else if (Array.isArray(value)) {
      value.forEach((child) => collectLegacyFiles(child, destination));
    } else if (isRecord(value)) {
      Object.values(value).forEach((child) => collectLegacyFiles(child, destination));
    }
  };
  const withoutOurs = (hooks) => {
    if (hooks === void 0)
      return {};
    if (!isRecord(hooks))
      throw new Error("Expected a hook event map.");
    const filtered = Object.fromEntries(Object.entries(hooks).flatMap(([event, entries]) => {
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
  const claude = join26(paths.tools.claude, "settings.json");
  files.validateNativePath(claude, paths.tools.claude);
  if (existsSync13(claude)) {
    const settings = readJson(claude);
    const hooks = withoutOurs(settings.hooks);
    delete settings.hooks;
    if (Object.keys(hooks).length)
      settings.hooks = hooks;
    files.writeJson(claude, settings, paths.tools.claude);
  }
  for (const [file, base, hostRoot] of [[join26(paths.tools.codex, "hooks.json"), [], paths.tools.codex], [join26(paths.tools.cursor, "hooks.json"), ["version"], paths.tools.cursor]]) {
    files.validateNativePath(file, hostRoot);
    if (!existsSync13(file))
      continue;
    const data = readJson(file);
    const hooks = withoutOurs(data.hooks);
    if (isDeepStrictEqual5(data.hooks ?? {}, hooks))
      continue;
    data.hooks = hooks;
    if (!Object.keys(hooks).length && Object.keys(data).every((key) => key === "hooks" || base.some((allowed) => allowed === key))) {
      files.removeFile(file, hostRoot);
    } else
      files.writeJson(file, data, hostRoot);
  }
  const crew = join26(paths.tools.crew, "config.json");
  if (existsSync13(crew)) {
    const settings = readJson(crew);
    if (settings.agent !== void 0 && !isRecord(settings.agent))
      throw new Error(`Expected an agent object: ${crew}`);
    const agent = settings.agent ?? {};
    const hooks = withoutOurs(agent.kiro_hooks);
    delete agent.kiro_hooks;
    if (Object.keys(hooks).length)
      agent.kiro_hooks = hooks;
    if (Object.keys(agent).length || "agent" in settings)
      settings.agent = agent;
    files.writeJson(crew, settings);
  }
  const spec = kiroAgentFile(paths);
  const kiroRoot = kiroAgentRoot(paths);
  files.validateNativePath(spec, kiroRoot);
  if (existsSync13(spec)) {
    const agent = readJson(spec);
    if (agent.name === "agentkit" && isRecord(agent.hooks)) {
      const hooks = withoutOurs(agent.hooks);
      if (!isDeepStrictEqual5(agent.hooks, hooks)) {
        if (Object.keys(hooks).length)
          agent.hooks = hooks;
        else
          delete agent.hooks;
        files.writeJson(spec, agent, kiroRoot);
      }
    }
  }
  for (const file of legacyFiles) {
    if (!retainedFiles.has(file) && lstatSync8(file, { throwIfNoEntry: false })?.isFile()) {
      files.validateNativePath(file, legacy);
      files.removeFile(file, legacy);
    }
  }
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
  const names = Object.keys(manifest);
  const flags = [];
  let selected;
  if (answers.plugins) {
    selected = requestedPlugins(manifest, answers.plugins);
    flags.push("--plugins", answers.plugins);
  } else {
    const saved = storedSelection(paths.state);
    selected = new Set(names.filter((name) => saved?.selected.has(name)));
    const unasked = names.filter((name) => !saved?.offered.has(name)).sort();
    if (unasked.length && (!answers.refreshNative || !saved)) {
      return ask("plugins", "Which optional plugins and features should agentkit install?", unasked.map((name) => option(name, manifest[name]?.description ?? "")), "--plugins", false, true);
    }
  }
  flags.push("--tools", answers.tools, "--delivery", answers.delivery);
  if (answers.refreshNative)
    flags.push("--refresh-native");
  if (answers.dream && answers.dream.runner !== "none" && !selected.has("obsidian")) {
    throw new Error("Dream options require the Obsidian plugin. Include obsidian in --plugins or remove dream options.");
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
  if (selected.has("obsidian")) {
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
    if (foreign.some((path) => !kept.has(path))) {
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

// .typescript-build/src/installer/install.mjs
var defaultRepo = fileURLToPath(new URL("../../", import.meta.url));
var options = {
  help: { type: "boolean", short: "h" },
  status: { type: "boolean" },
  "dry-run": { type: "boolean" },
  uninstall: { type: "boolean" },
  update: { type: "boolean" },
  "check-update": { type: "boolean" },
  tools: { type: "string" },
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
async function install(paths, writer, selected, answers) {
  if (!selected.size) {
    console.log("No supported tool found, so there is nothing to install. Choose tools with --tools.");
    return;
  }
  console.log(`Installing for: ${[...selected].sort().join(", ")}`);
  const skipped = Object.keys(paths.tools).filter((tool) => !selected.has(tool)).sort();
  if (skipped.length)
    console.log(`Skipping, not installed or not chosen: ${skipped.join(", ")}`);
  if (existsSync14(join27(paths.repo, ".git")) && !exactTag(paths.repo)) {
    console.log("WARNING: this tree is not at a release tag; run 'make update' to pin one before wiring skills into your tools");
  }
  const manifest = loadManifest(paths);
  const instructions = instructionFiles(paths, selected);
  const tty = process.stdin.isTTY && !writer.dryRun ? createInterface({ input: process.stdin, output: process.stdout }) : void 0;
  const prompt = tty ? (question) => tty.question(question) : void 0;
  const choices = await (async () => {
    try {
      const plugins = await selectPlugins(manifest, answers.plugins, writer, prompt, answers.refreshNative && !prompt, (selected2) => {
        if (answers.dream && answers.dream.runner !== "none" && !selected2.has("obsidian")) {
          throw new Error("Dream options require the Obsidian plugin. Include obsidian in --plugins or remove dream options.");
        }
      });
      const modes2 = await chooseInstructionModes([...instructions.keys()], answers.mode, writer, prompt, dirname9);
      const dream = plugins.selected.has("obsidian") ? await chooseDream(answers.dream, availableRunners(paths), writer, prompt) : { runner: "none" };
      return { plugins, modes: modes2, dream };
    } finally {
      tty?.close();
    }
  })();
  if (answers.autoUpdate === false)
    syncUpdateSchedule(writer, paths, false);
  const active = Object.entries(manifest).filter(([name]) => choices.plugins.selected.has(name));
  localNotes(writer, paths);
  const sources = {};
  const features = {};
  const allPluginSkills = {};
  const pluginSkillsByName = {};
  const upstreams = {};
  const crewRoots = [join27(paths.repo, "skills")];
  for (const [name, item] of active) {
    if (item.feature) {
      Object.assign(features, skills(join27(paths.repo, item.feature)));
      crewRoots.push(join27(paths.repo, item.feature));
    }
    if (item.skills || item.opencode || item.cli) {
      const source = checkout(writer, {
        name,
        repository: item.repository ?? "",
        ref: item.ref ?? "HEAD",
        target: join27(paths.data, "plugins", name),
        replaceStaleCache: true,
        receiptKey: name
      });
      sources[name] = source;
      if (item.skills) {
        const pluginSkills = skills(join27(source, item.skills));
        pluginSkillsByName[name] = pluginSkills;
        Object.assign(allPluginSkills, pluginSkills);
        crewRoots.push(join27(source, item.skills));
      }
      if (item.opencode)
        upstreams[name] = join27(source, item.opencode);
    }
  }
  const own = { ...skills(join27(paths.repo, "skills")), ...features };
  const { modes, deliveryTools, complete: completeDelivery } = applyDeliveryPreferences(writer, paths, selected, answers.delivery, answers.refreshNative);
  const legacy = legacyPythonLauncher(paths);
  if (selected.has("claude"))
    syncClaudeSettings(writer, paths, own, true, modes.claude === "links", Boolean(answers.refreshNative));
  if (deliveryTools.has("codex"))
    syncCodexHooks(writer, paths, modes.codex === "links", legacy);
  for (const [path, body] of instructions) {
    const hostRoot = dirname9(path);
    syncInstructions(writer, path, rulesPath(paths), body, choices.modes.get(path) ?? "keep", formerRules(paths), hostRoot);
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
    const base = modes[tool] === "plugin" ? features : own;
    writer.syncManagedTargets(join27(paths.tools[tool], "skills"), { ...base, ...fallback });
  }
  if (deliveryTools.has("cursor")) {
    installCursor(writer, paths, { delivery: modes.cursor, ownSkills: own, featureSkills: features, pluginSkills: allPluginSkills });
  }
  if (deliveryTools.has("kilo")) {
    writer.syncManagedTargets(join27(paths.tools.kilo, "skills"), { ...own, ...allPluginSkills });
    syncKiloEngineeringHooks(writer, paths, true);
  }
  installKiro(writer, paths, selected, own, allPluginSkills, crewRoots);
  if (deliveryTools.has("opencode")) {
    writer.syncManagedTargets(join27(paths.tools.opencode, "skills"), { ...own, ...allPluginSkills });
    syncOpenCode(writer, paths, upstreams);
  }
  for (const tool of ["vibe", "freehand"]) {
    if (deliveryTools.has(tool))
      writer.syncManagedTargets(join27(paths.tools[tool], "skills"), { ...own, ...allPluginSkills });
  }
  writer.syncManagedTargets(legacySharedSkills(paths), {});
  for (const [name, item] of active) {
    const source = sources[name];
    if (item.cli && source)
      installDesloppify(writer, source, item.ref);
  }
  const codexPreferences = answers.codexSubagents ?? (deliveryTools.has("codex") ? selectedCodexSubagentPreferences(writer, void 0) : {});
  if (choices.plugins.preference || answers.plugins || !answers.refreshNative) {
    persistPluginSelection(writer, manifest, choices.plugins.selected);
  }
  persistInstructionModes(writer, choices.modes);
  if (choices.plugins.selected.has("obsidian"))
    persistDream(writer, choices.dream);
  syncAgents(writer, paths, deliveryTools, modes, false, codexPreferences);
  if (answers.codexSubagents)
    saveCodexSubagentPreferences(writer, answers.codexSubagents);
  removeVaultHooks(writer, paths);
  syncVaultSchedule(writer, paths, choices.dream);
  if (answers.autoUpdate)
    syncUpdateSchedule(writer, paths, true);
  completeDelivery();
  if (present(legacy) && !legacyLauncherReferenced(writer, paths, legacy))
    writer.removeFile(legacy);
}
function uninstall(paths, writer) {
  syncUpdateSchedule(writer, paths, false);
  cleanDelivery(writer, paths);
  const roots = [legacySharedSkills(paths), ...["claude", "kiro-cli", "cursor", "kilo", "codex", "opencode", "vibe", "freehand"].map((tool) => join27(paths.tools[tool], "skills"))];
  for (const root of roots) {
    if (!statSync10(root, { throwIfNoEntry: false })?.isDirectory())
      continue;
    for (const name of readdirSync9(root).sort())
      writer.removeOwned(join27(root, name));
  }
  removeInstructions(writer, join27(paths.tools.codex, "AGENTS.md"), formerRules(paths), paths.tools.codex);
  removeInstructions(writer, join27(paths.tools.claude, "CLAUDE.md"), formerRules(paths), paths.tools.claude);
  for (const tool of ["vibe", "freehand"]) {
    removeInstructions(writer, join27(paths.tools[tool], "AGENTS.md"), formerRules(paths), paths.tools[tool]);
  }
  uninstallKiro(writer, paths);
  const legacy = legacyPythonLauncher(paths);
  syncCodexHooks(writer, paths, false, legacy);
  uninstallCursor(writer, paths);
  syncKiloEngineeringHooks(writer, paths, false);
  if (existsSync14(join27(paths.tools.claude, "settings.json"))) {
    syncClaudeSettings(writer, paths, {}, false, false, true);
  }
  syncOpenCode(writer, paths, {}, true);
  syncAgents(writer, paths, /* @__PURE__ */ new Set(), {}, true);
  removeVaultHooks(writer, paths);
  syncVaultSchedule(writer, paths, { runner: "none" });
  if (present(legacy) && !legacyLauncherReferenced(writer, paths, legacy))
    writer.removeFile(legacy);
  console.log("Left in place for you: user content, Agentkit activity history, caches, backups, machine notes, and the clone itself.");
}
async function main(args, repo = defaultRepo) {
  try {
    const { values } = parseArgs({ args, options: { ...options, "recover-archive": { type: "string" } } });
    if (values.help) {
      console.log("Install shared skills and upstream plugin dependencies without replacing native state.");
      console.log("Options: " + Object.keys(options).map((name) => `--${name}`).join(" "));
      console.log("--check-update refreshes Git tags and origin/main in a checkout; archive installs check published release metadata.");
      return 0;
    }
    const actions = [
      ["--status", values.status],
      ["--uninstall", values.uninstall],
      ["--update", values.update],
      ["--run-auto-update", values["run-auto-update"]],
      ["--check-update", values["check-update"]]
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
    if (values["auto-update"] && values["no-auto-update"])
      throw new Error("Choose either --auto-update or --no-auto-update");
    if (values["update-mode"] !== void 0 && values["update-mode"] !== "automatic" && values["update-mode"] !== "manual") {
      throw new Error("--update-mode requires automatic or manual");
    }
    const autoUpdate = values["update-mode"] === void 0 ? values["auto-update"] ? true : values["no-auto-update"] ? false : void 0 : values["update-mode"] === "automatic";
    if (values["auto-update"] && autoUpdate === false || values["no-auto-update"] && autoUpdate === true) {
      throw new Error(`--update-mode ${values["update-mode"]} conflicts with ${values["auto-update"] ? "--auto-update" : "--no-auto-update"}`);
    }
    const required = readText(join27(repo, ".node-version")).trim();
    if (!supportsNode(required))
      throw new Error(`Agentkit requires Node.js ${required} or a newer release in the same major version`);
    if (values["run-auto-update"]) {
      if (!updateScheduleEnabled(paths))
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
    const writer = new InstallerFiles(paths.home, repo, paths.state, paths.data, values["dry-run"]);
    if (values.uninstall) {
      assertVaultScheduleOwnership(paths);
      uninstall(paths, writer);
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
      const foreign = [...instructionFiles(paths, selected).keys()].filter((path) => {
        const hostRoot = dirname9(path);
        return foreignInstructions(path, writer, hostRoot);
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
    await install(paths, writer, selected, {
      plugins: values.plugins,
      mode,
      delivery,
      dream,
      refreshNative: values["refresh-native"],
      autoUpdate,
      codexSubagents
    });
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
