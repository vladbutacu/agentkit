import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { parse } from "smol-toml";
import { executable } from "../../../hooks/runtime/process.mts";
import { isRecord } from "../../../hooks/runtime/value.mts";
import { readControlRecord } from "./control-releases.mts";
import { compareVersions, version } from "./releases.mts";
import type { WriterLock } from "./writer-lock.mts";
import type { Tool } from "../paths.mts";

type Source = { bin: string; npm?: string; brew?: string[]; uv?: string; app?: string; help: string };
const sources: Record<Tool, Source> = {
  codex: { bin: "codex", npm: "@openai/codex", brew: ["codex"], help: "Check the Codex CLI installation." },
  claude: { bin: "claude", npm: "@anthropic-ai/claude-code", brew: ["claude-code", "claude-code@latest"], help: "Run claude doctor to check the installation." },
  "kiro-ide": { bin: "kiro", app: "Kiro", brew: ["kiro"], help: "Check for updates in Kiro IDE." },
  "kiro-cli": { bin: "kiro-cli", brew: ["kiro-cli"], help: "For native installs, run kiro-cli update --check." },
  crew: { bin: "kirocrew", uv: "kirocrew", app: "KiroCrew", help: "Use Kiro Crew’s updater or its original release channel." },
  cursor: { bin: "cursor", app: "Cursor", brew: ["cursor", "grok-build-app"], help: "Check for updates in Cursor." },
  kilo: { bin: "kilo", npm: "@kilocode/cli", brew: ["kilo"], help: "Check the Kilo CLI installer or your editor’s Extensions page." },
  opencode: { bin: "opencode", npm: "opencode-ai", brew: ["opencode"], help: "Check the original OpenCode installer." },
  vibe: { bin: "vibe", uv: "mistral-vibe", brew: ["mistral-vibe"], help: "Check the Python environment that installed Mistral Vibe." },
  freehand: { bin: "freehand", uv: "freehand-ai", help: "For uv installs, run freehand update." },
  pi: { bin: "pi", npm: "@earendil-works/pi-coding-agent", brew: ["pi-coding-agent"], help: "Check the original Pi installer." },
};

export type Installation = {
  tool: Tool; path: string; manager: string; installed?: string; latest?: string; message?: string; npx?: string;
  command?: string[]; identity?: string; owner?: string; followsChannel?: boolean; manualUpdate?: boolean; failed?: boolean;
};

const run = promisify(execFile);
function managerEnvironment(program: string) {
  return { ...process.env, PATH: [dirname(program), process.env.PATH].join(delimiter) };
}

async function output(program: string, args: string[], manager = program) {
  const result = run(program, args, { timeout: 12_000, env: managerEnvironment(manager), cwd: homedir(), windowsHide: true, encoding: "utf8" });
  result.child.stdin?.end();
  return (await result).stdout.trim();
}

export async function upgrade(command: string[], lock: WriterLock) {
  // execve preserves the registered PID if Control exits during installation.
  const worker = "const args = process.argv.slice(1); process.execve(args[0], args, process.env)";
  const result = run(process.execPath, ["--import", lock.preload, "-e", worker, "--", ...command], {
    timeout: 300_000, cwd: homedir(), windowsHide: true, env: { ...managerEnvironment(command[0]!), HOMEBREW_NO_INSTALL_CLEANUP: "1" },
  });
  result.child.stdin?.end();
  try { await result; }
  finally { if (result.child.pid) lock.releaseChild(result.child.pid); }
}

