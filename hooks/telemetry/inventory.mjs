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
    function checkStat(stat, path, options) {
      if (!stat.isSymbolicLink() && !stat.isFile()) {
        return false;
      }
      return checkPathExt(path, options);
    }
    function isexe(path, options, cb) {
      fs.stat(path, function(er, stat) {
        cb(er, er ? false : checkStat(stat, path, options));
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
      fs.stat(path, function(er, stat) {
        cb(er, er ? false : checkStat(stat, options));
      });
    }
    function sync(path, options) {
      return checkStat(fs.statSync(path), options);
    }
    function checkStat(stat, options) {
      return stat.isFile() && checkMode(stat, options);
    }
    function checkMode(stat, options) {
      var mod = stat.mode;
      var uid = stat.uid;
      var gid = stat.gid;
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
        return new Promise(function(resolve6, reject) {
          isexe(path, options || {}, function(er, is) {
            if (er) {
              reject(er);
            } else {
              resolve6(is);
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
      const step = (i) => new Promise((resolve6, reject) => {
        if (i === pathEnv.length)
          return opt.all && found.length ? resolve6(found) : reject(getNotFoundError(cmd));
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        resolve6(subStep(p, i, 0));
      });
      const subStep = (p, i, ii) => new Promise((resolve6, reject) => {
        if (ii === pathExt.length)
          return resolve6(step(i + 1));
        const ext = pathExt[ii];
        isexe(p + ext, { pathExt: pathExtExe }, (er, is) => {
          if (!er && is) {
            if (opt.all)
              found.push(p + ext);
            else
              return resolve6(p + ext);
          }
          return resolve6(subStep(p, i, ii + 1));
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
    function spawn(command, args, options) {
      const parsed = parse3(command, args, options);
      const spawned = cp.spawn(parsed.command, parsed.args, parsed.options);
      enoent.hookChildProcess(spawned, parsed);
      return spawned;
    }
    function spawnSync(command, args, options) {
      const parsed = parse3(command, args, options);
      const result = cp.spawnSync(parsed.command, parsed.args, parsed.options);
      result.error = result.error || enoent.verifyENOENTSync(result.status, parsed);
      return result;
    }
    module.exports = spawn;
    module.exports.spawn = spawn;
    module.exports.sync = spawnSync;
    module.exports._parse = parse3;
    module.exports._enoent = enoent;
  }
});

// .typescript-build/hooks/telemetry/inventory.mjs
import { closeSync, constants as constants2, existsSync as existsSync4, fstatSync, lstatSync as lstatSync3, openSync, readSync, readlinkSync as readlinkSync2, readdirSync as readdirSync3, realpathSync as realpathSync4, statSync as statSync4 } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename as basename3, dirname as dirname3, isAbsolute as isAbsolute4, join as join4, resolve as resolve5 } from "node:path";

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
function parse(toml, options = {}) {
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
import { createHash } from "node:crypto";
import { chmodSync as chmodSync2, existsSync as existsSync3, lstatSync as lstatSync2, mkdirSync as mkdirSync2, readFileSync as readFileSync2, realpathSync as realpathSync3, rmSync as rmSync2, rmdirSync, writeFileSync as writeFileSync2 } from "node:fs";
import { basename as basename2, dirname as dirname2, isAbsolute as isAbsolute3, join as join3, resolve as resolve4 } from "node:path";

// .typescript-build/hooks/runtime/process.mjs
var import_cross_spawn = __toESM(require_cross_spawn(), 1);
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";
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

// .typescript-build/src/installer/files.mjs
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync as statSync2, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve as resolve2, sep } from "node:path";
function resolved(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve2(path);
  }
}

// .typescript-build/hooks/runtime/tool-paths.mjs
import { existsSync as existsSync2, realpathSync as realpathSync2, readdirSync as readdirSync2, statSync as statSync3 } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute as isAbsolute2, join as join2, parse as parse2, relative as relative2, resolve as resolve3, sep as sep2 } from "node:path";
function resolved2(path) {
  try {
    return realpathSync2(path);
  } catch {
    return resolve3(path);
  }
}
function within(path, root) {
  const suffix = relative2(root, path);
  return !isAbsolute2(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep2}`);
}
function customKiroProfile(home, configured) {
  if (!configured || !isAbsolute2(configured))
    return void 0;
  const profile = resolved2(configured);
  if (profile === parse2(profile).root || within(resolved2(home), profile) || profile === resolved2(join2(home, ".kiro")))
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

// .typescript-build/src/installer/control-service.mjs
var marker = "Agentkit Control managed service";
var quotePlist = (value) => `<string>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</string>`;
var quoteSystemd = (value) => JSON.stringify(value.replaceAll("%", "%%").replaceAll("$", "$$"));
function controlServiceDefinition(paths, platform = process.platform) {
  const directory = join3(paths.state, "control-service");
  const id = createHash("sha256").update(resolve4(paths.state)).digest("hex").slice(0, 12);
  const label = `io.github.vladbutacu.agentkit.control.${id}`;
  const task = `Agentkit Control ${id}`;
  const unit = `agentkit-control-${id}`;
  let registration;
  let shortcut;
  if (platform === "darwin") {
    registration = join3(paths.home, "Library", "LaunchAgents", `${label}.plist`);
    shortcut = join3(paths.home, "Applications", "Agentkit Control.app");
  } else if (platform === "win32") {
    registration = join3(directory, "task.xml");
    shortcut = join3(paths.home, "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", `Agentkit Control ${id}.cmd`);
  } else {
    registration = join3(paths.config, "systemd", "user", `${unit}.service`);
    shortcut = join3(dirname2(paths.data), "applications", `agentkit-control-${id}.desktop`);
  }
  return {
    platform,
    id,
    label,
    task,
    unit,
    directory,
    launcher: join3(directory, "launcher.mjs"),
    record: join3(directory, "service-registration.json"),
    program: resolve4(process.execPath),
    args: [join3(directory, "launcher.mjs"), "--service"],
    registration,
    shortcut
  };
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
function ownsControlServiceLauncher(paths) {
  const definition = controlServiceDefinition(paths);
  try {
    const record = readRecord(definition);
    if (record?.owner !== marker || record.id !== definition.id || record.platform !== definition.platform || record.repo !== resolved(paths.repo) || typeof record.runtime !== "string" || !isAbsolute3(record.runtime) || typeof record.registration !== "string" || !isAbsolute3(record.registration) || basename2(record.registration) !== basename2(definition.registration))
      return false;
    for (const path of [definition.record, definition.launcher, record.registration]) {
      const file = lstatSync2(path);
      if (!file.isFile() || file.size > 64 * 1024 || process.platform !== "win32" && (file.uid !== process.getuid?.() || (file.mode & 18) !== 0))
        return false;
    }
    if (readFileSync2(definition.launcher, "utf8") !== launcherSource(definition))
      return false;
    const recorded = { ...definition, program: record.runtime };
    const expected = recorded.platform === "darwin" ? plist(recorded) : recorded.platform === "win32" ? taskXml(recorded) : unitFile(recorded);
    return readFileSync2(record.registration, "utf8") === expected;
  } catch {
    return false;
  }
}
function taskXml(definition) {
  return controlTaskXml(definition, `${marker}:${definition.id}`);
}
function plist(definition, runtime = definition.program) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key>${quotePlist(definition.label)}<key>ProgramArguments</key><array>${[runtime, ...definition.args].map(quotePlist).join("")}</array><key>EnvironmentVariables</key><dict><key>AGENTKIT_CONTROL_OWNER</key>${quotePlist(definition.id)}</dict><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key>${quotePlist(join3(dirname2(definition.directory), "control-service.log"))}<key>StandardErrorPath</key>${quotePlist(join3(dirname2(definition.directory), "control-service.log"))}</dict></plist>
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

// .typescript-build/hooks/telemetry/inventory.mjs
import { isRecord as isRecord2 } from "../runtime/value.mjs";
import { iterateEvents } from "./store.mjs";
function smallFile(path) {
  const sizeLimit = 1024 * 1024;
  const entry = lstatSync3(path);
  if (!entry.isFile() || entry.size > sizeLimit)
    throw new RangeError("Unsafe inventory evidence");
  const file = openSync(path, constants2.O_RDONLY | constants2.O_NONBLOCK);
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
    closeSync(file);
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
  const actual = lstatSync3(target);
  const expected = statSync4(source);
  if (actual.isDirectory() && expected.isDirectory()) {
    const names = readdirSync3(target).filter((name) => !root || name !== ".agentkit-source").sort();
    const expectedNames = readdirSync3(source).sort();
    return names.length === expectedNames.length && names.every((name, i) => name === expectedNames[i] && matchesCopy(join4(target, name), join4(source, name), false));
  }
  return actual.isFile() && expected.isFile() && actual.size === expected.size && smallFile(target).equals(smallFile(source));
}
function projectionStatus(target, expectedSource) {
  try {
    const info = lstatSync3(target, { throwIfNoEntry: false });
    if (!info)
      return "missing";
    const source = info.isSymbolicLink() ? resolve5(dirname3(target), readlinkSync2(target)) : smallFile(join4(target, ".agentkit-source")).toString("utf8").trim();
    if (!isAbsolute4(source))
      return "unmanaged";
    if (!existsSync4(source) || !existsSync4(expectedSource) || realpathSync4(source) !== realpathSync4(expectedSource)) {
      return info.isSymbolicLink() && existsSync4(source) ? "unmanaged" : "drifted";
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
  const skills = readRecord2(join4(path, "config.json")).skills;
  const roots = isRecord2(skills) && Array.isArray(skills.extra_paths) ? skills.extra_paths : [];
  return roots.filter((root) => typeof root === "string" && isAbsolute4(root)).map((root) => {
    try {
      return realpathSync4(root);
    } catch {
      return resolve5(root);
    }
  });
}
function targetSource(target) {
  try {
    return lstatSync3(target).isSymbolicLink() ? resolve5(dirname3(target), readlinkSync2(target)) : smallFile(join4(target, ".agentkit-source")).toString("utf8").trim();
  } catch {
    return void 0;
  }
}
function linkedCoreStatus(path, repo) {
  try {
    const root = join4(repo, "skills");
    const names = readdirSync3(root).filter((name) => statSync4(join4(root, name, "SKILL.md"), { throwIfNoEntry: false })?.isFile());
    const evidence = names.map((name) => projectionStatus(join4(path, "skills", name), join4(root, name)));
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
    const settings = parse(smallFile(join4(path, "config.toml")).toString("utf8"));
    const plugin = isRecord2(settings.plugins) ? settings.plugins["agentkit@agentkit"] : void 0;
    if (!isRecord2(plugin))
      return { status: "missing" };
    if (plugin.enabled === false)
      return { status: "disabled" };
    const source = isRecord2(settings.marketplaces) ? settings.marketplaces.agentkit : void 0;
    if (!isRecord2(source) || source.source_type !== "local" || typeof source.source !== "string" || !isAbsolute4(source.source) || realpathSync4(source.source) !== realpathSync4(repo))
      return { status: "unmanaged" };
    const cache = join4(path, "plugins", "cache", "agentkit", "agentkit");
    const versions = readdirSync3(cache).flatMap((name) => {
      const manifest = readRecord2(join4(cache, name, ".codex-plugin", "plugin.json"));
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
    const skillsRoot = join4(repo, "skills");
    const hasCrewCore = id === "crew" && crewRoots(path).includes(skillsRoot) && existsSync4(join4(skillsRoot, "design", "SKILL.md"));
    const status2 = id === "crew" ? hasCrewCore ? "current" : "missing" : linkedCoreStatus(path, repo);
    return { status: status2, version: status2 === "current" && current ? { value: current, status: status2 } : null };
  }
  let version;
  let disabled = false;
  if (id === "codex") {
    const observed = codexEvidence(path, repo);
    if (!observed.version)
      return { status: observed.status, version: null };
    version = observed.version;
  }
  if (id === "cursor") {
    const manifest = readRecord2(join4(path, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"));
    if (manifest.name === "agentkit")
      version = packageVersion(manifest.version);
  }
  if (id === "claude") {
    const enabled = readRecord2(join4(path, "settings.json")).enabledPlugins;
    disabled = isRecord2(enabled) && enabled["agentkit@agentkit"] === false;
    const plugins = readRecord2(join4(path, "plugins", "installed_plugins.json")).plugins;
    const entries = plugins?.["agentkit@agentkit"];
    if (Array.isArray(entries) && entries.length === 1 && typeof entries[0]?.installPath === "string" && existsSync4(entries[0].installPath)) {
      version = packageVersion(entries[0].version);
    }
  }
  const status = !version || !current ? "unknown" : version === current ? "current" : "drifted";
  return { status: disabled ? "disabled" : status, version: version ? { value: version, status } : null };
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
  const recorded = readRecord2(join4(state, "installation.json")).repo ?? managedInstallationRoot(state);
  const configured = readRecord2(join4(state, "update-schedule.json")).repo;
  const skillsRoots = Object.entries(toolPaths).flatMap(([tool, path]) => {
    if (!path)
      return [];
    if (tool === "crew")
      return crewRoots(path).filter((root) => basename3(root) === "skills");
    const source = targetSource(join4(path, "skills", "design"));
    return source && isAbsolute4(source) && basename3(source) === "design" && basename3(dirname3(source)) === "skills" ? [dirname3(source)] : [];
  });
  const candidates = [recorded, configured, ...skillsRoots.map(dirname3), join4(home, ".agentkit")];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !isAbsolute4(candidate))
      continue;
    const manifest = readRecord2(join4(candidate, ".codex-plugin", "plugin.json"));
    if (manifest.name === "agentkit" && packageVersion(manifest.version))
      return realpathSync4(candidate);
  }
  return fallback;
}
function managedInstallationRoot(stateOverride) {
  const local = fileURLToPath(new URL("../../", import.meta.url));
  const paths = installPaths(local);
  const state = stateOverride ?? paths.state;
  const receipt = join4(state, "installation.json");
  try {
    const repo = lstatSync3(receipt, { throwIfNoEntry: false }) ? readRecord2(receipt).repo : ownsControlServiceLauncher({ ...paths, state }) ? local : void 0;
    if (typeof repo !== "string" || !isAbsolute4(repo))
      return;
    const manifest = readRecord2(join4(repo, ".codex-plugin", "plugin.json"));
    if (manifest.name !== "agentkit" || !packageVersion(manifest.version))
      return;
    const source = realpathSync4(repo);
    const worker = lstatSync3(join4(source, "hooks", "runtime", "install.mjs"));
    return worker.isFile() ? source : void 0;
  } catch {
    return;
  }
}
function readInstallationInventory(options = {}) {
  const defaultRepo = fileURLToPath(new URL("../../", import.meta.url));
  const suppliedRepo = resolve5(options.repo ?? defaultRepo);
  const paths = installPaths(suppliedRepo);
  const state = options.state ?? paths.state;
  const root = options.toolPaths ?? paths.tools;
  const repo = installationRoot(suppliedRepo, state, options.state ? dirname3(state) : paths.home, root);
  let detectedTools;
  try {
    if (!options.toolPaths)
      detectedTools = detectTools(paths);
  } catch {
  }
  const runtime = observedVersions(options.telemetry ?? join4(state, "telemetry"));
  const selection = readRecord2(join4(state, "plugins.json"));
  const selected = strings(selection.selected);
  const savedDelivery = readRecord2(join4(state, "delivery.json"));
  const resolvedDelivery = savedDelivery.resolved !== null && typeof savedDelivery.resolved === "object" ? savedDelivery.resolved : {};
  const savedProfiles = readRecord2(join4(state, "vault-profiles.json")).tools;
  const current = packageVersion(readRecord2(join4(repo, ".codex-plugin", "plugin.json")).version);
  const cachedPlugins = Object.entries(readRecord2(join4(state, "checkouts.json"))).flatMap(([id, value]) => {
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
      const detected = detectedTools?.has(id) ?? Boolean(path && existsSync4(path));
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
          const expected = join4(repo, "features", "obsidian");
          status = crewRoots(path).includes(expected) && existsSync4(join4(expected, "vault", "SKILL.md")) ? "enabled" : "missing";
        } else if (feature === "obsidian") {
          status = projectionStatus(join4(path, "skills", "vault"), join4(repo, "features", "obsidian", "vault"));
        }
        const configured = feature === "obsidian" && isRecord2(savedProfiles) && typeof savedProfiles[id] === "boolean" ? savedProfiles[id] : void 0;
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
export {
  managedInstallationRoot,
  readInstallationInventory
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
