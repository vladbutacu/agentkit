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
    function checkStat(stat3, path, options) {
      if (!stat3.isSymbolicLink() && !stat3.isFile()) {
        return false;
      }
      return checkPathExt(path, options);
    }
    function isexe(path, options, cb) {
      fs.stat(path, function(er, stat3) {
        cb(er, er ? false : checkStat(stat3, path, options));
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
      fs.stat(path, function(er, stat3) {
        cb(er, er ? false : checkStat(stat3, options));
      });
    }
    function sync(path, options) {
      return checkStat(fs.statSync(path), options);
    }
    function checkStat(stat3, options) {
      return stat3.isFile() && checkMode(stat3, options);
    }
    function checkMode(stat3, options) {
      var mod = stat3.mode;
      var uid = stat3.uid;
      var gid = stat3.gid;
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
    function spawnSync3(command, args, options) {
      const parsed = parse3(command, args, options);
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

// .typescript-build/src/installer/updates/control-update-entry.mjs
import { spawn } from "node:child_process";
import { realpathSync as realpathSync8, rmSync as rmSync8 } from "node:fs";
import { dirname as dirname8, isAbsolute as isAbsolute6, join as join15 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

// .typescript-build/hooks/telemetry/service-transport.mjs
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, rename, rm, stat } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
var recordName = "dashboard-service.json";
var rememberedBrowserFile = "browser-trust.json";
var keyName = "dashboard-service.key";
var maxMessage = 2048;
var timeoutMs = 5e3;
function dashboardInstallationStateDirectory(env = process.env) {
  return join(resolve(env.XDG_STATE_HOME ?? join(homedir(), ".local", "state")), "agentkit");
}
function dashboardServiceDirectory(env = process.env) {
  const installationStateDirectory = dashboardInstallationStateDirectory(env);
  if (process.platform === "win32") {
    const identity = createHash("sha256").update(resolve(installationStateDirectory)).digest("hex").slice(0, 16);
    return join(env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Agentkit", "dashboard-service", identity);
  }
  return join(installationStateDirectory, "dashboard-service");
}
function endpointFor(directory) {
  const stableDirectory = resolve(directory);
  const identity = createHash("sha256").update(`${process.platform}:${stableDirectory}`).digest("hex").slice(0, 32);
  if (process.platform === "win32")
    return `\\\\.\\pipe\\agentkit-dashboard-${identity}`;
  const privatePath = join(stableDirectory, "dashboard-service.sock");
  return Buffer.byteLength(privatePath) < 100 ? privatePath : join("/tmp", `agentkit-dashboard-${identity}.sock`);
}
async function readRegularFile(path, maximumBytes = 2048) {
  const before = await lstat(path);
  if (!before.isFile() || before.isSymbolicLink())
    throw new Error("Dashboard service state is invalid.");
  const flags = constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW);
  const file = await open(path, flags);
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
function mac(key, value) {
  return createHmac("sha256", key).update(value).digest("hex");
}
function unseal(key, challenge, value) {
  if (typeof value.nonce !== "string" || !/^[a-f0-9]{24}$/.test(value.nonce) || typeof value.ciphertext !== "string" || !/^[a-f0-9]+$/.test(value.ciphertext) || typeof value.tag !== "string" || !/^[a-f0-9]{32}$/.test(value.tag))
    return;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(value.nonce, "hex"));
    decipher.setAAD(Buffer.from(challenge));
    decipher.setAuthTag(Buffer.from(value.tag, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "hex")), decipher.final()]).toString("utf8");
  } catch {
    return;
  }
}
function readLine(socket, receive, reject) {
  let data = "";
  socket.setEncoding("utf8");
  const onData = (chunk) => {
    data += chunk;
    if (data.length > maxMessage) {
      socket.off("data", onData);
      socket.destroy();
      reject(new Error("Dashboard service request is invalid."));
      return;
    }
    const end = data.indexOf("\n");
    if (end >= 0) {
      socket.off("data", onData);
      receive(data.slice(0, end));
    }
  };
  socket.on("data", onData);
  socket.once("error", reject);
}
async function requestServiceOpen(stateDirectory = dashboardServiceDirectory()) {
  const directory = resolve(stateDirectory);
  const key = await readRegularFile(join(directory, keyName), 32);
  if (key.length !== 32)
    throw new Error("Dashboard service is unavailable.");
  const record = JSON.parse((await readRegularFile(join(directory, recordName))).toString("utf8"));
  if (!record || !Number.isSafeInteger(record.pid) || !Number.isSafeInteger(record.port) || typeof record.endpoint !== "string" || typeof record.instance !== "string" || record.endpoint !== endpointFor(directory)) {
    throw new Error("Dashboard service is unavailable.");
  }
  const socket = createConnection(record.endpoint);
  socket.setTimeout(timeoutMs, () => socket.destroy(new Error("Dashboard service is unavailable.")));
  return await new Promise((resolveUrl, reject) => {
    let stage = "challenge";
    let challenge = "";
    readLine(socket, (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        socket.destroy();
        reject(new Error("Dashboard service is unavailable."));
        return;
      }
      if (stage === "challenge") {
        if (typeof message.challenge !== "string" || !/^[a-f0-9]{64}$/.test(message.challenge)) {
          socket.destroy();
          reject(new Error("Dashboard service is unavailable."));
          return;
        }
        challenge = message.challenge;
        stage = "result";
        socket.write(`${JSON.stringify({ proof: mac(key, `client:${message.challenge}`) })}
`);
        readLine(socket, (line2) => {
          let reply;
          try {
            reply = JSON.parse(line2);
          } catch {
            socket.destroy();
            reject(new Error("Dashboard service is unavailable."));
            return;
          }
          const url = unseal(key, challenge, reply);
          if (typeof url !== "string" || !new RegExp(`^http://127\\.0\\.0\\.1:${record.port}/#launch-[a-f0-9]{64}$`).test(url) || url.length > 128) {
            socket.destroy();
            reject(new Error("Dashboard service authentication failed."));
            return;
          }
          resolveUrl(url);
        }, (error) => reject(error));
        return;
      }
    }, (error) => reject(error));
    socket.once("error", () => reject(new Error("Dashboard service is unavailable.")));
    socket.once("close", () => {
      if (stage !== "challenge")
        reject(new Error("Dashboard service is unavailable."));
    });
  });
}
async function assertDashboardServiceStopped(stateDirectory = dashboardServiceDirectory()) {
  const directory = resolve(stateDirectory);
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
  const metadataPath = join(directory, recordName);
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
  const directory = resolve(stateDirectory);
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
  const metadataPath = join(directory, recordName);
  const metadata = await readRegularFile(metadataPath).then((value) => JSON.parse(value.toString("utf8"))).catch((error) => {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  });
  const keyPath = join(directory, keyName);
  const key = await readRegularFile(keyPath, 32).catch((error) => {
    if (error.code === "ENOENT")
      return void 0;
    throw error;
  });
  if (key && key.length !== 32)
    throw new Error("Dashboard service authentication is invalid.");
  const rememberedPath = join(directory, rememberedBrowserFile);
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

// .typescript-build/src/installer/control-service.mjs
import { createHash as createHash2 } from "node:crypto";
import { chmodSync as chmodSync2, existsSync as existsSync4, lstatSync as lstatSync3, mkdirSync as mkdirSync2, readFileSync as readFileSync2, realpathSync as realpathSync4, rmSync as rmSync2, rmdirSync, writeFileSync as writeFileSync2 } from "node:fs";
import { basename as basename2, dirname as dirname2, isAbsolute as isAbsolute3, join as join5, resolve as resolve5 } from "node:path";

// .typescript-build/src/installer/installer-commands.mjs
import { existsSync, lstatSync, realpathSync, statSync as statSync2 } from "node:fs";
import { join as join2 } from "node:path";

// .typescript-build/hooks/runtime/process.mjs
var import_cross_spawn = __toESM(require_cross_spawn(), 1);
import { spawnSync } from "node:child_process";
import { accessSync, constants as constants2, statSync } from "node:fs";
import { delimiter, resolve as resolve2 } from "node:path";
function executable(command, searchPath2 = process.env.PATH) {
  const extensions = process.platform === "win32" && !/\.[^/\\]+$/.test(command) ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  for (const directory of (searchPath2 ?? "").split(delimiter).filter(Boolean)) {
    for (const suffix of extensions) {
      const candidate = resolve2(directory, command + suffix);
      try {
        if (statSync(candidate).isFile()) {
          accessSync(candidate, constants2.X_OK);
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
function verifiedGitDirectoryArgs(directory) {
  const root = realpathSync(directory);
  const metadata = join2(root, ".git");
  if (!existsSync(metadata) || process.env.GIT_COMMON_DIR)
    throw new Error(`No verified Git checkout at ${root}`);
  const checkout = ["-C", root];
  const [top, discovered, expected, extra] = run("git", [
    ...checkout,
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
  return checkout;
}

// .typescript-build/src/installer/control-task-xml.mjs
function controlTaskXml(definition, marker3, maintenance) {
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
<RegistrationInfo><Description>${xml(marker3)}</Description></RegistrationInfo>
<Triggers>${triggers}</Triggers>
<Principals><Principal id="Author"><UserId>${xml(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><ExecutionTimeLimit>PT0S</ExecutionTimeLimit>${recovery}<Enabled>true</Enabled><StartWhenAvailable>true</StartWhenAvailable></Settings>
<Actions Context="Author"><Exec><Command>${xml(definition.program)}</Command><Arguments>${xml(argumentsText).replaceAll('"', "&quot;")}</Arguments></Exec></Actions>
</Task>
`;
}

// .typescript-build/src/installer/files.mjs
import { chmodSync, copyFileSync, cpSync, existsSync as existsSync2, lstatSync as lstatSync2, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync as realpathSync2, renameSync, rmSync, statSync as statSync3, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join as join3, relative, resolve as resolve3, sep } from "node:path";
function resolved(path) {
  try {
    return realpathSync2(path);
  } catch {
    return resolve3(path);
  }
}
function within(path, root) {
  const suffix = relative(root, path);
  return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`);
}

// .typescript-build/hooks/runtime/tool-paths.mjs
import { existsSync as existsSync3, realpathSync as realpathSync3, readdirSync as readdirSync2, statSync as statSync4 } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { isAbsolute as isAbsolute2, join as join4, parse, relative as relative2, resolve as resolve4, sep as sep2 } from "node:path";
function resolved2(path) {
  try {
    return realpathSync3(path);
  } catch {
    return resolve4(path);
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
  if (profile === parse(profile).root || within2(resolved2(home), profile) || profile === resolved2(join4(home, ".kiro")))
    return void 0;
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
var tools = ["codex", "claude", "kiro-ide", "kiro-cli", "crew", "cursor", "kilo", "opencode", "vibe", "freehand"];
function installPaths(repo) {
  const home = homedir2();
  const env = process.env;
  const config = resolve4(env.XDG_CONFIG_HOME ?? join4(home, ".config"));
  const state = join4(resolve4(env.XDG_STATE_HOME ?? join4(home, ".local", "state")), "agentkit");
  const data = join4(resolve4(env.XDG_DATA_HOME ?? join4(home, ".local", "share")), "agentkit");
  const codex = resolve4(env.CODEX_HOME ?? join4(home, ".codex"));
  const claude = resolve4(env.CLAUDE_CONFIG_DIR ?? join4(home, ".claude"));
  const vibe = vibeHome(home, env.VIBE_HOME);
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
    freehand: resolve4(env.FREEHAND_HOME || join4(home, ".freehand"))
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
        return statSync4(folder, { throwIfNoEntry: false })?.isDirectory() && readdirSync2(folder).some((name) => name.startsWith("kilocode.kilo-code-"));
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
  return { VIBE_HOME: tools2.vibe, FREEHAND_HOME: tools2.freehand };
}
function validToolSelection(value) {
  return Array.isArray(value) && value.length > 0 && value.every(isTool) && new Set(value).size === value.length;
}

// .typescript-build/src/installer/control-service.mjs
function serviceRuntime(paths) {
  const normalizedEnvironment = {
    ...process.env,
    XDG_STATE_HOME: dirname2(paths.state),
    LOCALAPPDATA: process.env.LOCALAPPDATA ?? join5(paths.home, "AppData", "Local")
  };
  const directory = process.platform === "win32" ? dashboardServiceDirectory(normalizedEnvironment) : join5(paths.state, "dashboard-service");
  return {
    assertStopped: () => assertDashboardServiceStopped(directory),
    removeState: () => removeDashboardServiceState(directory)
  };
}
var marker = "Agentkit Control managed service";
var quotePlist = (value) => `<string>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</string>`;
var quoteSystemd = (value) => JSON.stringify(value.replaceAll("%", "%%").replaceAll("$", "$$"));
function canonicalPath(path) {
  try {
    return realpathSync4(path);
  } catch {
    const parent = dirname2(path);
    if (parent === path)
      return resolve5(path);
    return join5(canonicalPath(parent), basename2(path));
  }
}
function controlServiceDefinition(paths, platform = process.platform) {
  const directory = join5(paths.state, "control-service");
  const id = createHash2("sha256").update(resolve5(paths.state)).digest("hex").slice(0, 12);
  const label = `io.github.vladbutacu.agentkit.control.${id}`;
  const task = `Agentkit Control ${id}`;
  const unit = `agentkit-control-${id}`;
  let registration;
  let shortcut;
  if (platform === "darwin") {
    registration = join5(paths.home, "Library", "LaunchAgents", `${label}.plist`);
    shortcut = join5(paths.home, "Applications", "Agentkit Control.app");
  } else if (platform === "win32") {
    registration = join5(directory, "task.xml");
    shortcut = join5(paths.home, "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", `Agentkit Control ${id}.cmd`);
  } else {
    registration = join5(paths.config, "systemd", "user", `${unit}.service`);
    shortcut = join5(dirname2(paths.data), "applications", `agentkit-control-${id}.desktop`);
  }
  return {
    platform,
    id,
    label,
    task,
    unit,
    directory,
    launcher: join5(directory, "launcher.mjs"),
    record: join5(directory, "service-registration.json"),
    program: resolve5(process.execPath),
    args: [join5(directory, "launcher.mjs"), "--service"],
    registration,
    shortcut
  };
}
function writePrivate(path, value, mode) {
  mkdirSync2(dirname2(path), { recursive: true, mode: 448 });
  writeFileSync2(path, value, { mode });
  chmodSync2(path, mode);
}
function readRecord(definition) {
  const file = lstatSync3(definition.record, { throwIfNoEntry: false });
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
      const file = lstatSync3(path);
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
<plist version="1.0"><dict><key>Label</key>${quotePlist(definition.label)}<key>ProgramArguments</key><array>${[runtime, ...definition.args].map(quotePlist).join("")}</array><key>EnvironmentVariables</key><dict><key>AGENTKIT_CONTROL_OWNER</key>${quotePlist(definition.id)}</dict><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key>${quotePlist(join5(dirname2(definition.directory), "control-service.log"))}<key>StandardErrorPath</key>${quotePlist(join5(dirname2(definition.directory), "control-service.log"))}</dict></plist>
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
      { path: join5(app, "Contents", "Info.plist"), content: `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleName</key><string>Agentkit Control</string><key>CFBundleIdentifier</key><string>${definition.label}.shortcut</string><key>CFBundleExecutable</key><string>Agentkit Control</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>
`, mode: 384 },
      { path: join5(app, "Contents", "MacOS", "Agentkit Control"), content: `#!/bin/sh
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
    LOCALAPPDATA: process.env.LOCALAPPDATA ?? join5(paths.home, "AppData", "Local")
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
  if (existsSync4(definition.launcher) && readFileSync2(definition.launcher, "utf8") !== source) {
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
  if (existsSync4(definition.launcher) && readFileSync2(definition.launcher, "utf8") !== source) {
    throw new Error("Refusing to replace an unowned Agentkit Control launcher.");
  }
  if (definition.platform !== "win32" && existsSync4(definition.registration)) {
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
    if (existsSync4(definition.registration) && !readFileSync2(definition.registration, "utf8").includes(`${marker}:${definition.id}`)) {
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
  if (definition.platform === "darwin" && existsSync4(definition.shortcut) && !existsSync4(join5(definition.shortcut, "Contents", "Info.plist"))) {
    throw new Error(`Refusing to modify an unowned Agentkit Control shortcut: ${definition.shortcut}`);
  }
  for (const file of shortcuts) {
    if (existsSync4(file.path)) {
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
  if (definition.platform !== "win32" && existsSync4(definition.registration)) {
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
    if (existsSync4(definition.launcher) && !readFileSync2(definition.launcher, "utf8").includes(marker)) {
      throw new Error("The Agentkit Control launcher is not owned by this installation.");
    }
    if (definition.platform === "win32" && existsSync4(definition.registration) && !readFileSync2(definition.registration, "utf8").includes(`${marker}:${definition.id}`)) {
      throw new Error("The local Task Scheduler definition is not owned by this installation.");
    }
    for (const file of shortcutFiles(definition)) {
      if (existsSync4(file.path)) {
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
    if (existsSync4(file.path)) {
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
    if (existsSync4(file.path)) {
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
    for (const directory of [join5(definition.shortcut, "Contents", "MacOS"), join5(definition.shortcut, "Contents"), definition.shortcut]) {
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
    const entry2 = output.split(/\r?\n/).find((line) => line.trim().startsWith(`"${definition.label}"`));
    if (!entry2)
      return true;
    if (/=>\s*(disabled|true|1)\s*$/i.test(entry2))
      return false;
    if (/=>\s*(enabled|false|0)\s*$/i.test(entry2))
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
  if (status.installed && lstatSync3(definition.registration, { throwIfNoEntry: false })?.isFile()) {
    try {
      startAtLogin = startupState(definition, command);
    } catch {
    }
  }
  return { ...status, startAtLogin };
}
async function setControlServiceStartup(enabled, paths, platform = process.platform, command = run) {
  const definition = controlServiceDefinition(paths, platform);
  if (!assertOwned(definition, command, true) || !lstatSync3(definition.registration, { throwIfNoEntry: false })?.isFile()) {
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

// .typescript-build/src/installer/diagnostics.mjs
function recoveryDiagnostic(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@").replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
}

// .typescript-build/src/installer/updates/control-releases.mjs
import { lstatSync as lstatSync7, readFileSync as readFileSync5 } from "node:fs";
import { join as join10 } from "node:path";

// .typescript-build/hooks/runtime/control-record.mjs
import { lstatSync as lstatSync4, mkdirSync as mkdirSync3, mkdtempSync as mkdtempSync2, renameSync as renameSync2, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { dirname as dirname3, join as join6 } from "node:path";
function writeControlRecord(file, value) {
  const existing = lstatSync4(file, { throwIfNoEntry: false });
  if (existing && !existing.isFile())
    throw new Error("Cannot replace non-file Control state.");
  const directory = dirname3(file);
  mkdirSync3(directory, { recursive: true, mode: 448 });
  const stage = mkdtempSync2(join6(directory, ".control-"));
  try {
    const temporary = join6(stage, "state.json");
    writeFileSync3(temporary, JSON.stringify(value) + "\n", { flag: "wx", mode: 384 });
    renameSync2(temporary, file);
  } finally {
    rmSync3(stage, { recursive: true, force: true });
  }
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

// .typescript-build/src/installer/updates/archive-update.mjs
import { createHash as createHash4 } from "node:crypto";
import { chmodSync as chmodSync3, lstatSync as lstatSync6, mkdirSync as mkdirSync4, mkdtempSync as mkdtempSync3, readFileSync as readFileSync4, readdirSync as readdirSync4, realpathSync as realpathSync5, renameSync as renameSync3, rmSync as rmSync5, writeFileSync as writeFileSync5 } from "node:fs";
import { basename as basename3, dirname as dirname4, join as join8 } from "node:path";

// .typescript-build/src/installer/updates/archive-assets.mjs
import { createHash as createHash3 } from "node:crypto";
import { lstatSync as lstatSync5, readdirSync as readdirSync3, readFileSync as readFileSync3, rmSync as rmSync4, writeFileSync as writeFileSync4 } from "node:fs";
import { join as join7, resolve as resolve6 } from "node:path";
import { gunzipSync } from "node:zlib";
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
  const names2 = tar(directory, ["-tf", file]).split(/\r?\n/);
  const entries = tar(directory, ["-tvf", file]).split(/\r?\n/);
  const seen = /* @__PURE__ */ new Set();
  if (names2.length !== entries.length)
    throw new Error("The Agentkit archive directory listing is invalid.");
  for (const [index, name] of names2.entries()) {
    const relative4 = name.replace(/\/$/, "");
    const parts = relative4.split("/");
    if (parts[0] !== "agentkit" || parts.some((part) => !/^[a-zA-Z0-9._-][a-zA-Z0-9._ -]*$/.test(part) || /[. ]$/.test(part) || /^(?:\.git|(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\..*)?)$/i.test(part)) || seen.has(relative4.toLowerCase())) {
      throw new Error("The Agentkit archive contains an unsafe or duplicate path.");
    }
    const entry2 = entries[index] ?? "";
    const kind = name.endsWith("/") ? "d" : "-";
    if (entry2[0] !== kind || !entry2.endsWith(` ${name}`) || !/^[drwx-]+$/.test(entry2.slice(0, 10)) || relative4 === "agentkit" && kind !== "d") {
      throw new Error("The Agentkit archive must contain only regular files and directories.");
    }
    seen.add(relative4.toLowerCase());
  }
  if (!seen.has("agentkit"))
    throw new Error("The Agentkit archive package root is missing.");
}
async function stageArchive(release, directory, fetcher = fetch) {
  if (!version(release.version) || !digestPattern.test(release.digest) || !validSize(release.size)) {
    throw new Error("The Agentkit archive metadata is invalid.");
  }
  const stage = resolve6(directory);
  if (!lstatSync5(stage, { throwIfNoEntry: false })?.isDirectory() || readdirSync3(stage).length) {
    throw new Error("The Agentkit archive needs an empty staging directory.");
  }
  const asset = new URL(`https://github.com/${repository}/releases/download/v${release.version}/${archive}`);
  const contents = await bytes(await fetchReleaseFile(asset, fetcher, true), release.size);
  if (contents.length !== release.size)
    throw new Error("The downloaded Agentkit archive had the wrong size.");
  if (`sha256:${createHash3("sha256").update(contents).digest("hex")}` !== release.digest) {
    throw new Error("The downloaded Agentkit archive did not match its SHA-256 digest.");
  }
  const file = join7(stage, "verified.tar");
  writeFileSync4(file, gunzipSync(contents, { maxOutputLength: maxTarSize }), { flag: "wx", mode: 384 });
  const root = join7(stage, "agentkit");
  let stagingError;
  try {
    checkTar(stage, file);
    tar(stage, ["--no-same-owner", "--no-same-permissions", "--no-xattrs", "--no-acls", "-xkf", file]);
    const manifest = JSON.parse(readFileSync3(join7(root, ".codex-plugin", "plugin.json"), "utf8"));
    if (readFileSync3(join7(root, ".agentkit-package"), "utf8").trim() !== "agentkit" || !isRecord(manifest) || manifest.name !== "agentkit" || manifest.version !== release.version) {
      throw new Error("The archive package version did not match the Agentkit release.");
    }
    return root;
  } catch (error) {
    stagingError = error;
    throw error;
  } finally {
    try {
      rmSync4(file, { force: true });
    } catch (cleanupError) {
      const path = `Could not remove staged Agentkit archive ${file}`;
      if (stagingError === void 0)
        throw new Error(`${path}.`, { cause: cleanupError });
      const detail = (error) => error instanceof Error ? error.message : String(error);
      throw new AggregateError([stagingError, cleanupError], `Could not stage the verified Agentkit archive: ${detail(stagingError)}. ${path}: ${detail(cleanupError)}.`);
    }
  }
}

// .typescript-build/src/installer/updates/archive-update.mjs
var marker2 = ".agentkit-package";
var archiveEntry = join8("hooks", "runtime", "install.mjs");
var official = { latest: latestArchive, published: publishedArchive, stage: stageArchive };
function stat2(path) {
  return lstatSync6(path, { throwIfNoEntry: false });
}
function isArchiveInstall(repo) {
  const file = join8(repo, marker2);
  return stat2(repo)?.isDirectory() === true && !stat2(join8(repo, ".git")) && stat2(file)?.isFile() === true && readFileSync4(file, "utf8") === "agentkit\n";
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
  const manifest = join8(root, ".codex-plugin", "plugin.json");
  if (realpathSync5(manifest) !== manifest)
    throw new Error("Agentkit archive manifest must be a regular file");
  const value = JSON.parse(readFileSync4(manifest, "utf8"));
  if (!isRecord(value))
    throw new Error("Invalid Agentkit archive manifest");
  const { name, version: version2 } = value;
  if (name !== "agentkit" || typeof version2 !== "string")
    throw new Error("Invalid Agentkit archive manifest");
  if (!version(version2))
    throw new Error("Invalid Agentkit archive manifest");
  return version2;
}
function treeHash(root) {
  const hash = createHash4("sha256");
  let size = 0;
  let count = 0;
  for (const item of readdirSync4(root, { recursive: true, encoding: "utf8" }).sort()) {
    const path = join8(root, item);
    const info = lstatSync6(path);
    if (++count > 1e4 || !info.isDirectory() && !info.isFile())
      return "";
    size += info.isFile() ? info.size : 0;
    if (size > 128 * 1024 * 1024)
      return "";
    const ownerMode = process.platform === "win32" ? 0 : info.mode & 448;
    hash.update(JSON.stringify([item, info.isDirectory() ? "directory" : info.size, ownerMode]));
    if (info.isFile())
      hash.update(readFileSync4(path));
  }
  return hash.digest("hex");
}
function archiveJournal(state, repo) {
  return join8(state, `archive-update-${createHash4("sha256").update(repo).digest("hex")}.json`);
}
function readJournal(path) {
  const info = stat2(path);
  if (!info)
    return void 0;
  if (!info.isFile() || info.size > 1024)
    throw new Error(`Invalid Agentkit archive recovery record: ${path}`);
  const text = readFileSync4(path, "utf8");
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
    renameSync3(previous, repo);
  } catch (error) {
    failures.push(error);
  }
  if (!failures.length) {
    try {
      rmSync5(journalFile);
    } catch (error) {
      failures.push(error);
    }
  }
  const cause = publication instanceof Error ? publication : new Error(recoveryDiagnostic(publication));
  return failures.length ? new AggregateError([cause, ...failures], "Archive publication failed and rollback was incomplete. Recovery artifacts remain for inspection.") : new Error(`Archive publication failed and the previous release was restored: ${recoveryDiagnostic(cause)}`, { cause });
}
function writeJournal(path, record) {
  const folder = mkdtempSync3(join8(dirname4(path), ".archive-recovery-"));
  withCleanup(`archive recovery journal at ${path}`, () => {
    const pending = join8(folder, "recovery.json");
    writeFileSync5(pending, JSON.stringify(record), { flag: "wx", mode: 384 });
    if (stat2(path))
      throw new Error("An Agentkit archive recovery record already exists");
    renameSync3(pending, path);
  }, () => rmSync5(folder, { recursive: true, force: true }));
}
function finishArchive(previous, journalFile, before) {
  if (treeHash(previous) !== before)
    throw new Error(`Agentkit was updated. A locally modified backup remains at ${previous}`);
  const cleanup = mkdtempSync3(join8(dirname4(previous), ".agentkit-cleanup-"));
  const staged = join8(cleanup, "previous");
  renameSync3(previous, staged);
  try {
    rmSync5(journalFile);
  } catch (error) {
    try {
      renameSync3(staged, previous);
    } catch (restoreError) {
      throw new AggregateError([error, restoreError], `Could not remove the archive recovery journal or restore its backup at ${previous}`);
    }
    throw error;
  }
  rmSync5(cleanup, { recursive: true, force: true });
}
async function refreshAndFinalize(previous, journalFile, before, refresh, afterRefresh) {
  const status = refresh();
  if (status === 0) {
    await afterRefresh?.();
    finishArchive(previous, journalFile, before);
  }
  return status;
}
async function updateArchive(repo, state, options) {
  repo = join8(realpathSync5(dirname4(repo)), basename3(repo));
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
  if (options.target && journal && journal.version !== options.target) {
    throw new Error("Finish the pending Agentkit update before selecting another release.");
  }
  const effectiveTools = journal?.tools ?? (options.tools?.length ? options.tools : void 0);
  if (effectiveTools?.length && !validToolSelection([...effectiveTools])) {
    throw new Error("Invalid Agentkit archive host selection");
  }
  let publicationFailure;
  if (options.requireTools && !effectiveTools?.length) {
    throw new Error("Automatic update requires valid saved Agentkit host selections");
  }
  if (stat2(previous)) {
    if (!journal || !isArchiveInstall(previous))
      throw new Error(`Refusing to replace existing archive backup: ${previous}`);
    if (!stat2(repo)) {
      if (treeHash(previous) !== journal.before)
        throw new Error("Agentkit archive backup was locally modified");
      renameSync3(previous, repo);
    } else {
      if (installedVersion(repo) !== journal.version || treeHash(repo) !== journal.after) {
        throw new Error("Pending Agentkit archive update was locally modified");
      }
      await options.beforeApply?.();
      return refreshAndFinalize(previous, journalFile, journal.before, () => options.refresh(effectiveTools), options.afterRefresh);
    }
  }
  if (journal)
    rmSync5(journalFile);
  const current = installedVersion(repo);
  const source = options.source ?? official;
  const latest = await (options.target ? source.published(options.target) : source.latest());
  if (options.target && latest.version !== options.target)
    throw new Error("Release does not match the reviewed version.");
  if (!newer(latest.version, current))
    return 0;
  const scratch = mkdtempSync3(join8(dirname4(repo), ".agentkit-update-"));
  try {
    const beforeDir = join8(scratch, "current");
    const afterDir = join8(scratch, "next");
    mkdirSync4(beforeDir);
    mkdirSync4(afterDir);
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
    await options.validate(afterPackage, `v${latest.version}`);
    await options.beforeApply?.();
    const installer = createHash4("sha256").update(readFileSync4(join8(beforePackage, archiveEntry))).digest("hex");
    writeJournal(journalFile, {
      version: latest.version,
      before,
      after,
      installer,
      ...effectiveTools?.length ? { tools: [...effectiveTools] } : {}
    });
    const installed = stat2(repo);
    if (!installed?.isDirectory() || treeHash(repo) !== before || stat2(previous)) {
      throw new Error("Agentkit archive changed while preparing the update");
    }
    if (process.platform !== "win32")
      chmodSync3(afterPackage, installed.mode & 511);
    renameSync3(repo, previous);
    try {
      renameSync3(afterPackage, repo);
    } catch (error) {
      throw rollbackPublication(previous, repo, journalFile, error);
    }
    const status = await refreshAndFinalize(previous, journalFile, before, () => options.refresh(effectiveTools), options.afterRefresh);
    if (status !== 0)
      publicationFailure = new Error(`Agentkit archive host refresh failed with exit status ${status}`);
    return status;
  } catch (error) {
    publicationFailure = error;
    throw error;
  } finally {
    try {
      rmSync5(scratch, { recursive: true, force: true });
    } catch (cleanupError) {
      const message = `Could not remove Agentkit archive update scratch directory ${scratch}`;
      if (publicationFailure !== void 0)
        throw new AggregateError([publicationFailure, cleanupError], message);
      throw new Error(message, { cause: cleanupError });
    }
  }
}

// .typescript-build/src/installer/updates/writer-lock.mjs
import { existsSync as existsSync5, mkdirSync as mkdirSync5, mkdtempSync as mkdtempSync4, readdirSync as readdirSync5, renameSync as renameSync4, rmSync as rmSync6, rmdirSync as rmdirSync2, unlinkSync as unlinkSync2, writeFileSync as writeFileSync6 } from "node:fs";
import { basename as basename4, join as join9 } from "node:path";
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
    rmdirSync2(path);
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
  mkdirSync5(state, { recursive: true });
  const path = join9(state, "update.lock");
  const candidate = mkdtempSync4(join9(state, ".update-lock-"));
  const nonce = basename4(candidate);
  const owner = `${process.pid}-${nonce}`;
  return withCleanup(`update lock candidate at ${candidate}`, () => {
    writeFileSync6(join9(candidate, owner), "");
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        renameSync4(candidate, path);
        return {
          path,
          release: () => {
            unlinkSync2(join9(path, owner));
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
        previous = readdirSync5(path);
      } catch (error) {
        if (error.code !== "ENOENT")
          throw error;
        continue;
      }
      if (previous.some((marker3) => {
        const pid = /^(\d+)-\.update-lock-[a-zA-Z0-9]+$/.exec(marker3)?.[1];
        return !pid || Number(pid) < 1 || processRunning(Number(pid));
      }))
        return void 0;
      for (const marker3 of previous)
        rmSync6(join9(path, marker3), { force: true });
      removeEmptyLock(path);
    }
    return void 0;
  }, () => rmSync6(candidate, { recursive: true, force: true }));
}

// .typescript-build/src/installer/updates/control-releases.mjs
var checkPeriod = 60 * 60 * 1e3;
var maxResponse = 2 * 1024 * 1024;
var knownScopes = /* @__PURE__ */ new Set(["core", "feature:vault", "feature:obsidian", "feature:desloppify", ...tools.map((tool) => `tool:${tool}`)]);
function readControlRecord(file) {
  const stat3 = lstatSync7(file, { throwIfNoEntry: false });
  if (!stat3?.isFile() || stat3.size > maxResponse)
    return {};
  try {
    const data = JSON.parse(readFileSync5(file, "utf8"));
    return isRecord(data) ? data : {};
  } catch (error) {
    if (error instanceof SyntaxError)
      return {};
    throw error;
  }
}
function controlInstalledVersion(repo) {
  const manifest = readControlRecord(join10(repo, ".codex-plugin", "plugin.json"));
  return manifest.name === "agentkit" && typeof manifest.version === "string" && version(manifest.version) ? manifest.version : null;
}

// .typescript-build/src/installer/updates/control-update-jobs.mjs
import { createHash as createHash5, randomUUID } from "node:crypto";
import { dirname as dirname6, isAbsolute as isAbsolute5, join as join13, relative as relative3, resolve as resolve8, sep as sep3 } from "node:path";

// .typescript-build/hooks/telemetry/inventory.mjs
import { closeSync as closeSync2, constants as constants3, existsSync as existsSync6, fstatSync, lstatSync as lstatSync9, openSync as openSync2, readSync, readlinkSync as readlinkSync2, readdirSync as readdirSync6, realpathSync as realpathSync6, statSync as statSync5 } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename as basename5, dirname as dirname5, isAbsolute as isAbsolute4, join as join12, resolve as resolve7 } from "node:path";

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

// .typescript-build/hooks/telemetry/store.mjs
import { closeSync, lstatSync as lstatSync8, mkdirSync as mkdirSync6, openSync } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { join as join11 } from "node:path";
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
  const state = lstatSync8(path);
  if (state.isSymbolicLink() || (directory ? !state.isDirectory() : !state.isFile()) || process.platform !== "win32" && (state.uid !== process.getuid?.() || (state.mode & 63) !== 0)) {
    throw new Error(`unsafe telemetry state permissions: ${path}`);
  }
}
function lstatIfPresent(path) {
  try {
    return lstatSync8(path);
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT")
      return void 0;
    throw error;
  }
}
function openExistingStore(directory = join11(process.env.XDG_STATE_HOME ?? join11(homedir3(), ".local", "state"), "agentkit", "telemetry")) {
  if (!lstatIfPresent(directory))
    return void 0;
  requirePrivateState(directory, true);
  const path = join11(directory, "telemetry.sqlite");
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
  const entry2 = lstatSync9(path);
  if (!entry2.isFile() || entry2.size > sizeLimit)
    throw new RangeError("Unsafe inventory evidence");
  const file = openSync2(path, constants3.O_RDONLY | constants3.O_NONBLOCK);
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
  const actual = lstatSync9(target);
  const expected = statSync5(source);
  if (actual.isDirectory() && expected.isDirectory()) {
    const names2 = readdirSync6(target).filter((name) => !root || name !== ".agentkit-source").sort();
    const expectedNames = readdirSync6(source).sort();
    return names2.length === expectedNames.length && names2.every((name, i) => name === expectedNames[i] && matchesCopy(join12(target, name), join12(source, name), false));
  }
  return actual.isFile() && expected.isFile() && actual.size === expected.size && smallFile(target).equals(smallFile(source));
}
function projectionStatus(target, expectedSource) {
  try {
    const info = lstatSync9(target, { throwIfNoEntry: false });
    if (!info)
      return "missing";
    const source = info.isSymbolicLink() ? resolve7(dirname5(target), readlinkSync2(target)) : smallFile(join12(target, ".agentkit-source")).toString("utf8").trim();
    if (!isAbsolute4(source))
      return "unmanaged";
    if (!existsSync6(source) || !existsSync6(expectedSource) || realpathSync6(source) !== realpathSync6(expectedSource)) {
      return info.isSymbolicLink() && existsSync6(source) ? "unmanaged" : "drifted";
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
  const skills = readRecord2(join12(path, "config.json")).skills;
  const roots = isRecord(skills) && Array.isArray(skills.extra_paths) ? skills.extra_paths : [];
  return roots.filter((root) => typeof root === "string" && isAbsolute4(root)).map((root) => {
    try {
      return realpathSync6(root);
    } catch {
      return resolve7(root);
    }
  });
}
function targetSource(target) {
  try {
    return lstatSync9(target).isSymbolicLink() ? resolve7(dirname5(target), readlinkSync2(target)) : smallFile(join12(target, ".agentkit-source")).toString("utf8").trim();
  } catch {
    return void 0;
  }
}
function linkedCoreStatus(path, repo) {
  try {
    const root = join12(repo, "skills");
    const names2 = readdirSync6(root).filter((name) => statSync5(join12(root, name, "SKILL.md"), { throwIfNoEntry: false })?.isFile());
    const evidence = names2.map((name) => projectionStatus(join12(path, "skills", name), join12(root, name)));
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
    const settings = parse2(smallFile(join12(path, "config.toml")).toString("utf8"));
    const plugin = isRecord(settings.plugins) ? settings.plugins["agentkit@agentkit"] : void 0;
    if (!isRecord(plugin))
      return { status: "missing" };
    if (plugin.enabled === false)
      return { status: "disabled" };
    const source = isRecord(settings.marketplaces) ? settings.marketplaces.agentkit : void 0;
    if (!isRecord(source) || source.source_type !== "local" || typeof source.source !== "string" || !isAbsolute4(source.source) || realpathSync6(source.source) !== realpathSync6(repo))
      return { status: "unmanaged" };
    const cache = join12(path, "plugins", "cache", "agentkit", "agentkit");
    const versions = readdirSync6(cache).flatMap((name) => {
      const manifest = readRecord2(join12(cache, name, ".codex-plugin", "plugin.json"));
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
    const skillsRoot = join12(repo, "skills");
    const hasCrewCore = id === "crew" && crewRoots(path).includes(skillsRoot) && existsSync6(join12(skillsRoot, "design", "SKILL.md"));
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
    const manifest = readRecord2(join12(path, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"));
    if (manifest.name === "agentkit")
      version2 = packageVersion(manifest.version);
  }
  if (id === "claude") {
    const enabled = readRecord2(join12(path, "settings.json")).enabledPlugins;
    disabled = isRecord(enabled) && enabled["agentkit@agentkit"] === false;
    const plugins = readRecord2(join12(path, "plugins", "installed_plugins.json")).plugins;
    const entries = plugins?.["agentkit@agentkit"];
    if (Array.isArray(entries) && entries.length === 1 && typeof entries[0]?.installPath === "string" && existsSync6(entries[0].installPath)) {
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
  const recorded = readRecord2(join12(state, "installation.json")).repo ?? managedInstallationRoot(state);
  const configured = readRecord2(join12(state, "update-schedule.json")).repo;
  const skillsRoots = Object.entries(toolPaths).flatMap(([tool, path]) => {
    if (!path)
      return [];
    if (tool === "crew")
      return crewRoots(path).filter((root) => basename5(root) === "skills");
    const source = targetSource(join12(path, "skills", "design"));
    return source && isAbsolute4(source) && basename5(source) === "design" && basename5(dirname5(source)) === "skills" ? [dirname5(source)] : [];
  });
  const candidates = [recorded, configured, ...skillsRoots.map(dirname5), join12(home, ".agentkit")];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !isAbsolute4(candidate))
      continue;
    const manifest = readRecord2(join12(candidate, ".codex-plugin", "plugin.json"));
    if (manifest.name === "agentkit" && packageVersion(manifest.version))
      return realpathSync6(candidate);
  }
  return fallback;
}
function managedInstallationRoot(stateOverride) {
  const local = fileURLToPath(new URL("../../", import.meta.url));
  const paths = installPaths(local);
  const state = stateOverride ?? paths.state;
  const receipt = join12(state, "installation.json");
  try {
    const repo = lstatSync9(receipt, { throwIfNoEntry: false }) ? readRecord2(receipt).repo : ownsControlServiceLauncher({ ...paths, state }) ? local : void 0;
    if (typeof repo !== "string" || !isAbsolute4(repo))
      return;
    const manifest = readRecord2(join12(repo, ".codex-plugin", "plugin.json"));
    if (manifest.name !== "agentkit" || !packageVersion(manifest.version))
      return;
    const source = realpathSync6(repo);
    const worker = lstatSync9(join12(source, "hooks", "runtime", "install.mjs"));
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
  const repo = installationRoot(suppliedRepo, state, options.state ? dirname5(state) : paths.home, root);
  let detectedTools;
  try {
    if (!options.toolPaths)
      detectedTools = detectTools(paths);
  } catch {
  }
  const runtime = observedVersions(options.telemetry ?? join12(state, "telemetry"));
  const selection = readRecord2(join12(state, "plugins.json"));
  const selected = strings(selection.selected);
  const savedDelivery = readRecord2(join12(state, "delivery.json"));
  const resolvedDelivery = savedDelivery.resolved !== null && typeof savedDelivery.resolved === "object" ? savedDelivery.resolved : {};
  const savedProfiles = readRecord2(join12(state, "vault-profiles.json")).tools;
  const current = packageVersion(readRecord2(join12(repo, ".codex-plugin", "plugin.json")).version);
  const cachedPlugins = Object.entries(readRecord2(join12(state, "checkouts.json"))).flatMap(([id, value]) => {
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
      const detected = detectedTools?.has(id) ?? Boolean(path && existsSync6(path));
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
          const expected = join12(repo, "features", "obsidian");
          status = crewRoots(path).includes(expected) && existsSync6(join12(expected, "vault", "SKILL.md")) ? "enabled" : "missing";
        } else if (feature === "obsidian") {
          status = projectionStatus(join12(path, "skills", "vault"), join12(repo, "features", "obsidian", "vault"));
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

// .typescript-build/src/installer/updates/control-update-jobs.mjs
var uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
var jobFile = "control-release-update.json";
var lifetime = 2 * 60 * 1e3;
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
function controlUpdateResults(context) {
  return enrolledTools(context).map((tool) => ({
    id: tool.id,
    name: names[tool.id],
    state: tool.status,
    version: tool.version?.value ?? null,
    observed: tool.runningVersion?.value ?? null
  }));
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

// .typescript-build/src/installer/updates/update.mjs
import { spawnSync as spawnSync2 } from "node:child_process";
import { createHash as createHash6 } from "node:crypto";
import { lstatSync as lstatSync10, mkdirSync as mkdirSync7, mkdtempSync as mkdtempSync5, readFileSync as readFileSync6, realpathSync as realpathSync7, renameSync as renameSync5, rmSync as rmSync7, writeFileSync as writeFileSync7 } from "node:fs";
import { tmpdir } from "node:os";
import { dirname as dirname7, join as join14 } from "node:path";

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
function tagFile(checkout, tag, file) {
  const paths = run("git", [...checkout, "--literal-pathspecs", "ls-tree", "-r", "--name-only", tag, "--", file]);
  if (!paths.split(/\r?\n/).includes(file))
    return void 0;
  return run("git", [...checkout, "show", `${tag}:${file}`]);
}
function checkAutomaticInstaller(tag, installer, required, dependencies) {
  const stage = mkdtempSync5(join14(realpathSync7(tmpdir()), "agentkit-upgrade-check-"));
  withCleanup(`automatic installer check at ${stage}`, () => {
    const stagedEntry = join14(stage, entry);
    mkdirSync7(dirname7(stagedEntry), { recursive: true });
    writeFileSync7(stagedEntry, installer);
    for (const { file, contents } of dependencies) {
      const target = join14(stage, file);
      mkdirSync7(dirname7(target), { recursive: true });
      writeFileSync7(target, contents);
    }
    writeFileSync7(join14(stage, ".node-version"), required + "\n");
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
    const options = /^Options: (.*)$/m.exec(check.stdout)?.[1]?.trim().split(/\s+/) ?? [];
    for (const flag of ["--refresh-native", "--run-auto-update"]) {
      if (!options.includes(flag))
        throw new Error(`${tag} installer does not support ${flag}`);
    }
  }, () => rmSync7(stage, { recursive: true, force: true }));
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
function installRelease(repo, git, tag, commit, options, lock, plan = prepareRelease(git, tag, commit, options.automatic)) {
  const { native, canRefresh } = plan;
  run("git", [...git, "checkout", "--no-overwrite-ignore", "--detach", commit]);
  const args = native && lock ? ["--import", lock.preload] : [];
  args.push(join14(repo, native ? entry : "install.sh"));
  if (native && options.tools?.length)
    args.push("--tools", options.tools.join(","));
  if (options.automatic || canRefresh)
    args.push("--refresh-native");
  const result = spawnSync2(native ? process.execPath : "sh", args, {
    ...options.environment ? { env: options.environment } : {},
    cwd: repo,
    stdio: options.automatic ? ["ignore", "inherit", "inherit"] : "inherit",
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
function readPending(path, repo) {
  const info = lstatSync10(path, { throwIfNoEntry: false });
  if (!info)
    return void 0;
  if (!info.isFile() || info.isSymbolicLink())
    throw new Error(`Invalid pending Agentkit update record: ${path}`);
  const text = readFileSync6(path, "utf8");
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
  const folder = mkdtempSync5(join14(dirname7(path), ".pending-update-"));
  withCleanup(`pending update publication at ${path}`, () => {
    const pending = join14(folder, "record.json");
    writeFileSync7(pending, JSON.stringify(record) + "\n", { flag: "wx", mode: 384 });
    renameSync5(pending, path);
  }, () => rmSync7(folder, { recursive: true, force: true }));
}
async function installWithPendingUpdate(path, record, install, afterRefresh) {
  if (path && record)
    writePending(path, record);
  const status = install();
  if (status === 0) {
    await afterRefresh?.();
    if (path && record)
      rmSync7(path, { force: true });
  }
  return status;
}
function pendingPath(state, gitDirectory) {
  return join14(state, `pending-update-${createHash6("sha256").update(gitDirectory).digest("hex")}`);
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
  const existing = readPending(pending, realpathSync7(repo));
  const legacyRetry = existing?.version === 0 && existing.commit === head;
  const pendingRelease = existing?.version === 1 ? releases2.find(({ commit }) => commit === existing.commit) : void 0;
  if (existing?.version === 1 && !pendingRelease)
    throw new Error("Pending Agentkit update release is no longer published");
  if (reviewed && pendingRelease && pendingRelease.tag !== latest.tag) {
    throw new Error("Finish the pending Agentkit update before selecting another release.");
  }
  const newer2 = compareVersions(latest.version, current.version) > 0;
  if (!newer2 && existing?.version !== 1 && !legacyRetry)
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
  return installWithPendingUpdate(pending, { version: 1, repo: realpathSync7(repo), commit: target.commit, tools: [...selectedTools] }, () => installRelease(repo, git, target.tag, target.commit, releaseOptions, lock, plan), reviewed?.afterRefresh);
}
async function update(repo, options = {}) {
  const { automatic, state, tools: tools2 } = options;
  const environment = options.profiles ? { ...process.env, ...options.profiles } : void 0;
  if (automatic && !state)
    throw new Error("Automatic updates require installer state");
  if (options.reviewed && (!automatic || !version(options.reviewed.version)))
    throw new Error("Invalid reviewed Agentkit update.");
  const lock = state ? acquireWriterLock(state) : void 0;
  if (state && !lock) {
    if (options.reviewed)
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
    const selectedTools = automaticContext ? options.loadTools() ?? tools2 ?? [] : tools2 ?? [];
    if (options.archive || isArchiveInstall(repo)) {
      if (!state || !lock)
        throw new Error("Agentkit archive updates require installer state");
      return rememberStatus(await updateArchive(repo, state, {
        ...options.archiveSource ? { source: options.archiveSource } : {},
        ...selectedTools.length ? { tools: selectedTools } : {},
        ...automaticContext && !options.reviewed ? { requireTools: true } : {},
        ...options.reviewed ? {
          target: options.reviewed.version,
          beforeApply: options.reviewed.beforeApply,
          afterRefresh: options.reviewed.afterRefresh
        } : {},
        validate(folder, tag) {
          const required = readFileSync6(join14(folder, ".node-version"), "utf8").trim();
          if (!supportsNode(required))
            throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
          const manifest = readFileSync6(join14(folder, installerDependencyManifest), "utf8");
          const dependencies = parseInstallerDependencies(manifest).map((file) => ({
            file,
            contents: readFileSync6(join14(folder, file), "utf8")
          }));
          checkAutomaticInstaller(tag, readFileSync6(join14(folder, entry), "utf8"), required, dependencies);
        },
        refresh(savedTools) {
          const refreshTools2 = savedTools ?? selectedTools;
          if (options.reviewed && refreshTools2.length === 0)
            return 0;
          if (automaticContext && !validToolSelection(refreshTools2)) {
            throw new Error("Automatic updates require valid saved Agentkit host selections");
          }
          const args = ["--import", lock.preload, join14(repo, entry), "--refresh-native"];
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
      return rememberStatus(await automaticUpdate(repo, git, automaticContext.state, automaticContext.lock, selectedTools, environment, options.reviewed));
    const published = publishedReleases(git);
    const latest = latestPublishedRelease(git, published);
    const pending = state ? pendingPath(state, realpathSync7(repo)) : void 0;
    const existing = pending ? readPending(pending, realpathSync7(repo)) : void 0;
    const target = existing?.version === 1 ? published.find(({ commit }) => commit === existing.commit) : latest;
    if (!target && !existing)
      throw new Error("No published stable Agentkit release found on origin/main");
    if (!target)
      throw new Error("Pending Agentkit update release is no longer published");
    const refreshTools = existing?.version === 1 ? existing.tools : tools2 ?? [];
    const plan = prepareRelease(git, target.tag, target.commit, false);
    const shouldJournal = Boolean(pending && (existing?.version === 1 || plan.canRefresh && validToolSelection(refreshTools)));
    const status = await installWithPendingUpdate(shouldJournal ? pending : void 0, shouldJournal ? { version: 1, repo: realpathSync7(repo), commit: target.commit, tools: [...refreshTools] } : void 0, () => installRelease(repo, git, target.tag, target.commit, { automatic: false, tools: refreshTools, environment }, lock, plan));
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

// .typescript-build/src/installer/updates/control-update-entry.mjs
async function checkControlHealth(serviceState) {
  const deadline = Date.now() + 15e3;
  while (Date.now() < deadline) {
    try {
      const url = new URL(await requestServiceOpen(serviceState));
      const credential = /^#launch-([a-f0-9]{64})$/.exec(url.hash)?.[1];
      if (!credential)
        throw new Error("Missing Control launch credential.");
      const options = { signal: AbortSignal.timeout(2e3), redirect: "error" };
      const handshake = await fetch(new URL("/api/session/exchange", url.origin), {
        ...options,
        method: "POST",
        headers: { "content-type": "application/json", origin: url.origin },
        body: JSON.stringify({ credential })
      });
      const session = handshake.ok ? await handshake.json() : null;
      if (!isRecord(session) || typeof session.token !== "string" || !/^[a-f0-9]{64}$/.test(session.token)) {
        throw new Error("Control did not accept a new session.");
      }
      const inventory = await fetch(new URL("/api/inventory", url.origin), {
        ...options,
        headers: { authorization: `Bearer ${session.token}` }
      });
      await inventory.body?.cancel();
      if (inventory.ok)
        return;
    } catch {
    }
    await delay(250);
  }
  throw new Error("Agentkit Control did not accept an authenticated connection after restart.");
}
function realRuntime(context) {
  const paths = { ...installPaths(context.repo), state: context.state };
  const state = process.platform === "win32" ? dashboardServiceDirectory() : join15(paths.state, "dashboard-service");
  let startAtLogin;
  return {
    status: async () => Boolean((await controlServiceAction("status", paths))?.installed),
    stop: async () => {
      startAtLogin = (await readControlServiceSettings(paths)).startAtLogin;
      await controlServiceAction("stop", paths);
    },
    start: async () => {
      startAtLogin ??= (await readControlServiceSettings(paths)).startAtLogin;
      if (startAtLogin !== false) {
        await controlServiceAction("repair", paths);
        return;
      }
      if (process.platform === "darwin")
        await setControlServiceStartup(true, paths);
      try {
        await controlServiceAction("repair", paths);
      } finally {
        await setControlServiceStartup(false, paths);
      }
    },
    healthy: () => checkControlHealth(state),
    reopen: () => {
      const definition = controlServiceDefinition(paths);
      const child = spawn(definition.program, [definition.launcher, "--open"], {
        cwd: dirname8(context.repo),
        detached: true,
        windowsHide: true,
        stdio: "ignore"
      });
      child.on("error", () => {
      });
      child.unref();
    }
  };
}
async function runControlUpdateJob(context, id, runtime = realRuntime(context), updater = update) {
  const job = readControlUpdateJob(context, id);
  if (!job || job.status !== "queued")
    return;
  const running = { ...job, status: "running", updatedAt: Date.now(), pid: process.pid };
  writeControlUpdateJob(context, running);
  let interrupted = false;
  let healthy = false;
  let entered = false;
  try {
    const installedService = await runtime.status();
    const status = await updater(context.repo, {
      automatic: true,
      state: context.state,
      loadTools: () => job.tools,
      reviewed: {
        version: job.version,
        beforeApply: async () => {
          if (controlUpdateBaseline(context) !== job.baseline)
            throw new Error("Agentkit changed after the review.");
          entered = true;
          if (!installedService)
            return;
          interrupted = true;
          await runtime.stop();
        },
        afterRefresh: async () => {
          if (!interrupted)
            return;
          await runtime.start();
          await runtime.healthy();
          healthy = true;
        }
      }
    });
    const installed = controlInstalledVersion(context.repo);
    if (status !== 0 && installed === job.version) {
      throw new Error(`Agentkit ${job.version} is installed, but integration setup did not finish. Retry the update.`);
    }
    if (status !== 0 || installed !== job.version) {
      throw new Error("The reviewed release was not installed.");
    }
    if (!entered && job.version !== job.installed) {
      throw new Error("Another Agentkit updater installed the reviewed release before this job started.");
    }
    if (!entered && installedService && job.version === job.installed) {
      await runtime.start();
      await runtime.healthy();
      healthy = true;
    }
    writeControlUpdateJob(context, {
      ...running,
      status: "done",
      updatedAt: Date.now(),
      results: controlUpdateResults(context),
      message: "Agentkit was updated. Check each integration for follow-up."
    });
    if (healthy && !job.background)
      runtime.reopen();
  } catch (error) {
    let restartError;
    if (interrupted && !healthy) {
      try {
        await runtime.start();
        await runtime.healthy();
        healthy = true;
      } catch (failure) {
        restartError = failure;
      }
    }
    const message = restartError === void 0 ? recoveryDiagnostic(error) : `${recoveryDiagnostic(error)} Control could not restart. Use the independent repair launcher.`;
    writeControlUpdateJob(context, {
      ...running,
      status: "failed",
      updatedAt: Date.now(),
      results: controlUpdateResults(context),
      message
    });
    if (healthy && !job.background)
      runtime.reopen();
  }
}
if (import.meta.main) {
  const [repo, state, id, task, ...extra] = process.argv.slice(2);
  const windows = process.platform === "win32";
  const directory = dirname8(fileURLToPath2(import.meta.url));
  if (!repo || !state || !id || extra.length || (windows ? task !== id : task !== void 0) || realpathSync8(state) !== state || dirname8(directory) !== join15(state, "control-update-worker")) {
    throw new Error("Invalid Control update worker arguments.");
  }
  const environment = readControlRecord(join15(directory, "environment.json"));
  for (const key of [
    "XDG_STATE_HOME",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "CODEX_HOME",
    "CLAUDE_CONFIG_DIR",
    "VIBE_HOME",
    "FREEHAND_HOME",
    "LOCALAPPDATA",
    "KIRO_HOME",
    "KIRO_AGENT_CONFIG_DIR"
  ]) {
    const value = environment[key];
    if (typeof value === "string" && isAbsolute6(value))
      process.env[key] = value;
  }
  try {
    await runControlUpdateJob({ repo, state }, id);
  } finally {
    if (task)
      try {
        deleteControlWorkerTask("update", task);
      } catch {
      }
    try {
      rmSync8(directory, { recursive: true, force: true });
    } catch {
    }
  }
}
export {
  runControlUpdateJob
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