async function remote(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok || !response.body) throw new Error("Release check failed");
  let size = 0;
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) {
    if ((size += chunk.length) > 2_000_000) throw new Error("Release response too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString().trim();
}

function canonical(path: string) {
  try { return realpathSync(path); } catch { return ""; }
}

function identity(path: string) {
  const s = statSync(path);
  return [canonical(path), s.dev, s.ino, s.mtimeMs, s.size].join(":");
}

function writable(path: string) {
  try { accessSync(path, constants.W_OK); return true; } catch { return false; }
}

function checked(row: Installation, installed: string, latest: string, command: string[], owner: string, blocked?: string, releaseComparison?: number): Installation {
  const from = typeof installed === "string" && version(installed);
  const to = typeof latest === "string" && version(latest);
  const comparison = releaseComparison ?? (from && to ? compareVersions(to, from) : undefined);
  if (comparison === undefined) throw new Error("Unrecognized release");
  const manual = comparison > 0 && !process.execve;
  const message = blocked || (manual ? "Update using the original installer." : undefined) ||
    (comparison < 0 ? "Newer than the published release" : comparison === 0 ? "Up to date" : undefined);
  if (manual) row.manualUpdate = true;
  const provider = row.owner ?? row.manager;
  const followsChannel = !command.some(arg => arg === latest || arg.endsWith("@" + latest) || arg.endsWith("==" + latest));
  return { ...row, installed, latest, message, owner: provider, ...(!message && { command, identity: owner, followsChannel }) };
}

function brewComparison(installed: string, latest: string, formula: boolean) {
  const parse = (value: string) => {
    const parts = value.split(formula ? "_" : ",");
    const upstream = version(parts[0]!);
    if (!upstream || parts.length > 2 || parts[1] === "") throw new Error("Unrecognized release");
    return { upstream, build: parts[1] ?? "0" };
  };
  const from = parse(installed);
  const to = parse(latest);
  const change = compareVersions(to.upstream, from.upstream);
  if (change || from.build === to.build) return change;
  // Cask builds may be opaque commit identifiers. Homebrew decides which to install.
  if (!/^\d+$/.test(from.build) || !/^\d+$/.test(to.build)) return 1;
  return BigInt(to.build) > BigInt(from.build) ? 1 : -1;
}

async function homebrew(row: Installation, source: Source, real: string, brew: string, localOnly: boolean) {
  const prefix = dirname(dirname(brew));
  const [room, name, revision] = relative(prefix, real).split(sep);
  const renamed = row.tool === "cursor" && real.includes("/Grok Build.app/");
  const app = renamed || source.app && real.includes(`/${source.app}.app/`);
  const token = renamed ? "grok-build-app" : app ? source.brew?.[0] : name;
  if (!token || !source.brew?.includes(token) || (!app && room !== "Caskroom" && room !== "Cellar")) return;
  const formula = room === "Cellar";
  const root = join(prefix, formula ? "Cellar" : "Caskroom", token);
  if (formula && canonical(join(prefix, "var/homebrew/linked", token)) !== join(root, revision!)) return;
  const receipt = join(root, formula ? revision! : ".metadata", "INSTALL_RECEIPT.json");
  const info = readControlRecord(receipt).source;
  if (!isRecord(info) || info.tap !== (formula ? "homebrew/core" : "homebrew/cask")) return;
  const installed = formula ? revision : typeof info.version === "string" ? info.version : undefined;
  if (typeof installed !== "string" || (!app && !formula && installed !== revision)) return;
  if (app) {
    const bundle = real.slice(0, real.indexOf(".app/") + 4);
    if (canonical(join(root, installed, basename(bundle))) !== bundle) return;
    const manifest = join(bundle, "Contents/Resources/app/package.json");
    if (readControlRecord(manifest).version !== installed.split(",")[0]) return;
    const build = installed.split(",")[1];
    if (build) {
      const commit = readControlRecord(join(dirname(manifest), "product.json")).commit;
      if (commit !== build && await output("/usr/bin/plutil", ["-extract", "CFBundleVersion", "raw",
        join(bundle, "Contents/Info.plist")]) !== build) {
        return { ...row, manager: "Homebrew", failed: true, message: "The app build differs from its Homebrew receipt. Check the installation." };
      }
    }
  }
  row.owner = root;
  row.manager = "Homebrew";
  row.installed = installed;
  if (localOnly) return row;
  const kind = formula ? "formula" : "cask";
  const data = JSON.parse(await remote(`https://formulae.brew.sh/api/${kind}/${token}.json`));
  const latest = formula ? data.versions.stable + (data.revision ? "_" + data.revision : "") : data.version;
  const comparison = brewComparison(installed, latest, formula);
  const pinned = existsSync(join(prefix, "var/homebrew", formula ? "pinned" : "pinned_casks", token)) || info.spec === "head";
  return checked(row, installed, latest, [brew, "upgrade", "--" + kind, token], identity(receipt),
    pinned ? "Pinned in Homebrew" : !writable(root) ? "Update in Homebrew with write access." : undefined, comparison);
}

async function npmInstall(row: Installation, source: Source, real: string, npm: string, localOnly: boolean, prefix: string[]) {
  const name = source.npm!;
  const modules = await output(npm, ["root", "-g", ...prefix]);
  if (!isAbsolute(modules)) return;
  const root = join(realpathSync(modules), name);
  const pkg = readControlRecord(join(root, "package.json"));
  if (pkg.name !== name || typeof pkg.version !== "string" || canonical(root) !== root) return;
  const entry = isRecord(pkg.bin) ? pkg.bin[source.bin] : pkg.bin;
  if (typeof entry !== "string" || canonical(join(root, entry)) !== real || !real.startsWith(root + sep)) return;
  row.manager = "npm";
  row.installed = pkg.version;
  const scope = name.startsWith("@") ? name.split("/")[0] : undefined;
  const config = (key: string) => output(npm, ["config", "get", key, "--global", ...prefix]);
  const scoped = scope && await config(scope + ":registry");
  const registry = scoped && scoped !== "undefined" ? scoped : await config("registry");
  const official = "https://registry.npmjs.org/";
  if (registry !== official || !version(pkg.version)) {
    return { ...row, message: "Verify the package source and version in npm before updating." };
  }
  row.owner = root + ":" + registry;
  const flags = ["--global", "--registry=" + registry, ...prefix];
  if (scope) flags.push("--" + scope + ":registry=" + registry);
  const latest = localOnly ? pkg.version : await output(npm, ["view", name + "@latest", "version", ...flags]);
  // Global npm installs do not normally retain a lockfile. Compare the installed
  // files to the published package before allowing a registry replacement.
  if (await output(npm, ["diff", "--diff=file:" + root, "--diff=" + name + "@" + pkg.version,
    "--diff-name-only", "--ignore-scripts", ...flags, ...(localOnly ? ["--offline"] : [])])) {
    return { ...row, failed: true, message: "Installed files differ from the npm release. Review them before updating." };
  }
  if (localOnly || latest === pkg.version) {
    // The launcher package may delegate to a separate platform dependency.
    const actual = await output(real, ["--version"], npm);
    if (!actual.split(/\s+/).includes(pkg.version)) {
      return { ...row, failed: true, message: "The executable version differs from the npm package. Check the installation." };
    }
    if (localOnly) return row;
  }
  return checked(row, pkg.version, latest, [npm, "install", name + "@" + latest, ...flags], identity(join(root, "package.json")),
    !writable(root) || !writable(dirname(root)) ? "Update with npm using a writable global prefix." : undefined);
}

async function uvInstall(row: Installation, source: Source, real: string, uv: string, localOnly: boolean) {
  const name = source.uv!;
  const dir = await output(uv, ["tool", "dir"]);
  if (!isAbsolute(dir) || canonical(join(dir, name, "bin", source.bin)) !== real) return;
  const receipt = join(dir, name, "uv-receipt.toml");
  const text = readFileSync(receipt, "utf8");
  const tool = parse(text).tool;
  if (!isRecord(tool) || !Array.isArray(tool.requirements) || tool.requirements.length !== 1) return;
  const req = tool.requirements[0];
  if (!isRecord(req) || req.name !== name || Object.keys(req).some(key => key !== "name" && key !== "git")) return;
  if (Object.keys(process.env).some(key => /^UV_(?:.*INDEX.*|FIND_LINKS|CONFIG_FILE)$/.test(key))) return;
  if (tool.options && (!isRecord(tool.options) || Object.keys(tool.options).some(key =>
    key !== "native-tls" && key !== "system-certs" && !(name === "kirocrew" && key === "index")))) return;
  const git = name === "freehand-ai" && req.git === "https://github.com/microsoft/FreeHand";
  if (req.git && !git) return;
  const list = await output(uv, ["tool", "list", "--color", "never"]);
  const installed = list.split("\n").find(line => line.startsWith(name + " v"))?.split(" v")[1]?.split(" ")[0];
  if (!installed) return;
  row.manager = "uv";
  row.installed = installed;
  const index = "https://updates.crew.kiro.dev/feed/stable/";
  if (name === "kirocrew") {
    // The PyPI project of the same name is unrelated.
    if (!isRecord(tool.options) || !Array.isArray(tool.options.index) || tool.options.index.length !== 1 ||
        !isRecord(tool.options.index[0]) || tool.options.index[0].url !== index + "simple/") return;
  }
  row.owner = receipt + (git ? ":git" : ":index");
  if (localOnly) return row;
  let latest;
  if (name === "kirocrew") {
    latest = JSON.parse(await remote(index + "latest-cli.json")).version;
  } else if (git) {
    latest = (await remote("https://raw.githubusercontent.com/microsoft/FreeHand/main/src/freehand/__init__.py"))
      .match(/^__version__ = "([\d.]+)"/m)?.[1];
  } else {
    latest = JSON.parse(await remote(`https://pypi.org/pypi/${name}/json`)).info.version;
  }
  return checked(row, installed, latest, [uv, "tool", "upgrade", git ? name : name + "==" + latest, "--no-config"], identity(receipt),
    !writable(dir) ? "Update using the owner of the uv installation." : undefined);
}

async function native(row: Installation, real: string, localOnly: boolean) {
  const local = join(homedir(), ".local");
  if (row.tool === "claude" && dirname(real) === join(local, "share/claude/versions") &&
      canonical(join(local, "bin/claude")) === real) {
    const settings = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "settings.json");
    const config = existsSync(settings) ? JSON.parse(readFileSync(settings, "utf8")) : {};
    const channel = config.autoUpdatesChannel ?? "latest";
    if (!["stable", "latest"].includes(channel) || process.env.CLAUDE_CODE_MAX_VERSION || process.env.DISABLE_AUTOUPDATER) return;
    row.installed = basename(real);
    row.manager = "Claude Code · " + channel;
    if (localOnly) return { ...row, owner: row.manager };
    const latest = await remote("https://downloads.claude.ai/claude-code-releases/" + channel);
    return checked(row, row.installed, latest, [real, "update"], channel, !writable(dirname(real)) ? "Check installation permissions." : undefined);
  }
  if (row.tool === "opencode" && real === join(homedir(), ".opencode/bin/opencode")) {
    row.manager = "OpenCode";
    row.installed = await output(real, ["--version"]);
    if (localOnly) return { ...row, owner: row.manager };
    const latest = JSON.parse(await remote("https://api.github.com/repos/anomalyco/opencode/releases/latest")).tag_name.replace(/^v/, "");
    return checked(row, row.installed, latest, [real, "upgrade", latest, "--method", "curl"], real,
      !writable(dirname(real)) ? "Check installation permissions." : undefined);
  }
  if (row.tool === "kiro-cli" && real === join(local, "bin/kiro-cli")) {
    row.manager = "Kiro CLI";
    const installed = (await output(real, ["--version"])).match(/\b\d+\.\d+\.\d+\b/)?.[0];
    if (localOnly) return { ...row, owner: row.manager, installed };
    const check = await output(real, ["update", "--check"]);
    const latest = /up.to.date/i.test(check) ? installed : check.match(/(?:available|latest|to)\D*(\d+\.\d+\.\d+)/i)?.[1];
    if (installed && latest) return checked(row, installed, latest, [real, "update"], real,
      !writable(dirname(real)) ? "Check installation permissions." : undefined);
  }
}

