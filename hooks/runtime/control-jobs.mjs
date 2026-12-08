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
        return new Promise(function(resolve3, reject) {
          isexe(path, options || {}, function(er, is) {
            if (er) {
              reject(er);
            } else {
              resolve3(is);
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
      const step = (i) => new Promise((resolve3, reject) => {
        if (i === pathEnv.length)
          return opt.all && found.length ? resolve3(found) : reject(getNotFoundError(cmd));
        const ppRaw = pathEnv[i];
        const pathPart = /^".*"$/.test(ppRaw) ? ppRaw.slice(1, -1) : ppRaw;
        const pCmd = path.join(pathPart, cmd);
        const p = !pathPart && /^\.[\\\/]/.test(cmd) ? cmd.slice(0, 2) + pCmd : pCmd;
        resolve3(subStep(p, i, 0));
      });
      const subStep = (p, i, ii) => new Promise((resolve3, reject) => {
        if (ii === pathExt.length)
          return resolve3(step(i + 1));
        const ext = pathExt[ii];
        isexe(p + ext, { pathExt: pathExtExe }, (er, is) => {
          if (!er && is) {
            if (opt.all)
              found.push(p + ext);
            else
              return resolve3(p + ext);
          }
          return resolve3(subStep(p, i, ii + 1));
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
      const file2 = command !== parsed.command ? resolveCommand(Object.assign({}, parsed, { command })) : null;
      return isBatchFileRegExp.test(file2 || command);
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
    function parse2(command, args, options) {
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
    module.exports = parse2;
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
    var parse2 = require_parse();
    var enoent = require_enoent();
    function spawn(command, args, options) {
      const parsed = parse2(command, args, options);
      const spawned = cp.spawn(parsed.command, parsed.args, parsed.options);
      enoent.hookChildProcess(spawned, parsed);
      return spawned;
    }
    function spawnSync(command, args, options) {
      const parsed = parse2(command, args, options);
      const result = cp.spawnSync(parsed.command, parsed.args, parsed.options);
      result.error = result.error || enoent.verifyENOENTSync(result.status, parsed);
      return result;
    }
    module.exports = spawn;
    module.exports.spawn = spawn;
    module.exports.sync = spawnSync;
    module.exports._parse = parse2;
    module.exports._enoent = enoent;
  }
});

// .typescript-build/hooks/runtime/control-jobs.mjs
import { createHash as createHash2, randomUUID } from "node:crypto";
import { lstatSync as lstatSync4, mkdirSync as mkdirSync2, readFileSync as readFileSync4, renameSync as renameSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join5 } from "node:path";

// .typescript-build/hooks/runtime/tool-paths.mjs
import { existsSync, realpathSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, parse, relative, resolve, sep } from "node:path";

// .typescript-build/hooks/runtime/process.mjs
var import_cross_spawn = __toESM(require_cross_spawn(), 1);

// .typescript-build/hooks/runtime/tool-paths.mjs
function resolved(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}
function within(path, root) {
  const suffix = relative(root, path);
  return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`);
}
function customKiroProfile(home, configured) {
  if (!configured || !isAbsolute(configured))
    return void 0;
  const profile = resolved(configured);
  if (profile === parse(profile).root || within(resolved(home), profile) || profile === resolved(join(home, ".kiro")))
    return void 0;
  return profile;
}
function vibeHome(home, value) {
  if (!value)
    return join(home, ".vibe");
  if (value === "~")
    return home;
  if (value.startsWith("~/") || value.startsWith(`~${sep}`))
    return resolve(home + value.slice(1));
  return resolve(value);
}
var tools = ["codex", "claude", "kiro-ide", "kiro-cli", "crew", "cursor", "kilo", "opencode", "vibe", "freehand"];
function installPaths(repo) {
  const home = homedir();
  const env = process.env;
  const config = resolve(env.XDG_CONFIG_HOME ?? join(home, ".config"));
  const state = join(resolve(env.XDG_STATE_HOME ?? join(home, ".local", "state")), "agentkit");
  const data = join(resolve(env.XDG_DATA_HOME ?? join(home, ".local", "share")), "agentkit");
  const codex = resolve(env.CODEX_HOME ?? join(home, ".codex"));
  const claude = resolve(env.CLAUDE_CONFIG_DIR ?? join(home, ".claude"));
  const vibe = vibeHome(home, env.VIBE_HOME);
  const toolPaths = {
    codex,
    claude,
    "kiro-ide": join(home, ".kiro"),
    "kiro-cli": join(home, ".kiro"),
    crew: join(home, ".kiro", "crew"),
    cursor: join(home, ".cursor"),
    kilo: join(home, ".kilo"),
    opencode: join(config, "opencode"),
    vibe,
    freehand: resolve(env.FREEHAND_HOME || join(home, ".freehand"))
  };
  const kiroCliProfile = customKiroProfile(home, env.KIRO_HOME);
  return { repo, home, config, state, data, tools: toolPaths, ...kiroCliProfile ? { kiroCliProfile } : {} };
}
function isTool(value) {
  return typeof value === "string" && tools.includes(value);
}

// .typescript-build/src/installer/vault-profile.mjs
import { existsSync as existsSync3, lstatSync as lstatSync3, readFileSync as readFileSync3 } from "node:fs";
import { join as join4 } from "node:path";

// .typescript-build/src/installer/files.mjs
import { chmodSync, copyFileSync, cpSync, existsSync as existsSync2, lstatSync, mkdirSync, mkdtempSync, readdirSync as readdirSync2, readFileSync, readlinkSync, realpathSync as realpathSync2, renameSync, rmSync, statSync as statSync2, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute as isAbsolute2, join as join2, relative as relative2, resolve as resolve2, sep as sep2 } from "node:path";

// .typescript-build/hooks/runtime/value.mjs
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// .typescript-build/src/installer/files.mjs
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
function resolved2(path) {
  try {
    return realpathSync2(path);
  } catch {
    return resolve2(path);
  }
}
function readTargetSource(target) {
  if (isLink(target))
    return resolved2(resolve2(dirname(target), readlinkSync(target)));
  const origin = join2(target, marker);
  if (statSync2(origin, { throwIfNoEntry: false })?.isFile())
    return resolved2(readText(origin).trim());
  return void 0;
}
var ManagedTargetConflict = class extends Error {
  constructor(target) {
    super(`Refusing to replace existing content: ${target}`);
  }
};

// .typescript-build/src/installer/vault-rollback.mjs
import { createHash } from "node:crypto";
import { chmodSync as chmodSync2, lstatSync as lstatSync2, mkdtempSync as mkdtempSync2, readFileSync as readFileSync2, readdirSync as readdirSync3, renameSync as renameSync2, rmSync as rmSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname2, join as join3 } from "node:path";
function vaultProjectionSignature(path) {
  const hash = createHash("sha256");
  function visit(entry) {
    const stat = lstatSync2(entry, { throwIfNoEntry: false });
    if (!stat)
      return false;
    hash.update(JSON.stringify([entry, stat.dev, stat.ino, stat.mode, stat.size, stat.mtimeMs, stat.ctimeMs]));
    if (stat.isDirectory())
      for (const name of readdirSync3(entry).sort())
        visit(join3(entry, name));
    return true;
  }
  return visit(path) ? hash.digest("hex") : void 0;
}

// .typescript-build/src/installer/vault-profile.mjs
function record(path) {
  try {
    const stat = lstatSync3(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 64 * 1024)
      return {};
    const value = JSON.parse(readFileSync3(path, "utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function safeJson(path) {
  const stat = lstatSync3(path, { throwIfNoEntry: false });
  if (!stat)
    return {};
  if (stat.isSymbolicLink())
    throw new Error(`Refusing to rewrite symlinked native configuration: ${path}`);
  if (!stat.isFile() || stat.size > 1024 * 1024) {
    throw new Error(`Unsupported Agent settings file: ${path}`);
  }
  let value;
  try {
    value = JSON.parse(readFileSync3(path, "utf8"));
  } catch (error) {
    throw new Error(`Could not read Agent settings file: ${path}`, { cause: error });
  }
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error(`Invalid Agent settings file: ${path}`);
  return value;
}
function readVaultProfiles(state, selected, legacyFeatures, evidence = {}) {
  const path = join4(state, "vault-profiles.json");
  const saved = existsSync3(path) ? record(path).tools : void 0;
  const existing = saved !== null && typeof saved === "object" ? saved : {};
  const enabled = legacyFeatures.includes("obsidian");
  const profiles = Object.fromEntries(Object.entries(existing).filter(([tool, value]) => isTool(tool) && typeof value === "boolean"));
  for (const tool of selected)
    if (profiles[tool] === void 0)
      profiles[tool] = evidence[tool] ?? enabled;
  return profiles;
}
function vaultOwnerConflict(profiles, requested) {
  const owner = Object.keys(profiles).find((tool) => isTool(tool) && tool !== requested && profiles[tool] === true);
  return owner ? `Vault is already enabled in ${owner}. Turn it off there before enabling it here.` : void 0;
}
function vaultEvidence(paths, selected) {
  const evidence = {};
  const source = join4(paths.repo, "features/obsidian/vault");
  for (const tool of selected)
    if (resolved2(readTargetSource(join4(paths.tools[tool], "skills", "vault")) ?? "") === resolved2(source))
      evidence[tool] = true;
  if (selected.includes("crew")) {
    const crewSkills = safeJson(join4(paths.tools.crew, "config.json")).skills;
    const crewRoots = crewSkills !== null && typeof crewSkills === "object" && !Array.isArray(crewSkills) ? crewSkills.extra_paths : void 0;
    if (Array.isArray(crewRoots) && crewRoots.some((root) => typeof root === "string" && resolved2(root) === resolved2(join4(paths.repo, "features/obsidian")))) {
      evidence.crew = true;
    }
  }
  if (selected.includes("claude")) {
    const overrides = safeJson(join4(paths.tools.claude, "settings.json")).skillOverrides;
    if (overrides !== null && typeof overrides === "object" && !Array.isArray(overrides) && overrides.vault === "off")
      evidence.claude = false;
  }
  return evidence;
}
function assertVaultToolRemovalSafe(paths, tool) {
  const schedule = readJson(join4(paths.state, "dream-schedule.json"));
  const runner = isRecord(schedule.config) && typeof schedule.config.runner === "string" ? schedule.config.runner : "none";
  const delivery = readJson(join4(paths.state, "delivery.json")).resolved;
  const enrolled = delivery !== null && typeof delivery === "object" ? Object.keys(delivery).filter(isTool) : [];
  const savedPlugins = readJson(join4(paths.state, "plugins.json")).selected;
  const legacyPlugins = Array.isArray(savedPlugins) ? savedPlugins.filter((value) => typeof value === "string") : [];
  const profiles = readVaultProfiles(paths.state, enrolled, legacyPlugins, vaultEvidence(paths, enrolled));
  if (runner === tool || runner !== "none" && profiles[tool] === true && !Object.entries(profiles).some(([host, enabled]) => host !== tool && enabled)) {
    throw new Error("This removal affects the active Vault dream. Disable Vault and stop or move the dream first.");
  }
}

// .typescript-build/hooks/runtime/control-jobs.mjs
import { isRecord as isRecord2 } from "./value.mjs";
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
  const hash = createHash2("sha256");
  const home = paths.tools[choice.tool];
  hash.update(vaultProjectionSignature(join5(home, "skills", "vault")) ?? "missing-vault");
  const watched = [
    join5(paths.repo, ".codex-plugin", "plugin.json"),
    ...["installation.json", "delivery.json", "plugins.json", "vault-profiles.json", "checkouts.json"].map((name) => join5(paths.state, name)),
    join5(home, "config.toml"),
    join5(home, "settings.json"),
    join5(home, "skills")
  ];
  for (const path of watched) {
    const stat = lstatSync4(path, { throwIfNoEntry: false });
    hash.update(JSON.stringify([path, stat?.dev, stat?.ino, stat?.size, stat?.mtimeMs, stat?.ctimeMs]));
  }
  return hash.digest("hex");
}
function vaultRevision(paths, choice) {
  const home = paths.tools[choice.tool];
  const stateFiles = ["installation.json", "delivery.json", "plugins.json", "vault-profiles.json", "dream.json", "dream-schedule.json", "dream-runner.json"];
  const hostFiles = choice.tool === "codex" ? ["config.toml", "AGENTS.md"] : choice.tool === "claude" ? ["settings.json", "CLAUDE.md"] : choice.tool === "vibe" || choice.tool === "freehand" ? ["AGENTS.md"] : choice.tool === "crew" ? ["config.json"] : [];
  const watched = [
    join5(paths.repo, ".codex-plugin", "plugin.json"),
    ...stateFiles.map((name) => join5(paths.state, name)),
    ...hostFiles.map((name) => join5(home, name)),
    join5(home, "skills", "vault"),
    join5(home, "skills", "vault", ".agentkit-source")
  ];
  const hash = createHash2("sha256");
  hash.update(vaultProjectionSignature(join5(home, "skills", "vault")) ?? "missing-vault");
  for (const path of watched) {
    const stat = lstatSync4(path, { throwIfNoEntry: false });
    hash.update(JSON.stringify([path, stat?.dev, stat?.ino, stat?.size, stat?.mtimeMs, stat?.ctimeMs]));
  }
  return hash.digest("hex");
}
function parseVaultChoice(value) {
  if (!isRecord2(value) || Object.keys(value).some((key) => key !== "tool" && key !== "enabled" && key !== "dream"))
    return;
  const { tool, enabled, dream } = value;
  if (!isTool(tool) || typeof enabled !== "boolean")
    return;
  if (dream !== void 0 && dream !== "none" && dream !== "codex" && dream !== "claude")
    return;
  return { tool, enabled, ...dream === void 0 ? {} : { dream } };
}
function parseInstallerChoice(value) {
  if (!isRecord2(value) || Object.keys(value).some((key) => !["tool", "action", "value"].includes(key)))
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
function readRecord(path) {
  const stat = lstatSync4(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > 64 * 1024)
    return;
  const record2 = JSON.parse(readFileSync4(path, "utf8"));
  return isRecord2(record2) ? record2 : void 0;
}
function controlDirectory(context, create) {
  const directory = join5(context.state, "control");
  if (create)
    mkdirSync2(directory, { recursive: true, mode: 448 });
  const stat = lstatSync4(directory, { throwIfNoEntry: false });
  if (!stat)
    return;
  if (!stat.isDirectory() || process.platform !== "win32" && stat.mode & 63)
    throw new Error("Agentkit Control state is not private.");
  return directory;
}
function file(context, id, type, create = false) {
  if (!validId.test(id))
    throw new VaultJobError("Invalid operation ID.");
  const directory = controlDirectory(context, create);
  return directory ? join5(directory, `${id}.${type}.json`) : void 0;
}
function planFor(context, id) {
  const path = file(context, id, "plan");
  if (!path)
    return;
  const record2 = readRecord(path);
  const choice = parseControlChoice(record2?.choice);
  if (!choice || typeof record2?.revision !== "string" || typeof record2.expiresAt !== "number")
    return;
  return { id, choice, revision: record2.revision, expiresAt: record2.expiresAt };
}
function createVaultPlan(context, choice) {
  if (choice.tool === "kiro-cli" || choice.tool === "kiro-ide") {
    throw new VaultJobError("Kiro CLI and Kiro IDE share Agentkit's skill root. Change both together through setup.");
  }
  const receipt = readRecord(join5(context.state, "delivery.json"));
  if (receipt?.complete === false || !isRecord2(receipt?.resolved) || !["links", "plugin"].includes(String(receipt.resolved[choice.tool])))
    throw new VaultJobError("This tool has no verified Agentkit enrollment.");
  const dream = readRecord(join5(context.state, "dream.json"));
  const schedule = readRecord(join5(context.state, "dream-schedule.json"))?.config;
  const runner = isRecord2(schedule) && typeof schedule.runner === "string" ? schedule.runner : dream?.runner;
  const profiles = readRecord(join5(context.state, "vault-profiles.json"))?.tools;
  const selection = readRecord(join5(context.state, "plugins.json"))?.selected;
  const legacy = Array.isArray(selection) ? selection.filter((item) => typeof item === "string") : [];
  const effective = context.profiles?.(Object.keys(receipt.resolved), legacy);
  const configured = (tool) => {
    const explicit = effective?.[tool] ?? (isRecord2(profiles) ? profiles[tool] : void 0);
    return explicit === true || explicit !== false && legacy.includes("obsidian");
  };
  if (choice.enabled) {
    const owners = Object.fromEntries(Object.keys(receipt.resolved).filter(isTool).map((tool) => [tool, configured(tool)]));
    const conflict = vaultOwnerConflict(owners, choice.tool);
    if (conflict)
      throw new VaultJobError(conflict);
  }
  const relevant = !choice.enabled && typeof runner === "string" && runner !== "none" && (runner === choice.tool || !Object.keys(receipt.resolved).some((tool) => tool !== choice.tool && configured(tool)));
  if (relevant) {
    if (!choice.dream || choice.dream === choice.tool)
      throw new VaultJobError("Choose what happens to the nightly dream.", true);
    if (choice.dream !== "none" && (!receipt.resolved[choice.dream] || !configured(choice.dream))) {
      throw new VaultJobError("Choose a runner with Vault enabled.", true);
    }
  }
  const plan = { id: randomUUID(), choice, revision: context.revision(choice), expiresAt: Date.now() + validity };
  writeFileSync3(file(context, plan.id, "plan", true), JSON.stringify(plan), { flag: "wx", mode: 384 });
  return plan;
}
function createInstallerPlan(context, choice) {
  const receipt = readRecord(join5(context.state, "delivery.json"));
  const resolved3 = isRecord2(receipt?.resolved) ? receipt.resolved : {};
  const enrolled = ["plugin", "links"].includes(String(resolved3[choice.tool])) && receipt?.complete !== false;
  if (choice.action === "install" && enrolled)
    throw new VaultJobError("This tool is already enrolled. Choose repair or delivery.");
  if (choice.action !== "install" && !enrolled)
    throw new VaultJobError("This tool has no verified Agentkit enrollment.");
  if (choice.tool === "kiro-cli" && resolved3["kiro-ide"] || choice.tool === "kiro-ide" && resolved3["kiro-cli"]) {
    throw new VaultJobError("Kiro CLI and Kiro IDE share Agentkit's skill root. Update both together through setup.");
  }
  if (choice.action === "delivery" && choice.value === "native" && !["codex", "claude", "cursor"].includes(choice.tool)) {
    throw new VaultJobError(`Native Agentkit delivery is not supported for ${choice.tool}.`);
  }
  const warnings = choice.tool === "kiro-cli" || choice.tool === "kiro-ide" ? ["Kiro CLI and Kiro IDE discover Agentkit skills from the same directory. This change can affect both."] : void 0;
  if (choice.action === "remove") {
    if (choice.tool === "codex" || choice.tool === "claude" || choice.tool === "cursor" || choice.tool === "crew" || choice.tool === "kilo" || choice.tool === "opencode" || choice.tool === "vibe" || choice.tool === "freehand") {
      context.removalSafe?.(choice.tool);
    }
  }
  const plan = {
    id: randomUUID(),
    choice,
    revision: context.revision(choice),
    expiresAt: Date.now() + validity,
    ...warnings ? { warnings, sharedScope: "kiro" } : {}
  };
  writeFileSync3(file(context, plan.id, "plan", true), JSON.stringify(plan), { flag: "wx", mode: 384 });
  return plan;
}
function acceptVaultPlan(context, id, revision) {
  const plan = planFor(context, id);
  if (!plan || plan.expiresAt <= Date.now() || plan.revision !== revision || plan.revision !== context.revision(plan.choice)) {
    throw new VaultJobError("This plan expired or the installation changed. Review a new plan.");
  }
  const job = { id, status: "queued" };
  try {
    writeFileSync3(file(context, id, "job", true), JSON.stringify({ ...job, updatedAt: Date.now() }), { flag: "wx", mode: 384 });
  } catch (error) {
    if (error.code === "EEXIST")
      throw new VaultJobError("This plan was already accepted.");
    throw error;
  }
  return job;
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
  const path = file(context, id, "job");
  const job = path ? readRecord(path) : void 0;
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
function saveJob(context, job) {
  const path = file(context, job.id, "job", true);
  const pending = `${path}.${randomUUID()}.tmp`;
  writeFileSync3(pending, JSON.stringify({ ...job, updatedAt: Date.now(), ...job.status === "running" ? { pid: process.pid } : {} }), { flag: "wx", mode: 384 });
  renameSync3(pending, path);
}
function failQueuedVaultJob(context, id) {
  if (readVaultJob(context, id)?.status === "queued")
    saveJob(context, { id, status: "failed", outcome: "interrupted" });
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
  try {
    const result = await apply(plan.choice);
    const finished = result.verified ? { id, status: "succeeded" } : { id, status: "failed", outcome: "partial" };
    saveJob(context, finished);
    return finished;
  } catch (error) {
    const failed = {
      id,
      status: "failed",
      outcome: "partial",
      ...error instanceof ManagedTargetConflict ? { message: error.message } : {}
    };
    saveJob(context, failed);
    return failed;
  }
}
export {
  VaultJobError,
  acceptVaultPlan,
  createInstallerPlan,
  createVaultPlan,
  failQueuedVaultJob,
  parseControlChoice,
  parseInstallerChoice,
  parseVaultChoice,
  readVaultJob,
  runVaultJob,
  vaultJobContext
};
