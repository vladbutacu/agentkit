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
        return new Promise(function(resolve7, reject) {
          isexe(path, options2 || {}, function(er, is) {
            if (er) {
              reject(er);
            } else {
              resolve7(is);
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
      const step = (i) => new Promise((resolve7, reject) => {
        if (i === pathEnv.length)
          return opt.all && found.length ? resolve7(found) : reject(getNotFoundError(cmd));
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        resolve7(subStep(p, i, 0));
      });
      const subStep = (p, i, ii) => new Promise((resolve7, reject) => {
        if (ii === pathExt.length)
          return resolve7(step(i + 1));
        const ext = pathExt[ii];
        isexe(p + ext, { pathExt: pathExtExe }, (er, is) => {
          if (!er && is) {
            if (opt.all)
              found.push(p + ext);
            else
              return resolve7(p + ext);
          }
          return resolve7(subStep(p, i, ii + 1));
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
          pathExt: withoutPathExt ? path.delimiter : void 0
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
    var metaCharsRegExp = /([()\][%!^"`<>&|;, *?])/g;
    function escapeCommand(arg) {
      arg = arg.replace(metaCharsRegExp, "^$1");
      return arg;
    }
    function escapeArgument(arg, doubleEscapeMetaChars) {
      arg = `${arg}`;
      arg = arg.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"');
      arg = arg.replace(/(?=(\\+?)?)\1$/, "$1$1");
      arg = `"${arg}"`;
      arg = arg.replace(metaCharsRegExp, "^$1");
      if (doubleEscapeMetaChars) {
        arg = arg.replace(metaCharsRegExp, "^$1");
      }
      return arg;
    }
    module.exports.command = escapeCommand;
    module.exports.argument = escapeArgument;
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
        fs.closeSync(fd);
      } catch (e) {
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
    var isCmdShimRegExp = /node_modules[\\/].bin[\\/][^\\/]+\.cmd$/i;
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
    function parseNonShell(parsed) {
      if (!isWin) {
        return parsed;
      }
      const commandFile = detectShebang(parsed);
      const needsShell = !isExecutableRegExp.test(commandFile);
      if (parsed.options.forceShell || needsShell) {
        const needsDoubleEscapeMetaChars = isCmdShimRegExp.test(commandFile);
        parsed.command = path.normalize(parsed.command);
        parsed.command = escape.command(parsed.command);
        parsed.args = parsed.args.map((arg) => escape.argument(arg, needsDoubleEscapeMetaChars));
        const shellCommand = [parsed.command].concat(parsed.args).join(" ");
        parsed.args = ["/d", "/s", "/c", `"${shellCommand}"`];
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
    function spawn2(command, args, options2) {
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
    module.exports = spawn2;
    module.exports.spawn = spawn2;
    module.exports.sync = spawnSync3;
    module.exports._parse = parse3;
    module.exports._enoent = enoent;
  }
});

// .typescript-build/src/installer/install.mjs
import { existsSync as existsSync14, readdirSync as readdirSync9, statSync as statSync9 } from "node:fs";
import { join as join21 } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// .typescript-build/src/installer/archive-update.mjs
import { createHash as createHash2 } from "node:crypto";
import { chmodSync as chmodSync2, lstatSync as lstatSync3, mkdirSync as mkdirSync2, mkdtempSync as mkdtempSync2, readFileSync as readFileSync3, readdirSync as readdirSync3, realpathSync as realpathSync2, renameSync as renameSync2, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { basename as basename2, dirname as dirname2, join as join3 } from "node:path";

// .typescript-build/src/installer/archive-assets.mjs
import { createHash } from "node:crypto";
import { lstatSync as lstatSync2, readdirSync as readdirSync2, readFileSync as readFileSync2, rmSync as rmSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { join as join2, resolve as resolve3 } from "node:path";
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
        if (windows) {
          words.push(word);
          word = "";
          started = false;
          continue;
        }
      } else
        word += character;
    } else if (/^[ \t\r\n]$/.test(character)) {
      if (started)
        words.push(word);
      word = "";
      started = false;
      continue;
    } else if ((character === '"' || character === "'") && (!windows || !started)) {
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

// .typescript-build/src/installer/files.mjs
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync as statSync2, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve as resolve2, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
var marker = ".agentkit-source";
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function readJson(path) {
  if (!existsSync(path))
    return {};
  const value = JSON.parse(readFileSync(path, "utf8"));
  if (!isObject(value))
    throw new Error(`Expected a JSON object: ${path}`);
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
    return resolve2(path);
  }
}
function within(path, root) {
  const suffix = relative(root, path);
  return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`);
}
function linkOrigin(target) {
  if (isLink(target))
    return resolved(resolve2(dirname(target), readlinkSync(target)));
  const origin2 = join(target, marker);
  if (statSync2(origin2, { throwIfNoEntry: false })?.isFile())
    return resolved(readText(origin2).trim());
  return void 0;
}
function removeLink(target) {
  if (isLink(target))
    unlinkSync(target);
  else
    rmSync(target, { recursive: true });
}
function skills(root) {
  if (!statSync2(root, { throwIfNoEntry: false })?.isDirectory())
    return {};
  return Object.fromEntries(readdirSync(root).sort().flatMap((name) => {
    const directory = join(root, name);
    return statSync2(join(directory, "SKILL.md"), { throwIfNoEntry: false })?.isFile() ? [[name, directory]] : [];
  }));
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
    this.backup = join(state, "backups", `${(/* @__PURE__ */ new Date()).toISOString().replaceAll(/[:.]/g, "-")}-${process.pid}`);
  }
  writeJson(path, value) {
    if (!isLink(path) && existsSync(path) && isDeepStrictEqual(readJson(path), value))
      return;
    this.writeText(path, JSON.stringify(value, null, 2) + "\n");
  }
  writeStateJson(name, value) {
    if (this.dryRun)
      return;
    if (!/^[a-z][a-z0-9-]*\.json(?![\s\S])/u.test(name))
      throw new Error(`Invalid installer state file: ${name}`);
    this.writeFile(join(this.state, name), JSON.stringify(value, null, 2) + "\n", false);
  }
  writeText(path, text) {
    this.writeFile(path, text, true);
  }
  writeFile(path, text, backup) {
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
      const suffix = relative(this.home, path);
      if (!within(path, this.home))
        throw new Error(`Cannot back up native configuration outside the home: ${path}`);
      const destination = join(this.backup, suffix);
      mkdirSync(dirname(destination), { mode: 448, recursive: true });
      if (!existsSync(destination)) {
        copyFileSync(path, destination);
        chmodSync(destination, 384);
      }
    }
    mkdirSync(dirname(path), { recursive: true });
    const temporary = mkdtempSync(join(dirname(path), ".agentkit-"));
    try {
      const pending = join(temporary, basename(path));
      writeFileSync(pending, text, { encoding: "utf8", mode: old ? old.mode & 511 : 384 });
      renameSync(pending, path);
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }
  removeFile(path) {
    console.log(`Remove ${path}`);
    if (!this.dryRun)
      unlinkSync(path);
  }
  owned(target) {
    const origin2 = linkOrigin(target);
    return origin2 !== void 0 && [this.repo, join(this.data, "plugins")].some((root) => within(origin2, resolved(root)));
  }
  removeOwned(target) {
    if (!this.owned(target))
      return;
    console.log(`Remove ${target}`);
    if (!this.dryRun)
      removeLink(target);
  }
  syncLinks(root, sources) {
    for (const name of Object.keys(sources)) {
      const target = join(root, name);
      if (present(target) && !this.owned(target))
        throw new Error(`Refusing to replace existing content: ${target}`);
    }
    const keep = new Set(Object.values(sources).map(resolved));
    if (existsSync(root)) {
      for (const name of readdirSync(root).sort()) {
        const target = join(root, name);
        if (!keep.has(linkOrigin(target) ?? ""))
          this.removeOwned(target);
      }
    }
    for (const [name, source] of Object.entries(sources)) {
      this.syncLink(join(root, name), source);
    }
  }
  syncLink(target, source, delivery = "link") {
    if (present(target) && !this.owned(target))
      throw new Error(`Refusing to replace existing content: ${target}`);
    if (delivery === "link" && isLink(target) && linkOrigin(target) === resolved(source))
      return;
    console.log(`${delivery === "link" ? "Link" : "Copy"} ${target}`);
    if (this.dryRun)
      return;
    const root = dirname(target);
    mkdirSync(root, { recursive: true });
    const temporary = mkdtempSync(join(root, ".agentkit-"));
    try {
      const pending = join(temporary, "link");
      let copy = delivery === "copy";
      if (!copy) {
        try {
          symlinkSync(resolve2(source), pending, process.platform === "win32" ? "junction" : "dir");
        } catch {
          copy = true;
          console.log(`PENDING: links are unavailable here, so ${target} is a copy; rerun the installer after each update`);
        }
      }
      if (copy) {
        cpSync(source, pending, { dereference: true, recursive: true, errorOnExist: true });
        writeFileSync(join(pending, marker), `${resolved(source)}
`, "utf8");
      }
      const previous = join(temporary, "previous");
      if (present(target)) {
        if (!this.owned(target))
          throw new Error(`Refusing to replace existing content: ${target}`);
        renameSync(target, previous);
      }
      try {
        renameSync(pending, target);
      } catch (error) {
        if (present(previous))
          renameSync(previous, target);
        throw error;
      }
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }
};

// .typescript-build/src/installer/archive-assets.mjs
var repository = "VladButacu/agentkit";
var releases = `https://api.github.com/repos/${repository}/releases`;
var archive = "agentkit.tar.gz";
var versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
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
  const version2 = isObject(release) && typeof release.tag_name === "string" && release.tag_name.startsWith("v") ? release.tag_name.slice(1) : "";
  if (!isObject(release) || release.draft !== false || release.prerelease !== false || release.immutable !== true || !versionPattern.test(version2) || expected !== void 0 && version2 !== expected) {
    throw new Error(`GitHub did not return an immutable stable Agentkit release${expected ? ` for v${expected}` : ""}.`);
  }
  const assets = Array.isArray(release.assets) ? release.assets.filter((value) => isObject(value) && value.name === archive) : [];
  const asset = assets[0];
  if (assets.length !== 1 || !isObject(asset) || asset.state !== "uploaded" || !validSize(asset.size) || typeof asset.digest !== "string" || !digestPattern.test(asset.digest)) {
    throw new Error(`Agentkit v${version2} does not have a verifiable ${archive} asset.`);
  }
  return { version: version2, digest: asset.digest, size: asset.size };
}
function latestArchive(fetcher = fetch) {
  return releaseMetadata(new URL(`${releases}/latest`), fetcher);
}
async function publishedArchive(version2, fetcher = fetch) {
  if (!versionPattern.test(version2))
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
    throw new Error("Could not read or extract the verified Agentkit archive.");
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
    const relative2 = name.replace(/\/$/, "");
    const parts2 = relative2.split("/");
    if (parts2[0] !== "agentkit" || parts2.some((part) => !/^[a-zA-Z0-9._-][a-zA-Z0-9._ -]*$/.test(part) || /[. ]$/.test(part) || /^(?:\.git|(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\..*)?)$/i.test(part)) || seen.has(relative2.toLowerCase())) {
      throw new Error("The Agentkit archive contains an unsafe or duplicate path.");
    }
    const entry2 = entries[index] ?? "";
    const kind = name.endsWith("/") ? "d" : "-";
    if (entry2[0] !== kind || !entry2.endsWith(` ${name}`) || !/^[drwx-]+$/.test(entry2.slice(0, 10)) || relative2 === "agentkit" && kind !== "d") {
      throw new Error("The Agentkit archive must contain only regular files and directories.");
    }
    seen.add(relative2.toLowerCase());
  }
  if (!seen.has("agentkit"))
    throw new Error("The Agentkit archive package root is missing.");
}
async function stageArchive(release, directory, fetcher = fetch) {
  if (!versionPattern.test(release.version) || !digestPattern.test(release.digest) || !validSize(release.size)) {
    throw new Error("The Agentkit archive metadata is invalid.");
  }
  const stage = resolve3(directory);
  if (!lstatSync2(stage, { throwIfNoEntry: false })?.isDirectory() || readdirSync2(stage).length) {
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
  writeFileSync2(file, gunzipSync(contents, { maxOutputLength: maxTarSize }), { flag: "wx", mode: 384 });
  const root = join2(stage, "agentkit");
  try {
    checkTar(stage, file);
    tar(stage, ["--no-same-owner", "--no-same-permissions", "--no-xattrs", "--no-acls", "-xkf", file]);
    const manifest = JSON.parse(readFileSync2(join2(root, ".codex-plugin", "plugin.json"), "utf8"));
    if (readFileSync2(join2(root, ".agentkit-package"), "utf8").trim() !== "agentkit" || !isObject(manifest) || manifest.name !== "agentkit" || manifest.version !== release.version) {
      throw new Error("The archive package version did not match the Agentkit release.");
    }
    return root;
  } finally {
    rmSync2(file, { force: true });
  }
}

// .typescript-build/src/installer/archive-update.mjs
var marker2 = ".agentkit-package";
var archiveEntry = join3("hooks", "runtime", "install.mjs");
var official = { latest: latestArchive, published: publishedArchive, stage: stageArchive };
function stat(path) {
  return lstatSync3(path, { throwIfNoEntry: false });
}
function isArchiveInstall(repo) {
  const file = join3(repo, marker2);
  return stat(repo)?.isDirectory() === true && !stat(join3(repo, ".git")) && stat(file)?.isFile() === true && readFileSync3(file, "utf8") === "agentkit\n";
}
function archiveBackup(repo) {
  return repo + ".agentkit-previous";
}
function parts(version2) {
  const values = version2.split(".").map(Number);
  if (!/^\d+\.\d+\.\d+$/.test(version2) || !values.every(Number.isSafeInteger)) {
    throw new Error("Invalid Agentkit archive version");
  }
  return values;
}
function newer(candidate, current) {
  const reference = parts(current);
  return (parts(candidate).map((value, index) => value - reference[index]).find((difference) => difference !== 0) ?? 0) > 0;
}
function installedVersion(root) {
  if (!isArchiveInstall(root))
    throw new Error(`Not an Agentkit release archive: ${root}`);
  const manifest = join3(root, ".codex-plugin", "plugin.json");
  if (realpathSync2(manifest) !== manifest)
    throw new Error("Agentkit archive manifest must be a regular file");
  const { name, version: version2 } = JSON.parse(readFileSync3(manifest, "utf8"));
  if (name !== "agentkit" || typeof version2 !== "string")
    throw new Error("Invalid Agentkit archive manifest");
  parts(version2);
  return version2;
}
function treeHash(root) {
  const hash = createHash2("sha256");
  let size = 0;
  let count = 0;
  for (const item of readdirSync3(root, { recursive: true, encoding: "utf8" }).sort()) {
    const path = join3(root, item);
    const info = lstatSync3(path);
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
  return join3(state, `archive-update-${createHash2("sha256").update(repo).digest("hex")}.json`);
}
function readJournal(path) {
  const info = stat(path);
  if (!info)
    return void 0;
  if (!info.isFile() || info.size > 1024)
    throw new Error("Invalid Agentkit archive recovery record");
  const { version: version2, before, after, installer } = JSON.parse(readFileSync3(path, "utf8"));
  if (typeof version2 !== "string" || ![before, after, installer].every((value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value))) {
    throw new Error("Invalid Agentkit archive recovery record");
  }
  parts(version2);
  return { version: version2, before, after, installer };
}
function writeJournal(path, record) {
  const folder = mkdtempSync2(join3(dirname2(path), ".archive-recovery-"));
  try {
    const pending = join3(folder, "recovery.json");
    writeFileSync3(pending, JSON.stringify(record), { flag: "wx", mode: 384 });
    if (stat(path))
      throw new Error("An Agentkit archive recovery record already exists");
    renameSync2(pending, path);
  } finally {
    rmSync3(folder, { recursive: true, force: true });
  }
}
function finishArchive(previous, journalFile, before) {
  if (treeHash(previous) !== before)
    throw new Error(`Agentkit was updated. A locally modified backup remains at ${previous}`);
  const cleanup = mkdtempSync2(join3(dirname2(previous), ".agentkit-cleanup-"));
  try {
    renameSync2(previous, join3(cleanup, "previous"));
    rmSync3(journalFile);
  } finally {
    rmSync3(cleanup, { recursive: true, force: true });
  }
}
async function updateArchive(repo, state, options2) {
  repo = join3(realpathSync2(dirname2(repo)), basename2(repo));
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
      const status = options2.refresh();
      if (status === 0)
        finishArchive(previous, journalFile, journal.before);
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
  const scratch = mkdtempSync2(join3(dirname2(repo), ".agentkit-update-"));
  try {
    const beforeDir = join3(scratch, "current");
    const afterDir = join3(scratch, "next");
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
    options2.validate(afterPackage, `v${latest.version}`);
    const installer = createHash2("sha256").update(readFileSync3(join3(beforePackage, archiveEntry))).digest("hex");
    writeJournal(journalFile, { version: latest.version, before, after, installer });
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
      renameSync2(previous, repo);
      rmSync3(journalFile);
      throw error;
    }
    const status = options2.refresh();
    if (status === 0)
      finishArchive(previous, journalFile, before);
    return status;
  } finally {
    rmSync3(scratch, { recursive: true, force: true });
  }
}

// .typescript-build/src/installer/choices.mjs
import { existsSync as existsSync2, readFileSync as readFileSync4, readdirSync as readdirSync4, statSync as statSync4 } from "node:fs";
import { join as join5 } from "node:path";

// .typescript-build/src/installer/instructions.mjs
import { statSync as statSync3 } from "node:fs";
var begin = "<!-- agentkit:begin";
var end = "<!-- agentkit:end -->";
function block(source, body) {
  const portable2 = source.replaceAll("\\", "/");
  return `${begin} from ${portable2}. Install replaces everything up to the end marker. -->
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
  if (existing === void 0 || mode === "replace" && !split(existing))
    return replacement;
  const parts2 = split(existing);
  if (parts2)
    return parts2[0] + replacement + (parts2[1] ? `
${parts2[1]}` : "");
  if (mode === "append")
    return existing.trim() ? `${existing.trimEnd()}

${replacement}` : replacement;
  return void 0;
}
function stripInstructions(existing) {
  const parts2 = split(existing);
  if (!parts2)
    return void 0;
  const kept = parts2.filter((part) => part.trim()).map((part) => part.replace(/^\n+|\n+$/g, ""));
  return kept.length ? `${kept.join("\n\n")}
` : "";
}
function isFile(path) {
  return statSync3(path, { throwIfNoEntry: false })?.isFile() ?? false;
}
function foreignInstructions(path) {
  return !isLink(path) && isFile(path) && !split(readText(path));
}
function syncInstructions(writer, path, source, body, mode, former = source) {
  const legacy = isLink(path) && resolved(path) === resolved(former);
  if (legacy)
    writer.removeFile(path);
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
    writer.writeText(path, text);
}
function removeInstructions(writer, path, former) {
  if (isLink(path)) {
    if (resolved(path) === resolved(former))
      writer.removeFile(path);
  } else if (isFile(path)) {
    const rest = stripInstructions(readText(path));
    if (rest === "")
      writer.removeFile(path);
    else if (rest !== void 0)
      writer.writeText(path, rest);
  }
}

// .typescript-build/src/installer/paths.mjs
import { homedir, tmpdir } from "node:os";
import { isAbsolute as isAbsolute2, join as join4, parse, resolve as resolve4 } from "node:path";
function customKiroProfile(home, configured) {
  if (!configured || !isAbsolute2(configured))
    return void 0;
  const profile = resolved(configured);
  if (profile === parse(profile).root || within(resolved(home), profile) || profile === resolved(join4(home, ".kiro"))) {
    return void 0;
  }
  return profile;
}
function installPaths(repo) {
  const home = homedir();
  const env = process.env;
  const config = resolve4(env.XDG_CONFIG_HOME ?? join4(home, ".config"));
  const state = join4(resolve4(env.XDG_STATE_HOME ?? join4(home, ".local", "state")), "agentkit");
  const data = join4(resolve4(env.XDG_DATA_HOME ?? join4(home, ".local", "share")), "agentkit");
  const codex = resolve4(env.CODEX_HOME ?? join4(home, ".codex"));
  const claude = resolve4(env.CLAUDE_CONFIG_DIR ?? join4(home, ".claude"));
  const tools = {
    codex,
    claude,
    "kiro-ide": join4(home, ".kiro"),
    "kiro-cli": join4(home, ".kiro"),
    crew: join4(home, ".kiro", "crew"),
    cursor: join4(home, ".cursor"),
    kilo: join4(home, ".kilo"),
    opencode: join4(config, "opencode")
  };
  const kiroCliProfile = customKiroProfile(home, env.KIRO_HOME);
  return { repo, home, config, state, data, codex, claude, tools, ...kiroCliProfile ? { kiroCliProfile } : {} };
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
var sharedReaders = /* @__PURE__ */ new Set(["codex", "cursor", "kilo", "opencode"]);

// .typescript-build/src/installer/choices.mjs
var manifestFields = /* @__PURE__ */ new Set(["repository", "marketplace", "skills", "opencode", "cli", "description", "ref"]);
var instructionModes = ["keep", "append", "replace"];
var DREAM_TIME = "03:00";
function validateManifest(value) {
  if (!isObject(value))
    throw new Error("Plugin manifest must be a JSON object");
  const entries = [];
  for (const [name, entry2] of Object.entries(value)) {
    if (name === "$schema")
      continue;
    if (!/^[a-z][a-z0-9-]*$(?![\s\S])/.test(name))
      throw new Error(`Invalid plugin name in manifest: ${name}`);
    if (!isObject(entry2))
      throw new Error(`Manifest entry must be an object: ${name}`);
    const unknown = Object.keys(entry2).filter((field) => !manifestFields.has(field)).sort();
    if (unknown.length)
      throw new Error(`Unknown manifest fields for ${name}: ${unknown.join(", ")}`);
    const { repository: repository2, ref, marketplace: marketplace2, skills: skills2, opencode, cli, description: description2 } = entry2;
    if (typeof repository2 !== "string" || !/^https:\/\/[^/\s]+\/[^\s]+\.git$(?![\s\S])/.test(repository2)) {
      throw new Error(`Invalid repository URL for ${name}: ${String(repository2)}`);
    }
    if (ref !== void 0 && ref !== null && (typeof ref !== "string" || !/^[^\s-][^\s]*$(?![\s\S])/.test(ref))) {
      throw new Error(`Invalid ref for ${name}: ${JSON.stringify(ref)}`);
    }
    if (marketplace2 !== void 0 && (typeof marketplace2 !== "string" || !/^[a-z0-9][a-z0-9-]*$(?![\s\S])/.test(marketplace2))) {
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
      ...typeof marketplace2 === "string" ? { marketplace: marketplace2 } : {},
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
    ...validateManifest(JSON.parse(readFileSync4(join5(paths.repo, "hooks", "runtime", "plugins", "manifest.json"), "utf8"))),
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
  const path = join5(state, "plugins.json");
  if (!existsSync2(path))
    return void 0;
  let saved;
  try {
    saved = readJson(path);
  } catch (error) {
    if (error instanceof Error && (error instanceof SyntaxError || error.message.startsWith("Expected a JSON object:")))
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
async function selectPlugins(manifest, requested, files, prompt, useSaved = false) {
  const names = new Set(Object.keys(manifest));
  const save = (plugins, offered2) => {
    files.writeStateJson("plugins.json", { selected: [...plugins].sort(), offered: [...offered2].sort() });
    return plugins;
  };
  if (requested)
    return save(requestedPlugins(manifest, requested), names);
  const saved = storedSelection(files.state);
  const selected = new Set([...saved?.selected ?? []].filter((name) => names.has(name)));
  const offered = saved?.offered ?? /* @__PURE__ */ new Set();
  const unasked = [...names].filter((name) => !offered.has(name)).sort();
  if (!unasked.length || useSaved && saved)
    return selected;
  if (prompt) {
    console.log("Select the plugins and features to install:");
    for (const name of unasked) {
      const answer = await prompt(`  ${name} (${manifest[name]?.description ?? ""}) [Y/n] `);
      if (!["n", "no"].includes(answer.trim().toLowerCase()))
        selected.add(name);
    }
    return save(selected, /* @__PURE__ */ new Set([...offered, ...names]));
  }
  if (!saved) {
    throw new Error(`Choose the plugins and features to install. Available: ${catalog(manifest, names)}. Ask the user, then rerun with --plugins <comma-separated-names>, --plugins all or --plugins none.`);
  }
  const add = [.../* @__PURE__ */ new Set([...selected, ...unasked])].sort().join(",");
  const keep = [...selected].sort().join(",") || "none";
  throw new Error(`New plugins to choose: ${catalog(manifest, unasked)}. Ask the user, then rerun with --plugins ${add} to add them, or --plugins ${keep} to skip them.`);
}
function detectTools(paths, kiroApps = ["/Applications/Kiro.app", join5(paths.home, "Applications", "Kiro.app")]) {
  const selected = /* @__PURE__ */ new Set();
  for (const tool of Object.keys(paths.tools)) {
    if (tool === "kilo") {
      const editors = [".vscode", ".vscode-insiders", ".cursor", ".windsurf"];
      const extensions = editors.some((editor) => {
        const folder = join5(paths.home, editor, "extensions");
        return statSync4(folder, { throwIfNoEntry: false })?.isDirectory() && readdirSync4(folder).some((name) => name.startsWith("kilocode.kilo-code-"));
      });
      if (executable("kilo") || existsSync2(join5(paths.home, ".kilo")) || existsSync2(join5(paths.config, "kilo")) || extensions)
        selected.add(tool);
    } else if (tool === "kiro-ide") {
      if (executable("kiro") || kiroApps.some(existsSync2))
        selected.add(tool);
    } else if (tool === "kiro-cli") {
      if (executable(tool))
        selected.add(tool);
    } else if (executable(tool === "crew" ? "kirocrew" : tool) || existsSync2(paths.tools[tool])) {
      selected.add(tool);
    }
  }
  return selected;
}
function keptInstructionFiles(state) {
  return new Set(strings(readJson(join5(state, "instructions.json")).keep) ?? []);
}
async function chooseInstructionModes(paths, requested, files, prompt) {
  const modes = /* @__PURE__ */ new Map();
  const kept = keptInstructionFiles(files.state);
  for (const path of paths.filter(foreignInstructions)) {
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
  if (!files.dryRun && modes.size) {
    for (const [path, mode] of modes) {
      if (mode === "keep")
        kept.add(path);
      else
        kept.delete(path);
    }
    files.writeStateJson("instructions.json", { keep: [...kept].sort() });
  }
  return modes;
}
function dreamQuestion(available) {
  const names = Object.keys(available).sort();
  const found = names.join(", ") || "none of the supported agent CLIs";
  const example = names[0] ?? "<cli>";
  return `Ask the user how the nightly vault dream runs: which agent CLI, which model and when. Found here: ${found}. Rerun with --dream ${example} (or another found CLI), optionally --dream-model <model id> (default: the CLI's own default) and --dream-time HH:MM (default ${DREAM_TIME}). Use --dream-command '<command>' to run any other agent CLI, which gets the prompt as its last argument or in place of {prompt}. Use --dream none to skip it.`;
}
function validateDream(requested, available) {
  const { runner, model, command } = requested;
  if (runner === "none")
    return { runner };
  const time = requested.time || DREAM_TIME;
  if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$(?![\s\S])/.test(time))
    throw new Error(`Dream time must be HH:MM in 24-hour time: ${time}`);
  if (runner === "command") {
    if (!command)
      throw new Error("--dream command needs the command itself: pass --dream-command '<command>'");
    return { runner, command, time };
  }
  if (!runner || !Object.hasOwn(available, runner)) {
    throw new Error(`No ${runner ?? "None"} agent CLI found on this machine. ${dreamQuestion(available)}`);
  }
  return { runner, model: !model || model === "default" ? null : model, time };
}
async function chooseDream(requested, available, files, prompt) {
  const store = join5(files.state, "dream.json");
  if (!requested && existsSync2(store)) {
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
    }, { [runner]: "" });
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
  files.writeStateJson("dream.json", dream);
  return dream;
}

// .typescript-build/src/installer/cursor-hooks.mjs
import { join as join7, sep as sep2 } from "node:path";

// .typescript-build/src/installer/engineering-wiring.mjs
import { existsSync as existsSync3 } from "node:fs";
import { join as join6 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual2 } from "node:util";
var codexStatus = {
  SessionStart: "Agentkit \xB7 Load engineering mode",
  UserPromptSubmit: "Agentkit \xB7 Handle mode and stats commands",
  SubagentStart: "Agentkit \xB7 Load engineering mode for subagent"
};
var engineeringEvents = Object.keys(codexStatus);
var telemetryEvents = {
  claude: [
    "SessionStart",
    "SessionEnd",
    "UserPromptSubmit",
    "UserPromptExpansion",
    "Stop",
    "StopFailure",
    "PostToolUse",
    "PostToolUseFailure",
    "SubagentStart",
    "SubagentStop"
  ],
  codex: [
    "SessionStart",
    "SessionEnd",
    "UserPromptSubmit",
    "Stop",
    "Interrupt",
    "PreToolUse",
    "PostToolUse",
    "SubagentStart",
    "SubagentStop"
  ]
};
function shellQuote(part) {
  return /^[a-zA-Z0-9_@%+=:,./-]+$/.test(part) ? part : `'${part.replaceAll("'", `'"'"'`)}'`;
}
function commandLine(args) {
  return args.map((part) => process.platform === "win32" ? `"${part}"` : shellQuote(part)).join(" ");
}
function handler(host, executable2, script) {
  const args = [script, host];
  return host === "claude" && process.platform !== "win32" ? { type: "command", command: executable2, args } : { type: "command", command: commandLine([executable2, ...args]) };
}
function syncHooks(settings, host, enabled, repo, legacyLauncher) {
  if (settings.hooks !== void 0 && !isObject(settings.hooks))
    throw new Error(`Invalid ${host} hooks configuration`);
  const hooks = { ...settings.hooks };
  const script = join6(repo, "hooks", "engineering", "engineering-mode.mjs");
  const recorder = join6(repo, "hooks", "telemetry", "record.mjs");
  const telemetry = telemetryEvents[host];
  const events2 = /* @__PURE__ */ new Set([...engineeringEvents, ...telemetry]);
  const node = enabled && host === "codex" ? executable("node") : void 0;
  const launcher = node && resolved(node) === resolved(process.execPath) ? node : process.execPath;
  const command = handler(host, launcher, script);
  const record = { ...handler(host, launcher, recorder), timeout: 2 };
  const previous = handler(host, legacyLauncher, join6(repo, "scripts", "engineering_mode.py"));
  const managedArgs = [script, recorder].map((entry2) => [entry2, host]);
  const matches = (hook) => {
    if (isDeepStrictEqual2(hook, previous))
      return true;
    if (!isObject(hook) || hook.type !== "command" || typeof hook.command !== "string")
      return false;
    const line = hook.command;
    return managedArgs.some((args) => isDeepStrictEqual2(hook.args, args) || line.endsWith(` ${commandLine(args)}`));
  };
  for (const event of events2) {
    const value = hooks[event];
    if (value === void 0 && !enabled)
      continue;
    if (value !== void 0 && !Array.isArray(value))
      throw new Error(`Invalid ${host} ${event} hooks configuration`);
    const groups = (value ?? []).flatMap((group) => {
      if (!isObject(group) || !Array.isArray(group.hooks))
        return [group];
      const kept = group.hooks.filter((hook) => !matches(hook));
      if (kept.length === group.hooks.length)
        return [group];
      return kept.length ? [{ ...group, hooks: kept }] : [];
    });
    if (enabled && Object.hasOwn(codexStatus, event)) {
      const hook = host === "codex" ? { ...command, statusMessage: codexStatus[event] } : command;
      groups.push({ hooks: [hook] });
    }
    if (enabled && telemetry.includes(event))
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
  const path = join6(paths.codex, "hooks.json");
  const settings = readJson(path);
  const before = settings.hooks;
  syncHooks(settings, "codex", enabled, paths.repo, legacyLauncher);
  if (!enabled && isDeepStrictEqual2(before ?? {}, settings.hooks ?? {}))
    return;
  if (Object.keys(settings).length)
    writer.writeJson(path, settings);
  else if (existsSync3(path))
    writer.removeFile(path);
}

// .typescript-build/src/installer/cursor-hooks.mjs
var engineeringEvents2 = ["sessionStart", "beforeSubmitPrompt"];
var telemetryEvents2 = [...engineeringEvents2, "sessionEnd", "stop", "postToolUse", "postToolUseFailure", "subagentStart", "subagentStop"];
function syncCursorHooks(writer, paths, enabled) {
  const path = join7(paths.tools.cursor, "hooks.json");
  if (!enabled && !present(path))
    return;
  const settings = readJson(path);
  if (settings.hooks !== void 0 && !isObject(settings.hooks))
    throw new Error("Invalid Cursor hooks configuration");
  const hooks = { ...settings.hooks };
  const entry2 = join7("hooks", "engineering", "engineering-mode.mjs");
  const recorder = join7("hooks", "telemetry", "record.mjs");
  const args = ["cursor", "--agentkit-managed"];
  const command = commandLine([process.execPath, join7(paths.repo, entry2), ...args]);
  const record = commandLine([process.execPath, join7(paths.repo, recorder), ...args]);
  const suffix = ` ${commandLine(args)}`;
  const owns = (hook) => {
    if (!isObject(hook) || typeof hook.command !== "string" || !hook.command.endsWith(suffix))
      return false;
    const executablePath = hook.command.slice(0, -suffix.length).replace(/["']$/, "");
    return [entry2, recorder].some((script) => executablePath.endsWith(`${sep2}${script}`));
  };
  let changed = false;
  for (const event of telemetryEvents2) {
    const entries = hooks[event];
    if (entries !== void 0 && !Array.isArray(entries))
      throw new Error(`Invalid Cursor ${event} hooks configuration`);
    const retained = (entries ?? []).filter((hook) => !owns(hook));
    if (!enabled && retained.length === (entries?.length ?? 0))
      continue;
    changed = true;
    if (enabled && engineeringEvents2.includes(event))
      retained.push({ command });
    if (enabled)
      retained.push({ command: record, timeout: 2 });
    if (retained.length)
      hooks[event] = retained;
    else
      delete hooks[event];
  }
  if (changed)
    writer.writeJson(path, { ...settings, version: settings.version ?? 1, hooks });
}
function syncCursorDashboard(writer, paths, enabled) {
  const target = join7(paths.tools.cursor, "extensions", "vladbutacu.agentkit-dashboard-1.0.0");
  if (!enabled) {
    writer.removeOwned(target);
    return;
  }
  const source = join7(paths.repo, "hooks", "cursor", "extension");
  if (!present(join7(source, "package.json")))
    return;
  if (present(target) && !writer.owned(target)) {
    console.log(`PENDING: Keeping the existing Cursor extension at ${target}`);
    return;
  }
  writer.syncLink(target, source);
}

// .typescript-build/src/installer/delivery.mjs
import { existsSync as existsSync7, mkdirSync as mkdirSync5, readdirSync as readdirSync5, renameSync as renameSync5, statSync as statSync6 } from "node:fs";
import { join as join10 } from "node:path";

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
import { existsSync as existsSync5, mkdirSync as mkdirSync3, mkdtempSync as mkdtempSync3, renameSync as renameSync3, rmSync as rmSync4, symlinkSync as symlinkSync2 } from "node:fs";
import { dirname as dirname3, isAbsolute as isAbsolute3, join as join9, resolve as resolve5 } from "node:path";

// .typescript-build/src/installer/git.mjs
import { existsSync as existsSync4, realpathSync as realpathSync3, statSync as statSync5 } from "node:fs";
import { join as join8 } from "node:path";
function run(command, args) {
  const result = spawnOnHost(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 6e5,
    windowsHide: true
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Command failed (${result.status ?? "unavailable"}): ${command}`);
  }
  return result.stdout.trim();
}
function gitCheckout(directory) {
  const root = realpathSync3(directory);
  const metadata = join8(root, ".git");
  if (!existsSync4(metadata) || process.env.GIT_COMMON_DIR)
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
    const a = statSync5(left, { bigint: true });
    const b = statSync5(right, { bigint: true });
    return a.dev === b.dev && a.ino === b.ino;
  };
  if (!top || !discovered || !expected || extra !== void 0 || !samePath(top, root) || !samePath(discovered, expected)) {
    throw new Error(`Git resolved a different checkout for ${root}`);
  }
  return checkout2;
}

// .typescript-build/src/installer/dependencies.mjs
function checkout(writer, name, spec, location, override) {
  const repository2 = spec.repository;
  if (!repository2?.startsWith("https://"))
    throw new Error(`Expected an https repository URL for ${name}`);
  const ref = override ?? spec.ref ?? "HEAD";
  const target = location ?? join9(writer.data, "plugins", name);
  if (isLink(target))
    throw new Error(`Refusing a symlinked dependency checkout: ${target}`);
  if (existsSync5(target) && !existsSync5(join9(target, ".git"))) {
    if (location)
      throw new Error(`Refusing to replace existing folder without a Git checkout: ${target}`);
    console.log(`Replace stale cache ${target}`);
    if (writer.dryRun)
      return target;
    rmSync4(target, { recursive: true });
  }
  if (existsSync5(target)) {
    const git = gitCheckout(target);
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
    const temp = mkdtempSync3(join9(dirname3(target), ".agentkit-checkout-"));
    try {
      const source = join9(temp, "source");
      run("git", ["init", "-q", source]);
      run("git", ["-C", source, "remote", "add", "origin", repository2]);
      run("git", ["-C", source, "fetch", "--depth", "1", "origin", ref]);
      run("git", ["-C", source, "reset", "-q", "--hard", "FETCH_HEAD"]);
      renameSync3(source, target);
    } finally {
      rmSync4(temp, { recursive: true, force: true });
    }
  }
  const sha = run("git", [...gitCheckout(target), "rev-parse", "HEAD"]);
  const marker4 = join9(writer.state, "checkouts.json");
  writer.writeStateJson("checkouts.json", { ...readJson(marker4), [name]: { ref, sha } });
  return target;
}
function nativeSettings(paths, tool) {
  const config = tool === "codex" ? join9(paths.codex, "config.toml") : join9(paths.claude, "settings.json");
  if (!existsSync5(config))
    return void 0;
  return tool === "codex" ? parse2(readText(config)) : readJson(config);
}
function nativePluginStates(settings, tool) {
  const entries = tool === "codex" ? settings.plugins : settings.enabledPlugins;
  if (!isObject(entries))
    return {};
  return tool === "claude" ? entries : Object.fromEntries(Object.entries(entries).map(([id, state]) => [id, isObject(state) ? state.enabled : void 0]));
}
function enabledNativePlugins(paths, tool, name) {
  const settings = nativeSettings(paths, tool);
  if (!settings)
    return void 0;
  return Object.entries(nativePluginStates(settings, tool)).filter(([id, enabled]) => id.split("@")[0] === name && enabled === true).map(([id]) => id);
}
var codexMigration = "codex-marketplace-migration.json";
var agentkitOrigin = /^https:\/\/github\.com\/VladButacu\/agentkit(?:\.git)?\/?$/i;
function ownedGitSource(paths, source) {
  if (agentkitOrigin.test(source))
    return true;
  try {
    return run("git", [...gitCheckout(paths.repo), "config", "--get", "remote.origin.url"]) === source;
  } catch {
    return false;
  }
}
function marketplaceSettings(settings, tool, marketplace2) {
  const entries = tool === "codex" ? settings.marketplaces : settings.extraKnownMarketplaces;
  const entry2 = isObject(entries) ? entries[marketplace2] : void 0;
  return isObject(entry2) ? entry2 : void 0;
}
function pinnedMarketplace(paths, settings, tool) {
  const entry2 = marketplaceSettings(settings, tool, "agentkit");
  if (!entry2) {
    if (tool === "claude") {
      const cached = readJson(join9(paths.claude, "plugins", "known_marketplaces.json"));
      return Object.hasOwn(cached, "agentkit") ? { unrelated: true } : {};
    }
    const pending = readJson(join9(paths.state, codexMigration));
    if (pending.repo === resolved(paths.repo) && typeof pending.remote === "string" && ownedGitSource(paths, pending.remote)) {
      return { legacy: pending.remote };
    }
    return {};
  }
  const source = tool === "codex" ? entry2 : entry2.source;
  if (isObject(source)) {
    const location = tool === "codex" && source.source_type === "local" ? source.source : source.source === "directory" ? source.path : void 0;
    if (typeof location === "string" && isAbsolute3(location) && resolved(location) === resolved(paths.repo)) {
      return { local: true };
    }
    const remote = tool === "codex" && source.source_type === "git" ? source.source : source.source === "git" ? source.url : void 0;
    if (typeof remote === "string" && !source.ref && !source.sparse_paths && !source.sparsePaths && ownedGitSource(paths, remote)) {
      return { legacy: remote };
    }
  }
  return { unrelated: true };
}
function agentkitMarketplaceOwnership(paths, tool) {
  const source = pinnedMarketplace(paths, nativeSettings(paths, tool) ?? {}, tool);
  if (source.legacy || source.local)
    return "owned";
  return source.unrelated ? "foreign" : "unconfigured";
}
function repointMarketplace(writer, paths, tool, repository2, legacy) {
  if (tool === "claude") {
    const before = marketplaceSettings(nativeSettings(paths, tool) ?? {}, tool, "agentkit");
    run(tool, ["plugin", "marketplace", "add", repository2, "--scope", "user"]);
    const settings = nativeSettings(paths, tool) ?? {};
    const current = marketplaceSettings(settings, tool, "agentkit");
    if (before && current && isObject(settings.extraKnownMarketplaces)) {
      writer.writeJson(join9(paths.claude, "settings.json"), {
        ...settings,
        extraKnownMarketplaces: {
          ...settings.extraKnownMarketplaces,
          agentkit: { ...current, ...before, source: current.source }
        }
      });
    }
    return;
  }
  const marker4 = join9(paths.state, codexMigration);
  writer.writeStateJson(codexMigration, { repo: resolved(paths.repo), remote: legacy });
  if (marketplaceSettings(nativeSettings(paths, tool) ?? {}, tool, "agentkit")) {
    run(tool, ["plugin", "marketplace", "remove", "agentkit"]);
  }
  try {
    run(tool, ["plugin", "marketplace", "add", repository2]);
  } catch (error) {
    if (!marketplaceSettings(nativeSettings(paths, tool) ?? {}, tool, "agentkit")) {
      try {
        run(tool, ["plugin", "marketplace", "add", legacy]);
      } catch (restoreError) {
        throw new Error("Could not register the pinned Codex marketplace or restore its previous source. Retry the install.", { cause: restoreError });
      }
    }
    if (existsSync5(marker4))
      writer.removeFile(marker4);
    throw new Error("Could not register the pinned Codex marketplace. Retry the install.", { cause: error });
  }
  if (existsSync5(marker4))
    writer.removeFile(marker4);
}
function nativePlugin(writer, paths, tool, name, repository2, marketplace2 = name, refresh = false, preserveDisabled = refresh) {
  const settings = nativeSettings(paths, tool) ?? {};
  const states = nativePluginStates(settings, tool);
  const id = `${name}@${marketplace2}`;
  const existing = Object.keys(states).filter((key) => key.split("@")[0] === name && states[key] === true);
  if (preserveDisabled && states[id] === false && !existing.length) {
    console.log(`Keep native ${tool} plugin ${id} disabled`);
    return true;
  }
  if (existing.length > 1)
    throw new Error(`Multiple enabled ${name} plugins in ${tool}; choose one native installation`);
  const active = existing[0];
  const pinned = name === "agentkit" && marketplace2 === name && repository2 === paths.repo;
  const source = pinned ? pinnedMarketplace(paths, settings, tool) : {};
  if (source.unrelated) {
    console.log(`Keep the existing ${tool} marketplace named ${marketplace2}`);
    return !!active;
  }
  if (active && (active !== id || !source.legacy && !source.local && (pinned || !refresh))) {
    console.log(`Keep native ${tool} plugin ${active}; its marketplace owns updates`);
    return true;
  }
  if (!executable(tool)) {
    if (active && source.legacy)
      throw new Error("Restore the host CLI to finish moving the Agentkit marketplace.");
    if (active)
      return !refresh;
    console.log(`PENDING: ${tool} CLI unavailable; installing ${name} as skills only`);
    return false;
  }
  const location = pinned ? resolve5(repository2) : repository2;
  const install2 = ["plugin", tool === "codex" ? "add" : "install", id];
  if (source.legacy || source.local || active) {
    console.log(`Refresh native ${tool} plugin ${id}`);
    if (!writer.dryRun) {
      if (source.legacy)
        repointMarketplace(writer, paths, tool, location, source.legacy);
      if (active && tool === "claude") {
        if (!source.local && !source.legacy)
          run(tool, ["plugin", "marketplace", "update", marketplace2]);
        run(tool, ["plugin", "update", id, "--scope", "user"]);
      } else {
        const entry2 = marketplaceSettings(settings, tool, marketplace2);
        if (active && !source.legacy && isObject(entry2) && entry2.source_type === "git") {
          run(tool, ["plugin", "marketplace", "upgrade", marketplace2]);
        }
        run(tool, install2);
      }
    }
    return true;
  }
  console.log(`Install native ${tool} plugin ${id} from ${location}`);
  if (!writer.dryRun) {
    try {
      if (tool === "codex")
        mkdirSync3(paths.codex, { recursive: true });
      run(tool, ["plugin", "marketplace", "add", location]);
      run(tool, install2);
    } catch (error) {
      console.log(`PENDING: native ${tool} install failed (${error instanceof Error ? error.message : error}); using skills fallback`);
      return false;
    }
  }
  console.log(`PENDING: review native hook trust if prompted, then start a new ${tool} session`);
  return true;
}
function installDesloppify(writer, source) {
  if (executable("desloppify")) {
    console.log("Keep installed Desloppify CLI; upstream owns its version");
    return;
  }
  const windows = process.platform === "win32";
  const environment = join9(writer.data, "desloppify");
  const scripts = join9(environment, windows ? "Scripts" : "bin");
  const command = join9(scripts, windows ? "desloppify.exe" : "desloppify");
  const link = join9(writer.home, ".local", "bin", "desloppify");
  if (!windows && present(link) && (!isLink(link) || linkOrigin(link) !== resolve5(command))) {
    throw new Error(`Refusing to replace existing executable: ${link}`);
  }
  console.log("Install isolated Desloppify CLI from upstream HEAD; no upstream setup or hooks");
  if (writer.dryRun)
    return;
  if (existsSync5(environment) && !existsSync5(join9(environment, "pyvenv.cfg"))) {
    rmSync4(environment, { recursive: true });
  }
  if (!existsSync5(command)) {
    const python = executable("python3") ?? executable("python");
    if (!python)
      throw new Error("Desloppify requires Python to create its isolated environment");
    run(python, ["-m", "venv", environment]);
  }
  run(join9(scripts, windows ? "python.exe" : "python"), ["-m", "pip", "install", "--upgrade", `${source}[full]`]);
  run(command, ["--version"]);
  if (windows)
    console.log(`PENDING: add ${scripts} to PATH to run desloppify`);
  else if (!isLink(link)) {
    mkdirSync3(dirname3(link), { recursive: true });
    symlinkSync2(command, link);
  }
}

// .typescript-build/src/installer/release.mjs
import { existsSync as existsSync6, mkdirSync as mkdirSync4, readFileSync as readFileSync5, renameSync as renameSync4, rmSync as rmSync5, writeFileSync as writeFileSync4 } from "node:fs";
import { dirname as dirname4 } from "node:path";
var checkPeriod = 24 * 3600;
function describe(checkout2, ...args) {
  try {
    return run("git", [...checkout2, "describe", "--tags", ...args]);
  } catch {
    return void 0;
  }
}
function exactTag(repo) {
  try {
    return describe(gitCheckout(repo), "--exact-match", "HEAD");
  } catch {
    return void 0;
  }
}
function contains(checkout2, tag) {
  try {
    run("git", [...checkout2, "merge-base", "--is-ancestor", tag, "HEAD"]);
    return true;
  } catch {
    return false;
  }
}
function notify(message) {
  const title = "agentkit update available";
  if (process.platform === "darwin") {
    run("osascript", ["-e", `display notification ${JSON.stringify(message)} with title ${JSON.stringify(title)}`]);
    return true;
  }
  if (process.platform === "linux") {
    run("notify-send", [title, message]);
    return true;
  }
  return false;
}
function readMarker(path) {
  if (!existsSync6(path))
    return {};
  const data = JSON.parse(readFileSync5(path, "utf8"));
  if (!data || typeof data !== "object")
    return {};
  const record = data;
  return {
    checked: typeof record.checked === "number" ? record.checked : 0,
    message: typeof record.message === "string" ? record.message : "",
    notified: typeof record.notified === "number" ? record.notified : 0
  };
}
function checkUpdate(repo, marker4, now = Date.now() / 1e3) {
  try {
    const checkout2 = gitCheckout(repo);
    const cached = readMarker(marker4);
    if (now - (cached.checked ?? 0) < checkPeriod)
      return cached.message ?? "";
    run("git", [...checkout2, "fetch", "-q", "--tags", "origin"]);
    const current = describe(checkout2, "--exact-match", "HEAD");
    const latest = describe(checkout2, "--abbrev=0", "origin/main");
    const message = latest && current !== latest && !contains(checkout2, latest) ? `agentkit ${latest} available (running ${current ?? "an unreleased tree"}). Run: make -C ${JSON.stringify(repo)} update` : "";
    let notified = cached.notified ?? 0;
    if (message && now - notified > checkPeriod) {
      try {
        if (notify(message))
          notified = now;
      } catch {
      }
    }
    mkdirSync4(dirname4(marker4), { recursive: true });
    const temporary = `${marker4}.${process.pid}.tmp`;
    try {
      writeFileSync4(temporary, JSON.stringify({ checked: now, current: current ?? null, latest: latest ?? null, message, notified }));
      renameSync4(temporary, marker4);
    } finally {
      rmSync5(temporary, { force: true });
    }
    return message;
  } catch {
    return "";
  }
}
if (import.meta.main) {
  const [repo, marker4] = process.argv.slice(2);
  if (repo && marker4) {
    const message = checkUpdate(repo, marker4);
    if (message)
      console.log(message);
  }
}

// .typescript-build/src/installer/delivery.mjs
var nativeChannels = /* @__PURE__ */ new Set(["claude", "codex", "cursor"]);
var marketplace = "agentkit";
var corePlugin = "agentkit@agentkit";
function deliveryState(paths) {
  return join10(paths.state, "delivery.json");
}
function persisted(paths) {
  const saved = readJson(deliveryState(paths));
  const resolved2 = {};
  const preferences = {};
  const preference = saved.preference === "links" ? "links" : "native";
  if (isObject(saved.resolved)) {
    for (const tool of Object.keys(paths.tools)) {
      const mode = saved.resolved[tool];
      if (mode !== "plugin" && mode !== "links")
        continue;
      resolved2[tool] = mode;
      const setting = isObject(saved.preferences) ? saved.preferences[tool] : void 0;
      preferences[tool] = setting === "native" || setting === "links" ? setting : preference;
    }
  }
  return { preference, preferences, resolved: resolved2 };
}
function installedDeliveryTools(paths) {
  return Object.keys(persisted(paths).resolved);
}
function legacySharedSkills(paths) {
  return join10(paths.home, ".agents", "skills");
}
function origin(path) {
  try {
    return run("git", [...gitCheckout(path), "config", "--get", "remote.origin.url"]) || void 0;
  } catch {
    return void 0;
  }
}
function packageSource(path) {
  return origin(path) ?? (existsSync7(join10(path, ".agentkit-package")) ? path : void 0);
}
function cursorPath(paths) {
  return join10(paths.tools.cursor, "plugins", "local", marketplace);
}
function cursorPluginPresent(paths) {
  return existsSync7(join10(cursorPath(paths), ".cursor-plugin", "plugin.json"));
}
function ownsCursorPlugin(paths, repository2) {
  const target = cursorPath(paths);
  if (!repository2)
    return false;
  return repository2 === paths.repo && linkOrigin(target) === resolved(paths.repo) || !isLink(target) && origin(target) === repository2;
}
function cursorTag(writer, paths) {
  const pinned = exactTag(paths.repo);
  if (pinned)
    return pinned;
  try {
    const git = gitCheckout(paths.repo);
    if (!writer.dryRun)
      run("git", [...git, "fetch", "-q", "--tags", "origin"]);
    const recent = run("git", [...git, "describe", "--tags", "--abbrev=0", "origin/main"]);
    if (recent)
      console.log(`PENDING: this tree is unreleased, so the Cursor clone pins the newest tag ${recent}`);
    return recent;
  } catch {
    return void 0;
  }
}
function removeNative(writer, paths, tool, repository2) {
  if (tool === "cursor") {
    const target = cursorPath(paths);
    if (!existsSync7(target))
      return true;
    if (!ownsCursorPlugin(paths, repository2)) {
      console.log(`PENDING: ${target} is not this repository's clone; move it yourself`);
      return false;
    }
    const backup = join10(writer.backup, "cursor-plugin");
    console.log(`Move ${target} to ${backup}`);
    if (!writer.dryRun) {
      mkdirSync5(writer.backup, { mode: 448, recursive: true });
      renameSync5(target, backup);
    }
    return true;
  }
  if (tool !== "claude" && tool !== "codex")
    return false;
  const installed = enabledNativePlugins(paths, tool, marketplace);
  const ownership = agentkitMarketplaceOwnership(paths, tool);
  if (ownership === "foreign" || installed?.length && (ownership !== "owned" || !installed.includes(corePlugin)))
    return true;
  const verb = tool === "claude" ? "uninstall" : "remove";
  if (!executable(tool)) {
    if (installed?.length === 0)
      return true;
    const config = tool === "codex" ? join10(paths.codex, "config.toml") : join10(paths.claude, "settings.json");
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
function resolveDelivery(writer, paths, selected, override, refreshNative = false) {
  const saved = persisted(paths);
  const preference = override ?? saved.preference;
  const deliveryTools = new Set(selected);
  const shared = legacySharedSkills(paths);
  if (statSync6(shared, { throwIfNoEntry: false })?.isDirectory() && readdirSync5(shared).some((name) => writer.owned(join10(shared, name)))) {
    for (const tool of Object.keys(saved.resolved)) {
      if (sharedReaders.has(tool))
        deliveryTools.add(tool);
    }
  }
  const preferences = { ...saved.preferences };
  const resolved2 = { ...saved.resolved };
  const repository2 = packageSource(paths.repo);
  for (const tool of deliveryTools) {
    const wanted = selected.has(tool) ? override ?? preferences[tool] ?? preference : preferences[tool] ?? preference;
    const existingCursor = tool === "cursor" && cursorPluginPresent(paths);
    preferences[tool] = wanted;
    if (wanted === "links" || !nativeChannels.has(tool)) {
      const managed2 = resolved2[tool] === "plugin";
      const external = tool === "codex" || tool === "claude" ? enabledNativePlugins(paths, tool, marketplace)?.some((id) => !managed2 || id !== corePlugin || agentkitMarketplaceOwnership(paths, tool) !== "owned") : existingCursor && !managed2;
      if (external)
        throw new Error(`Disable the existing Agentkit plugin in ${tool} before installing linked skills.`);
      if (managed2 && !removeNative(writer, paths, tool, repository2)) {
        throw new Error(`Retry the install after removing the native Agentkit plugin from ${tool}.`);
      }
      resolved2[tool] = "links";
      continue;
    }
    if (existingCursor && !ownsCursorPlugin(paths, repository2)) {
      throw new Error("The existing Cursor Agentkit plugin is managed outside this installer.");
    }
    resolved2[tool] ??= "links";
    if (tool === "claude" || tool === "codex") {
      const manifest = tool === "codex" ? ".agents/plugins/marketplace.json" : ".claude-plugin/marketplace.json";
      const source = existsSync7(join10(paths.repo, manifest)) ? paths.repo : repository2;
      const installed = source && nativePlugin(writer, paths, tool, marketplace, source, marketplace, refreshNative && saved.resolved[tool] === "plugin");
      if (refreshNative && saved.resolved[tool] === "plugin" && !installed) {
        throw new Error(`Could not refresh the Agentkit plugin for ${tool}.`);
      }
      resolved2[tool] = installed ? "plugin" : "links";
    } else if (tool === "cursor" && repository2) {
      try {
        if (repository2 === paths.repo) {
          writer.syncLink(cursorPath(paths), paths.repo, "copy");
        } else {
          const tag = cursorTag(writer, paths);
          if (!tag) {
            throw new Error("No release tag is available for the Cursor plugin");
          }
          checkout(writer, marketplace, { repository: repository2 }, cursorPath(paths), tag);
        }
        resolved2[tool] = "plugin";
        console.log("Cursor: reload Cursor to load the agentkit plugin");
      } catch (error) {
        if (existingCursor || refreshNative && saved.resolved.cursor === "plugin")
          throw error;
        console.log(`PENDING: Cursor plugin could not be installed (${error instanceof Error ? error.message : error}); using skills fallback`);
      }
    }
  }
  const sorted = (entries) => Object.fromEntries(Object.entries(entries).sort());
  writer.writeStateJson("delivery.json", { preference, preferences: sorted(preferences), resolved: sorted(resolved2) });
  return { modes: resolved2, deliveryTools };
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
  if (existsSync7(state))
    writer.removeFile(state);
}

// .typescript-build/src/installer/host-settings.mjs
import { cpSync as cpSync2, existsSync as existsSync9, mkdirSync as mkdirSync6, readdirSync as readdirSync7, renameSync as renameSync6, statSync as statSync8, unlinkSync as unlinkSync2 } from "node:fs";
import { dirname as dirname6, join as join12 } from "node:path";

// .typescript-build/hooks/runtime/prose-instruction.mjs
function proseInstruction(rules) {
  return /^## Prose\r?\n\r?\n([^\r\n]+)/m.exec(rules)?.[1]?.trim() ?? "";
}

// .typescript-build/src/installer/subagents.mjs
import { existsSync as existsSync8, readdirSync as readdirSync6, statSync as statSync7 } from "node:fs";
import { dirname as dirname5, join as join11 } from "node:path";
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
  const tools = (field("tools") ?? "").split(",").map((tool) => tool.trim()).filter(Boolean);
  return { name, description: description2, tools, body: `${match[2].trim()}
` };
}
function renderAgent(tool, agent, codexPreferences = {}) {
  const { name, description: description2, tools, body } = agent;
  const readOnly = tools.length > 0 && tools.every((name2) => readTools.has(name2));
  const note = `${marker3}${name}.md; install replaces this file`;
  const described = [`name: ${name}`, `description: ${JSON.stringify(description2)}`];
  if (tool === "codex") {
    return [
      `# ${note}`,
      `name = ${JSON.stringify(name)}`,
      `description = ${JSON.stringify(description2)}`,
      ...codexPreferences.model ? [`model = ${JSON.stringify(codexPreferences.model)}`] : [],
      ...codexPreferences.reasoningEffort ? [`model_reasoning_effort = ${JSON.stringify(codexPreferences.reasoningEffort)}`] : [],
      `developer_instructions = ${JSON.stringify(body)}`,
      ...readOnly ? ["", "[features]", "shell_tool = false"] : [],
      ""
    ].join("\n");
  }
  const head = tool === "claude" ? [...described, ...tools.length ? [`tools: ${tools.join(", ")}`] : []] : tool === "cursor" ? [...described, ...readOnly ? ["readonly: true"] : []] : tool === "kiro-cli" || tool === "kiro-ide" ? [...described, ...tools.length ? [`tools: ${JSON.stringify(tools.map((name2) => name2.toLowerCase()))}`] : []] : [`description: ${JSON.stringify(description2)}`, "mode: subagent", ...readOnly ? ["permission:", "  edit: deny", "  bash: deny"] : []];
  return `---
${head.join("\n")}
---

<!-- ${note} -->

${body}`;
}
function kiroAgentFile(paths) {
  return join11(process.env.KIRO_AGENT_CONFIG_DIR ?? join11(paths.tools["kiro-cli"], "agents"), "agentkit.json");
}
function directories(paths) {
  return {
    claude: join11(paths.claude, "agents"),
    codex: join11(paths.codex, "agents"),
    cursor: join11(paths.tools.cursor, "agents"),
    "kiro-cli": dirname5(kiroAgentFile(paths)),
    "kiro-ide": dirname5(kiroAgentFile(paths)),
    opencode: join11(paths.config, "opencode", "agents"),
    kilo: join11(paths.config, "kilo", "agents")
  };
}
function owned(path) {
  return !isLink(path) && (statSync7(path, { throwIfNoEntry: false })?.isFile() ?? false) && readText(path).includes(marker3);
}
function syncAgents(writer, paths, selected, modes, uninstall2 = false, codexPreferences = {}) {
  const places = directories(paths);
  const root = join11(paths.repo, "agents");
  const agents = uninstall2 || !existsSync8(root) ? [] : readdirSync6(root).sort().filter((name) => name.endsWith(".md")).map((name) => parseAgent(join11(root, name)));
  const wanted = /* @__PURE__ */ new Map();
  const scans = /* @__PURE__ */ new Map();
  for (const tool of uninstall2 ? Object.keys(places) : [...selected].sort()) {
    const folder = places[tool];
    if (!folder)
      continue;
    const suffix = tool === "codex" ? ".toml" : ".md";
    scans.set(folder, suffix);
    if ((tool === "claude" || tool === "cursor") && modes[tool] === "plugin")
      continue;
    for (const agent of agents)
      wanted.set(join11(folder, agent.name + suffix), renderAgent(tool, agent, tool === "codex" ? codexPreferences : {}));
  }
  for (const [folder, suffix] of scans) {
    if (!existsSync8(folder))
      continue;
    for (const file of readdirSync6(folder).filter((name) => name.endsWith(suffix)).sort()) {
      const path = join11(folder, file);
      if (!wanted.has(path) && owned(path))
        writer.removeFile(path);
    }
  }
  for (const [path, text] of wanted) {
    if ((existsSync8(path) || isLink(path)) && !owned(path)) {
      console.log(`PENDING: ${path} is an agent you wrote; agentkit leaves it alone`);
    } else
      writer.writeText(path, text);
  }
}

// .typescript-build/src/installer/host-settings.mjs
var rulesPath = (paths) => join12(paths.repo, "instructions", "global.md");
var formerRules = (paths) => join12(paths.repo, "AGENTS.md");
var portable = (path) => path.replaceAll("\\", "/");
function instructionFiles(paths, selected) {
  const found = /* @__PURE__ */ new Map();
  if (selected.has("codex"))
    found.set(join12(paths.codex, "AGENTS.md"), readText(rulesPath(paths)));
  if (selected.has("claude"))
    found.set(join12(paths.claude, "CLAUDE.md"), "@" + portable(rulesPath(paths)).replaceAll(" ", "\\ "));
  return found;
}
function localNotes(writer, paths) {
  const old = join12(paths.repo, "AGENTS.local.md");
  const target = join12(paths.config, "agentkit", "AGENTS.local.md");
  if (!statSync8(old, { throwIfNoEntry: false })?.isFile())
    return;
  if (present(target)) {
    console.log(`PENDING: merge ${old} into ${target}, then delete ${old}`);
    return;
  }
  console.log(`Move ${old} to ${target}`);
  if (writer.dryRun)
    return;
  mkdirSync6(dirname6(target), { recursive: true });
  try {
    renameSync6(old, target);
  } catch (error) {
    if (error.code !== "EXDEV")
      throw error;
    cpSync2(old, target, { errorOnExist: true, force: false });
    unlinkSync2(old);
  }
}
function syncKiroAgent(writer, paths, remove = false) {
  const path = kiroAgentFile(paths);
  const current = "file://" + portable(rulesPath(paths));
  const former = "file://" + portable(formerRules(paths));
  if (remove) {
    if (existsSync9(path)) {
      const existing = readJson(path);
      if (existing.name === "agentkit" && Array.isArray(existing.resources) && existing.resources.some((resource) => resource === current || resource === former))
        writer.removeFile(path);
    }
    return;
  }
  if (!existsSync9(path)) {
    writer.writeJson(path, {
      name: "agentkit",
      description: "Kiro CLI agent for agentkit: shared instructions and skills",
      resources: [current, "file://.kiro/steering/**/*.md", "skill://~/.kiro/skills/*/SKILL.md"],
      tools: ["*"],
      allowedTools: [],
      includeMcpJson: true
    });
    return;
  }
  const config = readJson(path);
  if (Array.isArray(config.resources) && config.resources.includes(former)) {
    writer.writeJson(path, { ...config, resources: config.resources.map((item) => item === former ? current : item) });
  }
}
function childObject(parent, key) {
  const prior = parent[key];
  if (isObject(prior))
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
  if (!isObject(hook) || typeof hook.command !== "string")
    return false;
  const args = Array.isArray(hook.args) ? hook.args : [];
  if (args[0] === join12(paths.repo, "hooks", "runtime", "release.mjs"))
    return true;
  return args[0] === join12(paths.repo, "scripts", "install.py") && args[1] === "--check-update";
}
function syncUpdateHook(settings, paths, enabled) {
  if (settings.hooks === void 0 && !enabled)
    return;
  const hooks = childObject(settings, "hooks");
  const groups = childList(hooks.SessionStart, "SessionStart").flatMap((group) => {
    if (!isObject(group) || !Array.isArray(group.hooks))
      return [group];
    const remaining = group.hooks.filter((hook) => !updateCommand(hook, paths));
    if (remaining.length === group.hooks.length)
      return [group];
    return remaining.length ? [{ ...group, hooks: remaining }] : [];
  });
  if (enabled)
    groups.push({
      matcher: "startup",
      hooks: [{
        type: "command",
        command: process.execPath,
        args: [join12(paths.repo, "hooks", "runtime", "release.mjs"), paths.repo, join12(paths.state, "update-check.json")]
      }]
    });
  if (groups.length)
    hooks.SessionStart = groups;
  else
    delete hooks.SessionStart;
  if (!Object.keys(hooks).length)
    delete settings.hooks;
}
function managed(path, paths) {
  const full = resolved(path.replace(/^~(?=$|[/\\])/, paths.home));
  return [paths.repo, join12(paths.data, "plugins")].some((root) => within(full, resolved(root)));
}
function syncProseFile(writer, paths, file) {
  const source = rulesPath(paths);
  const prose = proseInstruction(readText(source));
  if (!prose)
    return false;
  if (present(file) && (isLink(file) || !statSync8(file).isFile() || foreignInstructions(file))) {
    console.log(`PENDING: Keeping unmanaged instructions at ${file}`);
    return false;
  }
  syncInstructions(writer, file, source, prose, "keep");
  return true;
}
function removeProseFile(writer, file, source) {
  if (!present(file))
    return true;
  if (isLink(file) || !statSync8(file).isFile())
    return false;
  const current = readText(file);
  if (source && !current.split("\n").includes(block(source, "").split("\n", 1)[0]))
    return false;
  const remaining = stripInstructions(current);
  if (remaining === void 0)
    return false;
  if (remaining)
    writer.writeText(file, remaining);
  else
    writer.removeFile(file);
  return !remaining;
}
function syncKiroProse(writer, paths, remove = false) {
  const file = join12(paths.home, ".kiro", "steering", "agentkit-prose.md");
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
  const rule = join12(profile, "steering", "agentkit-prose.md");
  const writing = join12(profile, "skills", "writing");
  if (remove) {
    removeProseFile(scoped, rule, rulesPath(paths));
    scoped.removeOwned(writing);
    return;
  }
  const source = join12(paths.repo, "skills", "writing");
  if (!existsSync9(join12(source, "SKILL.md")))
    return;
  if (present(writing) && !scoped.owned(writing)) {
    console.log(`PENDING: Keeping unmanaged writing skill at ${writing}`);
    return;
  }
  if (syncProseFile(scoped, paths, rule))
    scoped.syncLink(writing, source);
}
function syncCrew(writer, paths, roots, remove = false) {
  const config = join12(paths.tools.crew, "config.json");
  if (remove && !existsSync9(config))
    return;
  const settings = readJson(config);
  if (remove && !isObject(settings.skills))
    return;
  const crew = childObject(settings, "skills");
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
  const path = join12(root, "opencode.json");
  const proseFile = join12(root, "agentkit-prose.md");
  if (remove && !existsSync9(path)) {
    removeProseFile(writer, proseFile);
    return;
  }
  const companion = join12(root, "opencode.jsonc");
  if (!remove && existsSync9(companion) && Object.keys(readJson(companion)).some((key2) => key2 !== "$schema")) {
    throw new Error("OpenCode JSONC needs a reviewed structural edit; refusing to guess precedence");
  }
  const settings = readJson(path);
  const instructions = childList(settings.instructions, "OpenCode instructions");
  if (remove) {
    if (removeProseFile(writer, proseFile) && instructions.includes(proseFile)) {
      const remaining = instructions.filter((entry2) => entry2 !== proseFile);
      if (remaining.length)
        settings.instructions = remaining;
      else
        delete settings.instructions;
    }
    if (!("plugins" in settings) && !("plugin" in settings)) {
      writer.writeJson(path, settings);
      return;
    }
  }
  const key = opencodeKey(settings);
  const core = join12(paths.repo, "hooks", "opencode");
  const pluginRoot = join12(paths.data, "plugins");
  const entries = childList(settings[key], `OpenCode ${key}`).filter((entry2) => typeof entry2 !== "string" || entry2 !== core && !within(entry2, pluginRoot));
  if (!remove) {
    for (const [name, target] of Object.entries(upstreams)) {
      let source = target;
      if (key === "plugin" && statSync8(source, { throwIfNoEntry: false })?.isDirectory()) {
        const script = readdirSync7(source).filter((file) => file.endsWith(".mjs")).sort()[0];
        if (script)
          source = join12(source, script);
      }
      if (!entries.some((entry2) => {
        const reference = typeof entry2 === "string" ? entry2 : isObject(entry2) ? entry2.package : void 0;
        return typeof reference === "string" && reference.includes(name);
      }))
        entries.push(source);
    }
    if (key === "plugins")
      entries.push(core);
    if (syncProseFile(writer, paths, proseFile) && !instructions.includes(proseFile)) {
      settings.instructions = [...instructions, proseFile];
    }
  }
  settings[key] = entries;
  writer.writeJson(path, settings);
}
function legacyPythonLauncher(paths) {
  return join12(paths.data, "bin", process.platform === "win32" ? "python.cmd" : "python");
}

// .typescript-build/src/installer/kilo-hooks.mjs
import { lstatSync as lstatSync4 } from "node:fs";
import { join as join13 } from "node:path";
import { pathToFileURL } from "node:url";
var managedEntry = /^\/\/ Generated by the Agentkit installer\.\nexport \{ default \} from "file:[^"\n]*\/hooks\/kilo\/server\.mjs";\n$/;
function syncKiloEngineeringHooks(writer, paths, enabled) {
  const entry2 = join13(paths.config, "kilo", "plugin", "agentkit-engineering-mode.ts");
  const server = pathToFileURL(join13(paths.repo, "hooks", "kilo", "server.mjs")).href;
  const content = `// Generated by the Agentkit installer.
export { default } from ${JSON.stringify(server)};
`;
  const existing = lstatSync4(entry2, { throwIfNoEntry: false });
  if (existing && (!existing.isFile() || !managedEntry.test(readText(entry2)))) {
    if (enabled)
      console.log(`PENDING: Kilo engineering mode could not register because ${entry2} already exists`);
    return;
  }
  if (enabled)
    writer.writeText(entry2, content);
  else if (existing)
    writer.removeFile(entry2);
}

// .typescript-build/src/installer/kiro-hooks.mjs
import { join as join14 } from "node:path";
var events = { startup: "SessionStart", prompt: "UserPromptSubmit", compact: "PostCompact" };
var description = "Agentkit engineering mode (managed by Agentkit)";
function syncKiroHooks(writer, paths, enabled) {
  const file = join14(paths.home, ".kiro", "hooks", "agentkit-engineering-mode.json");
  if (present(file)) {
    let saved;
    try {
      saved = isLink(file) ? void 0 : readJson(file);
    } catch (error) {
      if (enabled)
        throw error;
      return;
    }
    const owned2 = saved?.version === "v1" && Array.isArray(saved.hooks) && saved.hooks.length > 0 && saved.hooks.every((hook) => isObject(hook) && hook.description === description);
    if (!owned2) {
      if (enabled)
        throw new Error(`Refusing to replace an unmanaged Kiro hook file: ${file}`);
      return;
    }
    if (!enabled)
      writer.removeFile(file);
  }
  if (!enabled)
    return;
  const command = commandLine([process.execPath, join14(paths.repo, "hooks", "engineering", "kiro-mode.mjs")]);
  writer.writeJson(file, {
    version: "v1",
    hooks: Object.entries(events).map(([name, trigger]) => ({
      name: `agentkit-engineering-mode-${name}`,
      description,
      trigger,
      action: { type: "command", command },
      timeout: 5
    }))
  });
}

// .typescript-build/src/installer/schedule.mjs
import { createHash as createHash3 } from "node:crypto";
import { existsSync as existsSync10 } from "node:fs";
import { delimiter as delimiter2, dirname as dirname7, join as join15, resolve as resolve6 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual3 } from "node:util";
var vaultJob = {
  label: "io.github.vladbutacu.agentkit.vault-dream",
  unit: "agentkit-vault-dream",
  task: "agentkit vault dream",
  description: "agentkit vault dream",
  log: "dream-scheduler.log",
  replaceWindowsTask: true
};
var featureScripts = (paths) => join15(paths.repo, "features", "obsidian", "scripts");
function availableRunners(paths) {
  const binaries = readJson(join15(featureScripts(paths), "runner-binaries.json"));
  return Object.fromEntries(Object.entries(binaries).flatMap(([name, binary]) => {
    const path = typeof binary === "string" ? executable(binary) : void 0;
    return path ? [[name, path]] : [];
  }));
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
  const first = typeof config.executable === "string" ? [dirname7(config.executable)] : [];
  return [.../* @__PURE__ */ new Set([...first, ...(process.env.PATH ?? "").split(delimiter2)])].join(delimiter2);
}
function labelPath(paths, job) {
  return join15(paths.home, "Library", "LaunchAgents", `${job.label}.plist`);
}
function guiSession() {
  return `gui/${process.getuid?.() ?? 0}`;
}
function scheduleFiles(paths, platform, job) {
  if (platform === "darwin")
    return [labelPath(paths, job)];
  if (platform === "win32")
    return [];
  const units = join15(paths.config, "systemd", "user");
  return ["service", "timer"].map((suffix) => join15(units, `${job.unit}.${suffix}`));
}
function register(files, paths, schedule, command, job = vaultJob) {
  const { platform, time, config, program } = schedule;
  const environment = schedule.environment ?? { PATH: searchPath(config) };
  if (platform === "darwin") {
    const [hour, minute] = time.split(":").map(Number);
    const path = labelPath(paths, job);
    const logs = join15(paths.state, job.log);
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
    const units = join15(paths.config, "systemd", "user");
    const quote = (value) => JSON.stringify(value.replaceAll("%", "%%"));
    const launch = program.map((part) => quote(part.replaceAll("$", () => "$$"))).join(" ");
    const variables = Object.entries(environment).map(([name, value]) => `Environment=${quote(`${name}=${value}`)}
`).join("");
    files.writeText(join15(units, `${job.unit}.service`), `[Unit]
Description=${job.description}

[Service]
Type=oneshot
` + variables + `ExecStart=${launch}
`);
    const frequency = job === vaultJob ? "Nightly" : "Daily";
    files.writeText(join15(units, `${job.unit}.timer`), `[Unit]
Description=${frequency} ${job.description}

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
function unregisterCommand(platform, job) {
  if (platform === "darwin")
    return ["launchctl", ["bootout", `${guiSession()}/${job.label}`]];
  if (platform === "win32")
    return ["schtasks", ["/Delete", "/F", "/TN", job.task]];
  return ["systemctl", ["--user", "disable", "--now", `${job.unit}.timer`]];
}
function unregister(files, paths, platform, command, job = vaultJob) {
  const ignoreMissing = (program, args) => {
    try {
      command(program, args);
    } catch {
    }
  };
  ignoreMissing(...unregisterCommand(platform, job));
  removeScheduleFiles(files, paths, platform, job);
  if (platform !== "darwin" && platform !== "win32")
    ignoreMissing("systemctl", ["--user", "daemon-reload"]);
}
function syncVaultSchedule(files, paths, dream, platform = process.platform, command = run) {
  const recordPath = join15(paths.state, "dream-schedule.json");
  const previous = readJson(recordPath);
  const runner = join15(paths.state, "dream-runner.json");
  let wanted;
  if (dream.runner !== "none") {
    const time = dream.time;
    if (!time || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))
      throw new Error("Dream time must be HH:MM.");
    wanted = {
      platform,
      time,
      config: runnerConfig(dream, paths, platform),
      program: [process.execPath, join15(featureScripts(paths), "vault-dream.mjs"), "run", "--config", runner]
    };
  }
  const previousPlatform = previous.platform;
  if (isDeepStrictEqual3(previous, wanted ?? {}) && (wanted || !existsSync10(runner)))
    return;
  if (files.dryRun) {
    console.log(`Schedule the vault dream: ${wanted ? JSON.stringify(wanted) : "none"}`);
    return;
  }
  if (typeof previousPlatform === "string")
    unregister(files, paths, previousPlatform, command);
  if (existsSync10(recordPath))
    files.removeFile(recordPath);
  if (!wanted) {
    if (existsSync10(runner))
      files.removeFile(runner);
    return;
  }
  files.writeStateJson("dream-runner.json", wanted.config);
  try {
    register(files, paths, wanted, command);
  } catch (error) {
    unregister(files, paths, wanted.platform, command);
    files.removeFile(runner);
    throw error;
  }
  files.writeStateJson("dream-schedule.json", wanted);
  console.log(`Scheduled the vault dream daily at ${wanted.time} with ${dream.runner}`);
}
var updateRecord = "update-schedule.json";
function updateScheduleEnabled(paths) {
  const current = readJson(join15(paths.state, updateRecord));
  return current.enabled === true && current.repo === resolved(paths.repo);
}
function updateJob(paths) {
  const id = createHash3("sha256").update(paths.state).digest("hex").slice(0, 16);
  return {
    label: `io.github.vladbutacu.agentkit.update.${id}`,
    unit: `agentkit-update-${id}`,
    task: `agentkit update ${id}`,
    description: "Agentkit release update",
    log: "update-scheduler.log",
    replaceWindowsTask: false
  };
}
function absentUpdateJob(platform, command, job) {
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
function unregisterUpdate(files, paths, platform, command, job) {
  try {
    command(...unregisterCommand(platform, job));
  } catch (error) {
    if (!absentUpdateJob(platform, command, job))
      throw error;
  }
  removeScheduleFiles(files, paths, platform, job);
  if (platform !== "darwin" && platform !== "win32")
    command("systemctl", ["--user", "daemon-reload"]);
}
function archiveLauncher(repo, state) {
  const entry2 = (root) => join15(root, "hooks", "runtime", "install.mjs");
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
    "      realpathSync(previous) !== previous ||",
    '      createHash("sha256").update(readFileSync(previous)).digest("hex") !== JSON.parse(readFileSync(journal, "utf8")).installer) {',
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
  const recordPath = join15(paths.state, updateRecord);
  const previous = readJson(recordPath);
  const repo = resolved(paths.repo);
  if (!enabled && previous.repo !== repo)
    return;
  if (present(recordPath) && previous.repo !== repo) {
    throw new Error("Automatic updates are already configured for another Agentkit installation.");
  }
  const job = updateJob(paths);
  const preload = join15(paths.state, "update-environment.cjs");
  const launcher = join15(paths.state, "update-launcher.cjs");
  const entry2 = join15(repo, "hooks", "runtime", "install.mjs");
  const archive2 = enabled && isArchiveInstall(repo);
  if (archive2 && (within(resolved(paths.state), repo) || within(resolved(paths.state), archiveBackup(repo)))) {
    throw new Error("Agentkit archive update state must be outside the installation");
  }
  const candidate = executable("node");
  const node = candidate && resolved(candidate) === resolved(process.execPath) ? candidate : process.execPath;
  const kiroAgents = process.env.KIRO_AGENT_CONFIG_DIR;
  const environment = {
    PATH: searchPath({ executable: node }),
    CODEX_HOME: paths.codex,
    CLAUDE_CONFIG_DIR: paths.claude,
    XDG_CONFIG_HOME: paths.config,
    XDG_STATE_HOME: dirname7(paths.state),
    XDG_DATA_HOME: dirname7(paths.data),
    ...paths.kiroCliProfile ? { KIRO_HOME: paths.kiroCliProfile } : {},
    ...kiroAgents !== void 0 ? { KIRO_AGENT_CONFIG_DIR: resolve6(kiroAgents) } : {}
  };
  const target = archive2 ? [launcher] : [entry2, "--run-auto-update"];
  const program = platform === "win32" ? [node, "--require", preload, ...target] : [node, ...target];
  const wanted = { repo, enabled: true, platform, time: "04:00", config: {}, environment, program };
  if (enabled && isDeepStrictEqual3(previous, wanted))
    return;
  if (files.dryRun) {
    console.log(enabled ? "Schedule daily Agentkit updates at 04:00." : "Disable scheduled Agentkit updates.");
    return;
  }
  const previousConfig = previous.environment;
  if (previous.repo === repo && typeof previous.platform === "string") {
    const oldPaths = previousConfig && typeof previousConfig === "object" && "XDG_CONFIG_HOME" in previousConfig && typeof previousConfig.XDG_CONFIG_HOME === "string" ? { ...paths, config: previousConfig.XDG_CONFIG_HOME } : paths;
    files.writeStateJson(updateRecord, { ...previous, enabled: false });
    unregisterUpdate(files, oldPaths, previous.platform, command, job);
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
  try {
    register(files, paths, wanted, command, job);
  } catch (error) {
    if (platform === "win32")
      files.removeFile(preload);
    else if (platform === "darwin")
      removeScheduleFiles(files, paths, platform, job);
    else
      unregister(files, paths, platform, command, job);
    if (archive2)
      files.removeFile(launcher);
    throw error;
  }
  files.writeStateJson(updateRecord, wanted);
  console.log("Scheduled daily Agentkit updates at 04:00.");
}

// .typescript-build/src/installer/update.mjs
import { spawnSync as spawnSync2 } from "node:child_process";
import { createHash as createHash4 } from "node:crypto";
import { existsSync as existsSync11, mkdirSync as mkdirSync7, mkdtempSync as mkdtempSync4, readdirSync as readdirSync8, readFileSync as readFileSync6, realpathSync as realpathSync4, renameSync as renameSync7, rmdirSync, rmSync as rmSync6, unlinkSync as unlinkSync3, writeFileSync as writeFileSync5 } from "node:fs";
import { tmpdir as tmpdir2 } from "node:os";
import { basename as basename3, dirname as dirname8, join as join16 } from "node:path";
var entry = "hooks/runtime/install.mjs";
function version(value) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
  if (!match)
    return void 0;
  const parsed = [Number(match[1]), Number(match[2]), Number(match[3])];
  return parsed.every(Number.isSafeInteger) ? parsed : void 0;
}
function compareVersions(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}
function supportsNode(required) {
  const target = version(required);
  const current = version(process.versions.node);
  return !!target && !!current && current[0] === target[0] && compareVersions(current, target) >= 0;
}
function tagFile(checkout2, tag, file) {
  try {
    return run("git", [...checkout2, "show", `${tag}:${file}`]);
  } catch {
    return void 0;
  }
}
function checkAutomaticInstaller(tag, installer, required) {
  const stage = mkdtempSync4(join16(realpathSync4(tmpdir2()), "agentkit-upgrade-check-"));
  try {
    const stagedEntry = join16(stage, entry);
    mkdirSync7(dirname8(stagedEntry), { recursive: true });
    writeFileSync5(stagedEntry, installer);
    writeFileSync5(join16(stage, ".node-version"), required + "\n");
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
  } finally {
    rmSync6(stage, { recursive: true, force: true });
  }
}
function installRelease(repo, git, tag, commit, options2, lock) {
  const installer = tagFile(git, commit, entry);
  const native = installer !== void 0;
  const canRefresh = /"refresh-native"\s*:/.test(installer ?? "");
  if (installer !== void 0) {
    const required = tagFile(git, commit, ".node-version");
    if (!required || !version(required))
      throw new Error(`Missing or invalid Node.js requirement for ${tag}`);
    if (!supportsNode(required))
      throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
    if (options2.automatic)
      checkAutomaticInstaller(tag, installer, required);
  } else if (options2.automatic) {
    throw new Error(`${tag} does not include the Node.js installer`);
  }
  if (options2.automatic)
    requireCleanCheckout(git);
  run("git", [...git, "checkout", "--no-overwrite-ignore", "--detach", commit]);
  const args = native && lock ? ["--import", lock.preload] : [];
  args.push(join16(repo, native ? entry : "install.sh"));
  if (native && options2.tools?.length)
    args.push("--tools", options2.tools.join(","));
  if (options2.automatic || canRefresh)
    args.push("--refresh-native");
  const result = spawnSync2(native ? process.execPath : "sh", args, {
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
  const git = gitCheckout(repo);
  requireCleanCheckout(git);
  const tags = run("git", [...git, "tag", "--points-at", "HEAD"]);
  if (!/^v\d+\.\d+\.\d+$/m.test(tags)) {
    throw new Error("Automatic updates require a checkout pinned to a stable Agentkit release tag");
  }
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
function onMain(git, commit) {
  try {
    run("git", [...git, "merge-base", "--is-ancestor", commit, "refs/remotes/origin/main"]);
    return true;
  } catch {
    return false;
  }
}
function automaticUpdate(repo, git, state, options2, lock) {
  const head = run("git", [...git, "rev-parse", "HEAD"]);
  const releases2 = publishedReleases(git);
  const current = releases2.find(({ commit }) => commit === head);
  if (!current)
    throw new Error("Automatic updates require a checkout pinned to a published Agentkit release");
  const latest = releases2.find(({ commit }) => onMain(git, commit));
  if (!latest)
    throw new Error("No published Agentkit release found on origin/main");
  const pending = join16(state, `pending-update-${createHash4("sha256").update(git[1] ?? repo).digest("hex")}`);
  const failed = existsSync11(pending) && readFileSync6(pending, "utf8") === head;
  const newer2 = compareVersions(latest.version, current.version) > 0;
  if (!newer2 && !failed)
    return 0;
  const target = newer2 ? latest : current;
  writeFileSync5(pending, target.commit, { mode: 384 });
  const status = installRelease(repo, git, target.tag, target.commit, options2, lock);
  if (status === 0)
    rmSync6(pending, { force: true });
  return status;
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
function updateLock(state) {
  mkdirSync7(state, { recursive: true });
  const lock = join16(state, "update.lock");
  const candidate = mkdtempSync4(join16(state, ".update-lock-"));
  const nonce = basename3(candidate);
  const owner = `${process.pid}-${nonce}`;
  try {
    writeFileSync5(join16(candidate, owner), "");
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        renameSync7(candidate, lock);
        return {
          release: () => {
            unlinkSync3(join16(lock, owner));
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
        rmSync6(join16(lock, marker4), { force: true });
      removeEmptyLock(lock);
    }
    return void 0;
  } finally {
    rmSync6(candidate, { recursive: true, force: true });
  }
}
async function update(repo, options2 = {}) {
  const { automatic, state, tools } = options2;
  if (automatic && (!state || !tools?.length))
    throw new Error("Automatic updates require saved Agentkit host selections");
  const lock = state ? updateLock(state) : void 0;
  if (state && !lock) {
    console.log("An Agentkit update is already running");
    return 0;
  }
  try {
    if (options2.archive || isArchiveInstall(repo)) {
      if (!state || !lock)
        throw new Error("Agentkit archive updates require installer state");
      return await updateArchive(repo, state, {
        validate(folder, tag2) {
          const required = readFileSync6(join16(folder, ".node-version"), "utf8").trim();
          if (!supportsNode(required))
            throw new Error(`${tag2} requires Node.js ${required} or a newer release in the same major version`);
          checkAutomaticInstaller(tag2, readFileSync6(join16(folder, entry), "utf8"), required);
        },
        refresh() {
          const args = ["--import", lock.preload, join16(repo, entry), "--refresh-native"];
          if (tools?.length)
            args.push("--tools", tools.join(","));
          const result = spawnSync2(process.execPath, args, {
            cwd: repo,
            stdio: automatic ? ["ignore", "inherit", "inherit"] : "inherit",
            windowsHide: true
          });
          if (result.error)
            throw result.error;
          return result.status ?? 1;
        }
      });
    }
    const git = gitCheckout(repo);
    if (automatic)
      requireCleanCheckout(git);
    run("git", [...git, "fetch", "--tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
    if (automatic && state && lock)
      return automaticUpdate(repo, git, state, options2, lock);
    const tag = run("git", [...git, "describe", "--tags", "--abbrev=0", "origin/main"]);
    return installRelease(repo, git, tag, tag, options2, lock);
  } finally {
    lock?.release();
  }
}

// .typescript-build/src/installer/subagent-preferences.mjs
import { join as join17 } from "node:path";
var standardCodexEfforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
function selectedCodexSubagentPreferences(files, requested) {
  const saved = readJson(join17(files.state, "subagent-preferences.json"));
  const model = requested?.model === void 0 ? saved.model : requested.model === "inherit" ? null : requested.model;
  const reasoningEffort = requested?.reasoningEffort === void 0 ? saved.reasoningEffort : requested.reasoningEffort === "inherit" ? null : requested.reasoningEffort;
  if (model !== void 0 && model !== null && typeof model !== "string")
    throw new Error("Invalid saved Codex model id");
  if (reasoningEffort !== void 0 && reasoningEffort !== null && typeof reasoningEffort !== "string") {
    throw new Error("Invalid saved Codex reasoning effort");
  }
  return validateCodexSubagentPreferences({
    model,
    reasoningEffort
  }, []);
}
function validateRequestedCodexSubagentPreferences(requested) {
  const model = requested.model === void 0 || requested.model === "inherit" ? null : requested.model;
  const reasoningEffort = requested.reasoningEffort === void 0 || requested.reasoningEffort === "inherit" ? null : requested.reasoningEffort;
  validateCodexSubagentPreferences({ model, reasoningEffort }, []);
}
function saveCodexSubagentPreferences(files, preferences) {
  files.writeStateJson("subagent-preferences.json", {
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
  if (!standardCodexEfforts.includes(value) || model && !model.efforts.includes(value)) {
    throw new Error(`Unsupported reasoning effort: ${value}`);
  }
  return value;
}
function validateCodexSubagentPreferences(preferences, models) {
  const modelId = preferences.model == null ? null : validateCodexModelId(preferences.model);
  const model = modelId === null ? void 0 : models.find((entry2) => entry2.id === modelId);
  const reasoningEffort = preferences.reasoningEffort == null ? null : validateCodexEffort(preferences.reasoningEffort, model);
  return { model: modelId, reasoningEffort };
}

// .typescript-build/src/installer/vault-wiring.mjs
import { existsSync as existsSync12, globSync } from "node:fs";
import { join as join18 } from "node:path";
import { isDeepStrictEqual as isDeepStrictEqual4 } from "node:util";
function removeVaultHooks(files, paths) {
  const legacy = join18(paths.data, "hooks");
  const scripts = ["features", "plugins"].map((root) => join18(paths.repo, root, "obsidian", "scripts", "vault_hook.py"));
  const markers = [legacy, ...scripts].map((path) => JSON.stringify(path).slice(1, -1));
  const isOurs = (entry2) => {
    const value = JSON.stringify(entry2);
    return markers.some((marker4) => value.includes(marker4));
  };
  const withoutOurs = (hooks) => {
    if (hooks === void 0)
      return {};
    if (!isObject(hooks))
      throw new Error("Expected a hook event map.");
    return Object.fromEntries(Object.entries(hooks).flatMap(([event, entries]) => {
      if (!Array.isArray(entries))
        throw new Error(`Expected hook entries for ${event}.`);
      const kept = [];
      for (const entry2 of entries) {
        if (!isOurs(entry2))
          kept.push(entry2);
        else if (isObject(entry2) && Array.isArray(entry2.hooks)) {
          const retained = entry2.hooks.filter((hook) => !isOurs(hook));
          if (retained.length)
            kept.push({ ...entry2, hooks: retained });
        }
      }
      return kept.length || !entries.length ? [[event, kept]] : [];
    }));
  };
  const claude = join18(paths.claude, "settings.json");
  if (existsSync12(claude)) {
    const settings = readJson(claude);
    const hooks = withoutOurs(settings.hooks);
    delete settings.hooks;
    if (Object.keys(hooks).length)
      settings.hooks = hooks;
    files.writeJson(claude, settings);
  }
  for (const [file, base] of [[join18(paths.codex, "hooks.json"), []], [join18(paths.tools.cursor, "hooks.json"), ["version"]]]) {
    if (!existsSync12(file))
      continue;
    const data = readJson(file);
    const hooks = withoutOurs(data.hooks);
    if (isDeepStrictEqual4(data.hooks ?? {}, hooks))
      continue;
    data.hooks = hooks;
    if (!Object.keys(hooks).length && Object.keys(data).every((key) => key === "hooks" || base.some((allowed) => allowed === key))) {
      files.removeFile(file);
    } else
      files.writeJson(file, data);
  }
  if (existsSync12(legacy)) {
    for (const file of globSync("vault-*.*", { cwd: legacy }))
      files.removeFile(join18(legacy, file));
  }
  const crew = join18(paths.tools.crew, "config.json");
  if (existsSync12(crew)) {
    const settings = readJson(crew);
    if (settings.agent !== void 0 && !isObject(settings.agent))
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
  const spec = join18(process.env.KIRO_AGENT_CONFIG_DIR ?? join18(paths.tools["kiro-cli"], "agents"), "agentkit.json");
  if (existsSync12(spec)) {
    const agent = readJson(spec);
    if (agent.name !== "agentkit" || !isObject(agent.hooks))
      return;
    const hooks = withoutOurs(agent.hooks);
    if (isDeepStrictEqual4(agent.hooks, hooks))
      return;
    if (Object.keys(hooks).length)
      agent.hooks = hooks;
    else
      delete agent.hooks;
    files.writeJson(spec, agent);
  }
}

// .typescript-build/src/installer/wizard.mjs
import { existsSync as existsSync13 } from "node:fs";
import { join as join20 } from "node:path";

// .typescript-build/src/installer/codex-models.mjs
import { spawn } from "node:child_process";
import { mkdtempSync as mkdtempSync5, rmSync as rmSync7 } from "node:fs";
import { tmpdir as tmpdir3 } from "node:os";
import { join as join19 } from "node:path";
var timeoutMs = 3e3;
var maxOutputChars = 2 * 1024 * 1024;
function readModels(value) {
  if (!isObject(value) || !isObject(value.result) || !Array.isArray(value.result.data))
    return [];
  return value.result.data.slice(0, 100).flatMap((entry2) => {
    if (!isObject(entry2) || typeof entry2.id !== "string" || typeof entry2.model !== "string" || entry2.id !== entry2.model || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(entry2.id) || entry2.hidden !== false || !Array.isArray(entry2.supportedReasoningEfforts))
      return [];
    const efforts = entry2.supportedReasoningEfforts.flatMap((effort) => {
      if (!isObject(effort) || typeof effort.reasoningEffort !== "string" || !standardCodexEfforts.includes(effort.reasoningEffort))
        return [];
      return [effort.reasoningEffort];
    });
    if (!efforts.length)
      return [];
    const label = typeof entry2.displayName === "string" && entry2.displayName.length > 0 && entry2.displayName.length <= 200 ? entry2.displayName : entry2.id;
    return [{ id: entry2.id, label, efforts: [...new Set(efforts)] }];
  });
}
function listCodexModels() {
  const isolatedHome = mkdtempSync5(join19(tmpdir3(), "agentkit-codex-models-"));
  return new Promise((resolve7) => {
    let output = "";
    let receivedChars = 0;
    let requestedModels = false;
    let settled = false;
    let result;
    let timer;
    let forceTimer;
    const child = spawn("codex", ["app-server"], {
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
    child.on("close", () => {
      if (settled)
        return;
      settled = true;
      clearTimeout(timer);
      if (forceTimer)
        clearTimeout(forceTimer);
      try {
        rmSync7(isolatedHome, { recursive: true, force: true });
      } catch {
      }
      resolve7(result ?? []);
    });
    child.stdin.on("error", () => finish([]));
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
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
        if (!isObject(message))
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
    const tools = Object.keys(paths.tools);
    return ask("tools", "Which tools should Agentkit set up? Choose the detected tools or enter another supported tool.", tools.map((tool) => option(tool, `${tool}${detected.has(tool) ? " (detected)" : ""}`)), "--tools", true, true);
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
    if (unasked.length) {
      return ask("plugins", "Which optional plugins and features should agentkit install?", unasked.map((name) => option(name, manifest[name]?.description ?? "")), "--plugins", false, true);
    }
  }
  flags.push("--tools", answers.tools, "--delivery", answers.delivery);
  if (answers.autoUpdate == null) {
    const savedUpdate = readJson(join20(paths.state, "update-schedule.json"));
    if (savedUpdate.repo === resolved(paths.repo) && typeof savedUpdate.enabled === "boolean") {
      flags.push(savedUpdate.enabled ? "--auto-update" : "--no-auto-update");
    } else if (existsSync13(join20(paths.state, "delivery.json"))) {
      flags.push("--no-auto-update");
    } else
      return ask("auto_update", "Should Agentkit install release updates automatically each day?", [option("automatic", "install daily release updates"), option("manual", "update manually")], "--update-mode");
  } else
    flags.push(answers.autoUpdate ? "--auto-update" : "--no-auto-update");
  if (selected.has("obsidian") && (answers.dream || !existsSync13(join20(paths.state, "dream.json")))) {
    const step = dreamSteps(answers.dream ?? {}, available);
    if (!Array.isArray(step))
      return step;
    flags.push(...step);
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
    const answer = answers.codexSubagents ?? {};
    const savedPreferences = readJson(join20(paths.state, "subagent-preferences.json"));
    const modelAnswer = answer.model ?? (Object.hasOwn(savedPreferences, "model") ? savedPreferences.model === null ? "inherit" : savedPreferences.model : void 0);
    const effortAnswer = answer.reasoningEffort ?? (Object.hasOwn(savedPreferences, "reasoningEffort") ? savedPreferences.reasoningEffort === null ? "inherit" : savedPreferences.reasoningEffort : void 0);
    if (modelAnswer === void 0) {
      return ask("subagent_model", "Which model should Agentkit's Codex subagents use? Choose inherit or a model id.", [option("inherit", "inherit the parent model"), ...models.map((model2) => option(model2.id, model2.label))], "--codex-subagent-model", true);
    }
    if (typeof modelAnswer !== "string")
      throw new Error("Invalid saved Codex model id");
    if (effortAnswer !== void 0 && typeof effortAnswer !== "string")
      throw new Error("Invalid saved Codex reasoning effort");
    const modelId = modelAnswer === "inherit" ? null : modelAnswer;
    const model = models.find((entry2) => entry2.id === modelId);
    validateCodexSubagentPreferences({ model: modelId, reasoningEffort: null }, models);
    const savedEffortIsUnsupported = answer.reasoningEffort === void 0 && effortAnswer !== void 0 && effortAnswer !== "inherit" && model !== void 0 && modelAnswer !== (savedPreferences.model ?? "inherit") && !model.efforts.includes(effortAnswer);
    if (effortAnswer === void 0 || savedEffortIsUnsupported) {
      const efforts = model?.efforts ?? [...standardCodexEfforts];
      return ask("subagent_effort", "Which reasoning effort should Agentkit's Codex subagents use?", [option("inherit", "inherit reasoning effort from the parent"), ...efforts.map((effort) => option(effort, effort))], "--codex-subagent-effort");
    }
    const rawEffort = effortAnswer === "inherit" ? null : effortAnswer;
    const preferences = validateCodexSubagentPreferences({ model: modelId, reasoningEffort: rawEffort }, models);
    flags.push(...codexSubagentFlags(preferences));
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
async function install(paths, writer, selected, answers) {
  if (!selected.size) {
    console.log("No supported tool found, so there is nothing to install. Choose tools with --tools.");
    return;
  }
  console.log(`Installing for: ${[...selected].sort().join(", ")}`);
  const skipped = Object.keys(paths.tools).filter((tool) => !selected.has(tool)).sort();
  if (skipped.length)
    console.log(`Skipping, not installed or not chosen: ${skipped.join(", ")}`);
  if (existsSync14(join21(paths.repo, ".git")) && !exactTag(paths.repo)) {
    console.log("WARNING: this tree is not at a release tag; run 'make update' to pin one before wiring skills into your tools");
  }
  const manifest = loadManifest(paths);
  const instructions = instructionFiles(paths, selected);
  const tty = process.stdin.isTTY && !writer.dryRun ? createInterface({ input: process.stdin, output: process.stdout }) : void 0;
  const prompt = tty ? (question) => tty.question(question) : void 0;
  const choices = await (async () => {
    try {
      const plugins = await selectPlugins(manifest, answers.plugins, writer, prompt, answers.refreshNative && !prompt);
      const modes2 = await chooseInstructionModes([...instructions.keys()], answers.mode, writer, prompt);
      const dream = plugins.has("obsidian") ? await chooseDream(answers.dream, availableRunners(paths), writer, prompt) : { runner: "none" };
      return { plugins, modes: modes2, dream };
    } finally {
      tty?.close();
    }
  })();
  const active = Object.entries(manifest).filter(([name]) => choices.plugins.has(name));
  localNotes(writer, paths);
  const sources = {};
  const features = {};
  const allPluginSkills = {};
  const upstreams = {};
  for (const [name, item] of active) {
    if (item.feature)
      Object.assign(features, skills(join21(paths.repo, item.feature)));
    if (item.skills || item.opencode || item.cli) {
      const source = checkout(writer, name, item);
      sources[name] = source;
      if (item.skills)
        Object.assign(allPluginSkills, skills(join21(source, item.skills)));
      if (item.opencode)
        upstreams[name] = join21(source, item.opencode);
    }
  }
  const own = { ...skills(join21(paths.repo, "skills")), ...features };
  const { modes, deliveryTools } = resolveDelivery(writer, paths, selected, answers.delivery, answers.refreshNative);
  const legacy = legacyPythonLauncher(paths);
  if (selected.has("claude")) {
    const config = join21(paths.claude, "settings.json");
    const settings = readJson(config);
    if (!answers.refreshNative && isObject(settings.skillOverrides)) {
      for (const skill of Object.keys(own))
        delete settings.skillOverrides[skill];
    }
    syncUpdateHook(settings, paths, existsSync14(join21(paths.repo, ".git")));
    syncHooks(settings, "claude", modes.claude === "links", paths.repo, legacy);
    writer.writeJson(config, settings);
  }
  if (deliveryTools.has("codex"))
    syncCodexHooks(writer, paths, modes.codex === "links", legacy);
  for (const [path, body] of instructions) {
    syncInstructions(writer, path, rulesPath(paths), body, choices.modes.get(path) ?? "keep", formerRules(paths));
  }
  for (const tool of ["codex", "claude"]) {
    if (!deliveryTools.has(tool))
      continue;
    const fallback = {};
    for (const [name, item] of active) {
      if (item.marketplace && item.repository && !nativePlugin(writer, paths, tool, name, item.repository, item.marketplace, false, answers.refreshNative)) {
        const source = sources[name];
        if (item.skills && source)
          Object.assign(fallback, skills(join21(source, item.skills)));
      }
    }
    const base = modes[tool] === "plugin" ? features : own;
    writer.syncLinks(join21(paths.tools[tool], "skills"), { ...base, ...fallback });
  }
  if (deliveryTools.has("cursor")) {
    writer.syncLinks(join21(paths.tools.cursor, "skills"), { ...allPluginSkills, ...modes.cursor === "plugin" ? features : own });
    syncCursorHooks(writer, paths, modes.cursor === "links");
    syncCursorDashboard(writer, paths, true);
  }
  if (deliveryTools.has("kilo")) {
    writer.syncLinks(join21(paths.tools.kilo, "skills"), { ...own, ...allPluginSkills });
    syncKiloEngineeringHooks(writer, paths, true);
  }
  if (selected.has("kiro-ide") || selected.has("kiro-cli")) {
    writer.syncLinks(join21(paths.tools["kiro-cli"], "skills"), { ...own, ...allPluginSkills });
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
    const roots = [join21(paths.repo, "skills")];
    for (const [name, item] of active) {
      if (item.feature)
        roots.push(join21(paths.repo, item.feature));
      const source = sources[name];
      if (item.skills && source)
        roots.push(join21(source, item.skills));
    }
    syncCrew(writer, paths, roots);
  }
  if (deliveryTools.has("opencode")) {
    writer.syncLinks(join21(paths.tools.opencode, "skills"), { ...own, ...allPluginSkills });
    syncOpenCode(writer, paths, upstreams);
  }
  writer.syncLinks(legacySharedSkills(paths), {});
  for (const [name, item] of active) {
    const source = sources[name];
    if (item.cli && source)
      installDesloppify(writer, source);
  }
  const codexPreferences = answers.codexSubagents ?? (deliveryTools.has("codex") ? selectedCodexSubagentPreferences(writer, void 0) : {});
  syncAgents(writer, paths, deliveryTools, modes, false, codexPreferences);
  if (answers.codexSubagents)
    saveCodexSubagentPreferences(writer, answers.codexSubagents);
  removeVaultHooks(writer, paths);
  syncVaultSchedule(writer, paths, choices.dream);
  if (answers.autoUpdate)
    syncUpdateSchedule(writer, paths, true);
  for (const retired of [legacy, join21(paths.state, "update-check.json")]) {
    if (present(retired))
      writer.removeFile(retired);
  }
}
function uninstall(paths, writer) {
  syncUpdateSchedule(writer, paths, false);
  cleanDelivery(writer, paths);
  const roots = [legacySharedSkills(paths), ...["claude", "kiro-cli", "cursor", "kilo", "codex", "opencode"].map((tool) => join21(paths.tools[tool], "skills"))];
  for (const root of roots) {
    if (!statSync9(root, { throwIfNoEntry: false })?.isDirectory())
      continue;
    for (const name of readdirSync9(root).sort())
      writer.removeOwned(join21(root, name));
  }
  removeInstructions(writer, join21(paths.codex, "AGENTS.md"), formerRules(paths));
  removeInstructions(writer, join21(paths.claude, "CLAUDE.md"), formerRules(paths));
  syncKiroProse(writer, paths, true);
  syncKiroCliProfileProse(writer, paths, true);
  const legacy = legacyPythonLauncher(paths);
  syncCodexHooks(writer, paths, false, legacy);
  syncCursorHooks(writer, paths, false);
  syncCursorDashboard(writer, paths, false);
  syncKiloEngineeringHooks(writer, paths, false);
  syncKiroHooks(writer, paths, false);
  const config = join21(paths.claude, "settings.json");
  if (existsSync14(config)) {
    const settings = readJson(config);
    syncUpdateHook(settings, paths, false);
    syncHooks(settings, "claude", false, paths.repo, legacy);
    writer.writeJson(config, settings);
  }
  syncCrew(writer, paths, [], true);
  syncOpenCode(writer, paths, {}, true);
  syncAgents(writer, paths, /* @__PURE__ */ new Set(), {}, true);
  removeVaultHooks(writer, paths);
  syncVaultSchedule(writer, paths, { runner: "none" });
  if (present(legacy))
    writer.removeFile(legacy);
  syncKiroAgent(writer, paths, true);
  console.log("Left in place for you: user content, Agentkit activity history, caches, backups, machine notes, and the clone itself.");
}
async function main(args, repo = defaultRepo) {
  try {
    const { values } = parseArgs({ args, options: { ...options, "recover-archive": { type: "string" } } });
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
    const required = readText(join21(repo, ".node-version")).trim();
    if (!supportsNode(required))
      throw new Error(`Agentkit requires Node.js ${required} or a newer release in the same major version`);
    if (values["run-auto-update"]) {
      if (!updateScheduleEnabled(paths))
        return 0;
      return await update(paths.repo, { automatic: true, archive: recovery !== void 0, state: paths.state, tools: installedDeliveryTools(paths) });
    }
    if (values.update)
      return await update(paths.repo, { archive: recovery !== void 0, state: paths.state, tools: installedDeliveryTools(paths) });
    if (values.help) {
      console.log("Install shared skills and upstream plugin dependencies without replacing native state.");
      console.log("Options: " + Object.keys(options).map((name) => `--${name}`).join(" "));
      return 0;
    }
    if (values["check-update"]) {
      const message = checkUpdate(repo, join21(paths.state, "update-check.json"));
      if (message)
        console.log(message);
      return 0;
    }
    const writer = new InstallerFiles(paths.home, repo, paths.state, paths.data, values["dry-run"]);
    if (values.uninstall) {
      uninstall(paths, writer);
      return 0;
    }
    requirePermanentSource(paths);
    const selected = values.tools ? new Set(values.tools.split(",")) : detectTools(paths);
    const unknown = [...selected].filter((tool) => !Object.hasOwn(paths.tools, tool));
    if (unknown.length)
      throw new Error(`Unknown tools: ${unknown.sort().join(", ")}`);
    const mode = values.instructions;
    if (mode !== void 0 && mode !== "keep" && mode !== "append" && mode !== "replace") {
      throw new Error("--instructions requires keep, append or replace");
    }
    const delivery = values.delivery;
    if (delivery !== void 0 && delivery !== "links" && delivery !== "native")
      throw new Error("--delivery requires native or links");
    const dream = values.dream ? {
      runner: values.dream,
      model: values["dream-model"],
      time: values["dream-time"],
      command: values["dream-command"]
    } : void 0;
    if (values.status) {
      const foreign = [...instructionFiles(paths, selected).keys()].filter(foreignInstructions);
      const step = await nextStep(paths, loadManifest(paths), {
        tools: values.tools,
        delivery,
        plugins: values.plugins,
        instructions: mode,
        dream,
        autoUpdate: values["update-mode"] ? values["update-mode"] === "automatic" : values["auto-update"] ? true : values["no-auto-update"] ? false : void 0,
        codexSubagents: values["codex-subagent-model"] !== void 0 || values["codex-subagent-effort"] !== void 0 ? { model: values["codex-subagent-model"], reasoningEffort: values["codex-subagent-effort"] } : void 0
      }, foreign, availableRunners(paths), selected);
      if (step.step === "done" && values["refresh-native"])
        step.run_with.push("--refresh-native");
      if (step.step === "done" && values["dry-run"])
        step.run_with.push("--dry-run");
      console.log(JSON.stringify(step, null, 2));
      return 0;
    }
    const requestedCodex = values["codex-subagent-model"] !== void 0 || values["codex-subagent-effort"] !== void 0 ? { model: values["codex-subagent-model"], reasoningEffort: values["codex-subagent-effort"] } : void 0;
    validateRequestedCodexSubagentPreferences(requestedCodex ?? {});
    const codexSubagents = selected.has("codex") ? selectedCodexSubagentPreferences(writer, requestedCodex) : void 0;
    if (values["auto-update"] && !isArchiveInstall(repo))
      requireAutomaticCheckout(repo);
    if (values["no-auto-update"])
      syncUpdateSchedule(writer, paths, false);
    await install(paths, writer, selected, {
      plugins: values.plugins,
      mode,
      delivery,
      dream,
      refreshNative: values["refresh-native"],
      autoUpdate: values["no-auto-update"] ? false : values["auto-update"],
      codexSubagents
    });
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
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