function candidates(source: Source, dirs: string[]) {
  const paths = new Map<string, string>();
  for (const dir of dirs) {
    const path = executable(source.bin, dir);
    const real = path && canonical(path);
    if (real && !paths.has(real)) paths.set(real, path!);
  }
  if (source.app && process.platform === "darwin" && dirs.includes("/usr/bin")) {
    for (const dir of ["/Applications", join(homedir(), "Applications")]) {
      const app = join(dir, source.app + ".app");
      if (existsSync(app) && ![...paths.keys()].some(path => path.startsWith(app + sep))) {
        const file = join(app, "Contents/Info.plist");
        if (existsSync(file)) paths.set(file, file);
      }
    }
  }
  return paths;
}

function searchDirectories() {
  const home = homedir();
  const path = (process.env.PATH ?? "").split(delimiter).filter(isAbsolute);
  const npmBins = new Set<string>();
  const dirs = new Set([...path,
    join(home, ".local/bin"), join(home, ".opencode/bin"), join(home, ".npm-global/bin"), join(home, ".volta/bin")]);
  const versions = join(process.env.NVM_DIR || join(home, ".nvm"), "versions/node");
  if (isAbsolute(versions) && existsSync(versions)) {
    try {
      for (const entry of readdirSync(versions)) {
        if (!/^v\d+\.\d+\.\d+$/.test(entry)) continue;
        const bin = join(versions, entry, "bin");
        dirs.add(bin);
        npmBins.add(bin);
      }
    } catch { /* An unreadable version directory must not hide PATH installations. */ }
  }
  return { dirs: [...dirs], path, npmBins };
}

