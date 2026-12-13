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
      const [path, argument] = match[0].replace(/#! ?/, "").split(" ");
      const binary = path.split("/").pop();
      if (binary === "env") {
        return argument;
      }
      return argument ? `${binary} ${argument}` : binary;
    };
  }
});

// .typescript-build/hooks/runtime/control-jobs.mjs
import { createHash as createHash2, randomUUID } from "node:crypto";
import { lstatSync as lstatSync4, mkdirSync as mkdirSync2, readFileSync as readFileSync4, renameSync as renameSync3, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join5 } from "node:path";

// .typescript-build/hooks/runtime/tool-paths.mjs
import { existsSync, realpathSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, parse as parse2, relative, resolve, sep } from "node:path";

// node_modules/cross-spawn/src/util/command.js
var isWin = process.platform === "win32";

// node_modules/cross-spawn/src/util/shebang.js
var import_shebang_command = __toESM(require_shebang_command(), 1);

// node_modules/cross-spawn/src/parse.js
var isWin2 = process.platform === "win32";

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
  if (profile === parse2(profile).root || within(resolved(home), profile) || profile === resolved(join(home, ".kiro")))
    return void 0;
  return profile;
}
function profileHome(home, value, fallback) {
  if (!value)
    return fallback;
  if (value === "~")
    return home;
  if (value.startsWith("~/") || value.startsWith(`~${sep}`))
    return resolve(home + value.slice(1));
  return resolve(value);
}
var tools = ["codex", "claude", "kiro-ide", "kiro-cli", "crew", "cursor", "kilo", "opencode", "vibe", "freehand", "pi"];
function installPaths(repo) {
  const home = homedir();
  const env = process.env;
  const config = resolve(env.XDG_CONFIG_HOME ?? join(home, ".config"));
  const state = join(resolve(env.XDG_STATE_HOME ?? join(home, ".local", "state")), "agentkit");
  const data = join(resolve(env.XDG_DATA_HOME ?? join(home, ".local", "share")), "agentkit");
  const codex = resolve(env.CODEX_HOME ?? join(home, ".codex"));
  const claude = resolve(env.CLAUDE_CONFIG_DIR ?? join(home, ".claude"));
  const vibe = profileHome(home, env.VIBE_HOME, join(home, ".vibe"));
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
    freehand: resolve(env.FREEHAND_HOME || join(home, ".freehand")),
    pi: profileHome(home, env.PI_CODING_AGENT_DIR, join(home, ".pi", "agent"))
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
var ReportableError = class extends Error {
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
  const hostFiles = choice.tool === "codex" ? ["config.toml", "AGENTS.md"] : choice.tool === "claude" ? ["settings.json", "CLAUDE.md"] : choice.tool === "vibe" || choice.tool === "freehand" || choice.tool === "pi" ? ["AGENTS.md"] : choice.tool === "crew" ? ["config.json"] : [];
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
    if (choice.tool === "codex" || choice.tool === "claude" || choice.tool === "cursor" || choice.tool === "crew" || choice.tool === "kilo" || choice.tool === "opencode" || choice.tool === "vibe" || choice.tool === "freehand" || choice.tool === "pi") {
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
var heldOpen = /* @__PURE__ */ new Set(["EPERM", "EBUSY", "EACCES"]);
function replaceJobFile(pending, path, rename = renameSync3, waitMs = 2e3) {
  const deadline = Date.now() + waitMs;
  for (let renamed = false; !renamed; ) {
    try {
      rename(pending, path);
      renamed = true;
    } catch (error) {
      if (!heldOpen.has(String(error.code)) || Date.now() >= deadline) {
        rmSync3(pending, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}
function saveJob(context, job) {
  const path = file(context, job.id, "job", true);
  const pending = `${path}.${randomUUID()}.tmp`;
  writeFileSync3(pending, JSON.stringify({ ...job, updatedAt: Date.now(), ...job.status === "running" ? { pid: process.pid } : {} }), { flag: "wx", mode: 384 });
  replaceJobFile(pending, path);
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
  replaceJobFile,
  runVaultJob,
  vaultJobContext
};
