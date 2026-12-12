import { chmodSync, cpSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import type { TestContext } from "node:test";
import { mock } from "node:test";
import { executable } from "../../hooks/runtime/process.mts";
import { main } from "../../src/installer/install.mts";
import { installerFixture, put } from "./installer-fixture.mts";

/**
 * Runs the installer's `main` in this process against a fake home. Every tool and service-manager command is
 * a stand-in on PATH that records its arguments and succeeds, so nothing outside the fake home is touched.
 */
export function installHarness(t: TestContext, options: { archive?: boolean; vault?: boolean; detect?: boolean } = {}) {
  const kit = installerFixture(t);
  if (options.archive) put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  if (options.vault) {
    cpSync(new URL("../../features/obsidian/vault", import.meta.url), join(kit.repo, "features", "obsidian", "vault"), { recursive: true });
    cpSync(new URL("../../features/obsidian/scripts/runner-binaries.json", import.meta.url),
      join(kit.repo, "features", "obsidian", "scripts", "runner-binaries.json"), { recursive: true });
  }
  const shims = join(kit.root, "shims");
  mkdirSync(shims, { recursive: true });
  const log = join(kit.root, "commands.log");
  const windows = process.platform === "win32";
  const helper = join(shims, "shim.mjs");
  writeFileSync(helper, `import { appendFileSync } from "node:fs";
    import { createInterface } from "node:readline";
    const [name, ...args] = process.argv.slice(2);
    appendFileSync(${JSON.stringify(log)}, [name, ...args].join(" ") + "\\n");
    if (process.env.FAKE_FAIL_PLUGIN && args[0] === "plugin") { console.error("plugin command refused"); process.exit(1); }
    if (name === "codex" && args[0] === "app-server") {
      createInterface({ input: process.stdin }).on("line", (line) => {
        const request = JSON.parse(line);
        if (request.id === 1) console.log(JSON.stringify({ id: 1, result: {} }));
        if (request.id === 2) console.log(JSON.stringify({ id: 2, result: { data: [{ id: "model-a", model: "model-a", displayName: "Model A", hidden: false, supportedReasoningEfforts: [{ reasoningEffort: "high" }] }] } }));
      });
    } else if (name === "python3" && args[0] === "-m" && args[1] === "venv") {
      // A stand-in virtual environment whose python and desloppify commands succeed without installing anything.
      const { mkdirSync, writeFileSync, chmodSync } = await import("node:fs");
      mkdirSync(args[2] + "/bin", { recursive: true });
      writeFileSync(args[2] + "/pyvenv.cfg", "home = stand-in\\n");
      for (const command of ["python", "desloppify"]) {
        writeFileSync(args[2] + "/bin/" + command, "#!/bin/sh\\nexit 0\\n");
        chmodSync(args[2] + "/bin/" + command, 0o755);
      }
    } else if (name === "python3" && args.includes("--version")) console.log("Python 3.12.0");
    else if (args.includes("--version")) console.log("1.20.0");`);
  // With `detect: false` the tool commands are absent, so no tool counts as installed.
  const services = ["launchctl", "systemctl", "systemd-run", "schtasks", ...(windows ? [] : ["python3"])];
  const toolCommands = ["codex", "claude", "cursor", "cursor-agent", "kilo", "kiro", "kiro-cli", "opencode", "vibe", "freehand", "pi"];
  for (const name of options.detect === false ? services : [...services, ...toolCommands]) {
    const path = join(shims, windows ? `${name}.cmd` : name);
    writeFileSync(path, windows ? `@echo off\r\n"${process.execPath}" "${helper}" ${name} %*\r\n`
      : `#!/bin/sh\nexec "${process.execPath}" "${helper}" ${name} "$@"\n`);
    chmodSync(path, 0o755);
  }
  // Only Node, Git and the system folders are reachable, so the machine's own agent tools are never detected or run.
  let path = `${shims}${delimiter}${kit.env.PATH ?? ""}`;
  if (!windows) {
    const bin = join(kit.root, "bin");
    mkdirSync(bin);
    symlinkSync(process.execPath, join(bin, "node"));
    const git = executable("git");
    if (git) symlinkSync(git, join(bin, "git"));
    path = [shims, bin, "/usr/bin", "/bin"].join(delimiter);
  }
  const saved = { ...process.env };
  Object.assign(process.env, kit.env, { PATH: path, ...(windows ? { PATHEXT: ".EXE;.CMD;.BAT" } : {}) });
  const tty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });
  const out: unknown[][] = [];
  const err: unknown[][] = [];
  mock.method(console, "log", (...args: unknown[]) => { out.push(args); });
  mock.method(console, "error", (...args: unknown[]) => { err.push(args); });
  t.after(() => {
    mock.restoreAll();
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
    if (tty) Object.defineProperty(process.stdin, "isTTY", tty); else delete (process.stdin as { isTTY?: boolean }).isTTY;
  });
  const runFrom = async (repo: string, ...args: string[]) => {
    out.length = 0;
    err.length = 0;
    const code = await main(args, repo);
    return { code, out: out.map((line) => line.join(" ")).join("\n"), err: err.map((line) => line.join(" ")).join("\n") };
  };
  const run = (...args: string[]) => runFrom(kit.repo, ...args);
  return { ...kit, run, runFrom, shims, log };
}