export async function inspectTool(tool: Tool, localOnly = false, selectedPath?: string): Promise<Installation[]> {
  const source = sources[tool];
  const { dirs, path: trusted, npmBins } = searchDirectories();
  const paths = candidates(source, dirs);
  if (!paths.size) return [{ tool, path: "", manager: "Not found", message: source.help,
    ...(source.npm && { npx: "npx " + source.npm + "@latest" }) }];
  const search = trusted.join(delimiter);
  if (selectedPath) for (const [real, path] of paths) if (path !== selectedPath) paths.delete(real);
  return Promise.all([...paths].map(async ([real, path]): Promise<Installation> => {
    const row: Installation = { tool, path, manager: "Unknown installer" };
    try {
      const dir = dirname(path);
      const preferred = trusted.includes(dir) ? dir + delimiter + search : search;
      const brew = executable("brew", preferred);
      const npm = executable("npm", preferred);
      const prefix = npmBins.has(dir) && !trusted.includes(dir) ? ["--prefix=" + dirname(dir)] : [];
      const uv = executable("uv", preferred);
      const found = (brew && source.brew && await homebrew(row, source, real, brew, localOnly))
        || (npm && source.npm && real.includes(sep + "node_modules" + sep) && await npmInstall(row, source, real, npm, localOnly, prefix))
        || (uv && source.uv && !real.includes(".app/") && await uvInstall(row, source, real, uv, localOnly))
        || await native(row, real, localOnly);
      if (found) {
        if (found.command) found.identity += ":" + identity(real) + ":" + identity(found.command[0]!);
        return found;
      }
      if (real.includes(".app/")) {
        row.manager = "App-managed";
        const bundle = real.slice(0, real.indexOf(".app/") + 4);
        const resources = join(bundle, "Contents/Resources");
        const pkg = readControlRecord(join(resources, "app/package.json"));
        if (typeof pkg.version === "string" && version(pkg.version)) row.installed = pkg.version;
        if (tool === "crew" && basename(bundle) === "KiroCrew.app" && process.platform === "darwin") {
          const config = readFileSync(join(resources, "app-update.yml"), "utf8");
          const feed = "https://updates.crew.kiro.dev/feed/stable/";
          if (config.split("\n").includes("url: " + feed)) {
            row.installed = await output("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", join(bundle, "Contents/Info.plist")]);
            const latest = (await remote(feed + "latest-mac.yml")).match(/^version: ([\d.]+)$/m)?.[1];
            if (latest && version(latest) && version(row.installed)) {
              row.latest = latest;
              row.manualUpdate = compareVersions(version(latest)!, version(row.installed)!) > 0;
              if (latest === row.installed) return { ...row, message: "Up to date" };
            }
          }
        }
      }
      return { ...row, message: source.help };
    } catch (error) {
      return { ...row, failed: true, message: checkFailure(error), latest: undefined };
    }
  }));
}

export function permissionFailure(error: unknown) {
  const { code, stderr } = error as NodeJS.ErrnoException & { stderr?: string };
  return code === "EACCES" || code === "EPERM" || /\b(EACCES|EPERM|permission denied)\b/i.test(stderr ?? "");
}

function checkFailure(error: unknown) {
  if (permissionFailure(error)) return "Check failed. Check installation permissions.";
  if (error instanceof Error && error.message === "Unrecognized release") return "Check failed. Unsupported version format.";
  if (error instanceof Error && error.name === "TimeoutError") return "Check failed. Release lookup timed out.";
  if (error instanceof Error && /^(Release check failed|fetch failed)$/.test(error.message)) {
    return "Check failed. Release service unavailable. Retry later.";
  }
  return "Check failed. Check the installer and release service, then retry.";
}
