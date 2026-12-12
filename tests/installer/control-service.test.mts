import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { test, type TestContext } from "node:test";
import type { InstallPaths } from "../../src/installer/paths.mjs";
const compiled = new URL("../../.typescript-build/src/installer/", import.meta.url);
const { controlServiceAction, controlServiceDefinition } = await import(new URL("control-service.mjs", compiled).href) as
  typeof import("../../src/installer/control-service.mjs");
const { runControlServiceCli } = await import(new URL("control-service-entry.mjs", compiled).href) as
  typeof import("../../src/installer/control-service-entry.mjs");

function fixture(t: TestContext) {
  const username = process.env.USERNAME;
  process.env.USERNAME = "AgentkitTest";
  t.after(() => {
    if (username === undefined) delete process.env.USERNAME;
    else process.env.USERNAME = username;
  });
  const home = mkdtempSync(join(tmpdir(), "agentkit control & "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const paths: InstallPaths = { home, repo: join(home, "Agentkit Release"), config: join(home, "config"),
    state: join(home, "state", "agentkit"), data: join(home, "data", "agentkit"), tools: {} as InstallPaths["tools"] };
  const windowsDefinition = controlServiceDefinition(paths, "win32");
  const calls: [string, string[]][] = [];
  const lifecycle: string[] = [];
  const runtime = {
    assertStopped: async () => { lifecycle.push("assert-stopped"); },
    removeState: async () => { lifecycle.push("remove-state"); },
  };
  let launchAgentLoaded = false;
  let windowsTaskRunning = true;
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, [...args]]);
    if (program === "launchctl" && args[0] === "print") {
      if (!launchAgentLoaded) throw new Error("Could not find service in user GUI domain.");
      const mac = controlServiceDefinition(paths, "darwin");
      return `path = ${mac.registration}\nprogram = ${mac.program}\narguments = {\n  ${mac.program}\n  ${mac.launcher}\n  --service\n}\nstate = running`;
    }
    if (program === "systemctl" && args[1] === "show") return "active";
    if (program === "launchctl" && args[0] === "bootstrap") launchAgentLoaded = true;
    if (program === "launchctl" && args[0] === "bootout") launchAgentLoaded = false;
    if (program === "schtasks" && args.includes("/XML")) return `Description: Agentkit Control managed service:${windowsDefinition.id}`;
    if (program === "schtasks" && args[0] === "/End") { windowsTaskRunning = false; return ""; }
    if (program === "schtasks" && args[0] === "/Query") return `Status: ${windowsTaskRunning ? "Running" : "Ready"}`;
    return "";
  };
  return { home, paths, calls, command, runtime, lifecycle };
}

test("service definitions use an absolute Node runtime and durable fixed-mode launcher on all platforms", async (t) => {
  const { paths } = fixture(t);
  for (const platform of ["darwin", "win32", "linux"] as const) {
    const definition = controlServiceDefinition(paths, platform);
    assert.equal(realpathSync(definition.program), realpathSync(process.execPath));
    assert.doesNotMatch(definition.program, /\/Cellar\/[^/]+\/[^/]+\/bin\/node$/);
    assert.ok(isAbsolute(definition.program));
    assert.ok(definition.launcher.startsWith(paths.state));
    assert.deepEqual(definition.args, [definition.launcher, "--service"]);
  await controlServiceAction("install", paths, "linux", () => "");
  const linux = controlServiceDefinition(paths, "linux");
  const launcher = readFileSync(linux.launcher, "utf8");
  assert.match(launcher, /hooks", "telemetry", "dashboard\.mjs/);
  assert.match(launcher, /record\.environment/);
  const desktop = readFileSync(linux.shortcut, "utf8");
  assert.match(desktop, /Terminal=false/);
  assert.match(desktop, /--open/);
  assert.ok(linux.shortcut.startsWith(join(paths.data, "..", "applications")));
  }
});

test("macOS installs a restartable LaunchAgent and exact launchctl actions", async (t) => {
  const { paths, calls, command, runtime } = fixture(t);
  const definition = controlServiceDefinition(paths, "darwin");
  await controlServiceAction("install", paths, "darwin", command);
  const record = JSON.parse(readFileSync(definition.record, "utf8"));
  assert.deepEqual(record.environment.PATH.split(":"), ["/usr/bin", "/bin", "/usr/sbin", "/sbin", "/opt/homebrew/bin", "/usr/local/bin"]);
  const plist = definition.registration;
  assert.match(readFileSync(plist, "utf8"), /<key>KeepAlive<\/key><true\/>/);
  assert.match(readFileSync(plist, "utf8"), /--service/);
  const app = definition.shortcut;
  assert.match(readFileSync(join(app, "Contents", "Info.plist"), "utf8"), /CFBundlePackageType/);
  assert.match(readFileSync(join(app, "Contents", "MacOS", "Agentkit Control"), "utf8"), /--open/);
  const domain = `gui/${process.getuid?.() ?? 0}`;
  assert.deepEqual(calls.slice(0, 3), [
    ["launchctl", ["print", `${domain}/${definition.label}`]],
    ["launchctl", ["print", `${domain}/${definition.label}`]],
    ["launchctl", ["bootstrap", domain, plist]],
  ]);
  calls.length = 0;
  assert.deepEqual(await controlServiceAction("status", paths, "darwin", command), { installed: true, running: true });
  assert.deepEqual(calls[0], ["launchctl", ["print", `${domain}/${definition.label}`]]);
  calls.length = 0;
  await controlServiceAction("stop", paths, "darwin", command, runtime);
  assert.deepEqual(calls, [
    ["launchctl", ["print", `${domain}/${definition.label}`]],
    ["launchctl", ["bootout", `${domain}/${definition.label}`]],
    ["launchctl", ["print", `${domain}/${definition.label}`]],
  ]);
});

test("Linux installs a restartable systemd user unit and exact systemctl actions", async (t) => {
  const { paths, calls, command } = fixture(t);
  const definition = controlServiceDefinition(paths, "linux");
  await controlServiceAction("install", paths, "linux", command);
  const unit = definition.registration;
  assert.match(readFileSync(unit, "utf8"), /Restart=on-failure/);
  assert.match(readFileSync(unit, "utf8"), /--service/);
  assert.deepEqual(calls.slice(0, 2), [
    ["systemctl", ["--user", "daemon-reload"]],
    ["systemctl", ["--user", "enable", "--now", definition.unit + ".service"]],
  ]);
  calls.length = 0;
  assert.deepEqual(await controlServiceAction("status", paths, "linux", command), { installed: true, running: true });
  assert.deepEqual(calls[0], ["systemctl", ["--user", "show", definition.unit + ".service", "--property=ActiveState", "--value"]]);
});

test("Windows creates an interactive logon task with restart policy and exact schtasks actions", async (t) => {
  const { paths, calls, command, runtime, lifecycle } = fixture(t);
  const definition = controlServiceDefinition(paths, "win32");
  await controlServiceAction("install", paths, "win32", command);
  const taskXml = definition.registration;
  assert.match(readFileSync(taskXml, "utf8"), /<LogonType>InteractiveToken<\/LogonType>/);
  assert.match(readFileSync(taskXml, "utf8"), /<ExecutionTimeLimit>PT0S<\/ExecutionTimeLimit>/);
  assert.match(readFileSync(taskXml, "utf8"), /<UserId>/);
  assert.match(readFileSync(taskXml, "utf8"), /encoding="UTF-8"/);
  assert.match(readFileSync(taskXml, "utf8"), /<RestartOnFailure>/);
  assert.match(readFileSync(definition.shortcut, "utf8"), /start ""/);
  assert.match(readFileSync(definition.shortcut, "utf8"), /--open/);
  assert.deepEqual(calls[0], ["schtasks", ["/Query", "/FO", "CSV", "/NH"]]);
  assert.deepEqual(calls[1], ["schtasks", ["/Create", "/F", "/TN", definition.task, "/XML", taskXml]]);
  calls.length = 0;
  assert.deepEqual(await controlServiceAction("status", paths, "win32", command), { installed: true, running: true });
  assert.deepEqual(calls.slice(0, 2), [
    ["schtasks", ["/Query", "/TN", definition.task, "/XML"]],
    ["schtasks", ["/Query", "/TN", definition.task, "/FO", "LIST", "/V"]],
  ]);
  calls.length = 0;
  await controlServiceAction("stop", paths, "win32", command, runtime);
  assert.deepEqual(calls.slice(0, 2), [
    ["schtasks", ["/Query", "/TN", definition.task, "/XML"]],
    ["schtasks", ["/End", "/TN", definition.task]],
  ]);
  assert.deepEqual(lifecycle, ["assert-stopped"]);
  calls.length = 0;
  lifecycle.length = 0;
  await controlServiceAction("remove", paths, "win32", command, runtime);
  assert.deepEqual(calls.slice(0, 3), [
    ["schtasks", ["/Query", "/TN", definition.task, "/XML"]],
    ["schtasks", ["/End", "/TN", definition.task]],
    ["schtasks", ["/Delete", "/F", "/TN", definition.task]],
  ]);
  assert.deepEqual(lifecycle, ["assert-stopped", "remove-state"]);
  assert.ok(!existsSync(definition.registration));
});

test("Windows removal preserves registration when shutdown cannot be verified", async (t) => {
  const { paths, calls, command } = fixture(t);
  const definition = controlServiceDefinition(paths, "win32");
  await controlServiceAction("install", paths, "win32", command);
  calls.length = 0;
  const runtime = {
    assertStopped: async () => { throw new Error("Dashboard service ownership record is invalid."); },
    removeState: async () => { assert.fail("transport cleanup must wait until the service is stopped"); },
  };
  await assert.rejects(controlServiceAction("remove", paths, "win32", command, runtime), /ownership record is invalid/);
  assert.deepEqual(calls, [
    ["schtasks", ["/Query", "/TN", definition.task, "/XML"]],
    ["schtasks", ["/End", "/TN", definition.task]],
  ]);
  assert.ok(existsSync(definition.registration));
  assert.ok(existsSync(definition.record));
});

test("repair reinstalls owned definitions, removal stops only owned service files, and CLI rejects implicit actions", async (t) => {
  const { paths, calls, command, runtime } = fixture(t);
  const definition = controlServiceDefinition(paths, "linux");
  await controlServiceAction("install", paths, "linux", command);
  calls.length = 0;
  await controlServiceAction("repair", paths, "linux", command);
  assert.ok(calls.some((call) => call[1].includes("enable") && call[1].includes("--now")));
  calls.length = 0;
  await controlServiceAction("remove", paths, "linux", command, runtime);
  assert.ok(calls.some(([program, args]) => program === "systemctl" && args.includes("disable") && args.includes("--now")));
  assert.ok(!existsSync(definition.registration));
  assert.ok(!existsSync(definition.launcher));
  await assert.rejects(runControlServiceCli([], paths, "linux", command, runtime), /Expected one of/);
  assert.equal(typeof await runControlServiceCli(["status"], paths, "linux", command, runtime), "object");
});

test("an unowned service definition or Windows task is never replaced", async (t) => {
  const { paths, calls } = fixture(t);
  const linux = controlServiceDefinition(paths, "linux");
  mkdirSync(join(paths.config, "systemd", "user"), { recursive: true });
  writeFileSync(linux.registration, "# user-owned unit\n[Service]\nExecStart=/user/service\n");
  await assert.rejects(controlServiceAction("install", paths, "linux", () => ""), /not owned/);
  assert.equal(readFileSync(linux.registration, "utf8"), "# user-owned unit\n[Service]\nExecStart=/user/service\n");
  assert.ok(!existsSync(linux.launcher));
  assert.ok(!existsSync(linux.record));

  const windowsFixture = fixture(t);
  const windows = controlServiceDefinition(windowsFixture.paths, "win32");
  const foreignTask = (program: string, args: readonly string[]) => {
    windowsFixture.calls.push([program, [...args]]);
    if (args.includes("/FO")) return `"\\${windows.task}","N/A","Ready"`;
    if (args.includes("/XML")) return "<Description>another application</Description>";
    return "";
  };
  await assert.rejects(controlServiceAction("install", windowsFixture.paths, "win32", foreignTask), /not owned/);
  assert.ok(!windowsFixture.calls.some(([program, args]) => program === "schtasks" && args[0] === "/Create"));
  assert.ok(!existsSync(windows.record));
  assert.ok(!existsSync(windows.registration));
});

test("macOS removal after stop tolerates an unloaded agent and surfaces permission failures", async (t) => {
  const { paths, command, runtime } = fixture(t);
  const definition = controlServiceDefinition(paths, "darwin");
  await controlServiceAction("install", paths, "darwin", command);
  const unloaded = (program: string, args: readonly string[]) => {
    if (program === "launchctl" && ["bootout", "print"].includes(args[0] ?? "")) throw new Error("Could not find service in user GUI domain.");
    return "";
  };
  await controlServiceAction("stop", paths, "darwin", unloaded, runtime);
  await controlServiceAction("remove", paths, "darwin", unloaded, runtime);
  assert.ok(!existsSync(definition.registration));
  assert.ok(!existsSync(definition.record));

  await controlServiceAction("install", paths, "darwin", command);
  await assert.rejects(controlServiceAction("stop", paths, "darwin", () => {
    throw new Error("Operation not permitted");
  }, runtime), /Operation not permitted/);
});

test("macOS refuses to boot out a foreign loaded job when its plist is missing", async (t) => {
  const { paths, calls } = fixture(t);
  const definition = controlServiceDefinition(paths, "darwin");
  const foreign = (program: string, args: readonly string[]) => {
    calls.push([program, [...args]]);
    if (program === "launchctl" && args[0] === "print") return [
      `path = ${join(paths.home, "foreign.plist")}`,
      "program = /usr/bin/foreign",
      "arguments = {\n  /usr/bin/foreign\n  --service\n}",
    ].join("\n");
    return "";
  };
  await assert.rejects(controlServiceAction("install", paths, "darwin", foreign), /not owned/);
  assert.ok(!calls.some(([program, args]) => program === "launchctl" && args[0] === "bootout"));
  assert.ok(!existsSync(definition.record));
  assert.ok(!existsSync(definition.registration));
});

test("macOS repair accepts the recorded absolute runtime and replaces it with the current Node path", async (t) => {
  const { paths, command } = fixture(t);
  const definition = controlServiceDefinition(paths, "darwin");
  await controlServiceAction("install", paths, "darwin", command);
  const oldRuntime = join(paths.home, "old Node", "node");
  const record = JSON.parse(readFileSync(definition.record, "utf8")) as Record<string, unknown>;
  record.runtime = oldRuntime;
  writeFileSync(definition.record, `${JSON.stringify(record, null, 2)}\n`);
  const xml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const oldPlist = readFileSync(definition.registration, "utf8").replaceAll(xml(definition.program), xml(oldRuntime));
  writeFileSync(definition.registration, oldPlist);
  const calls: [string, string[]][] = [];
  let loaded = true;
  const loadedOldRuntime = (program: string, args: readonly string[]) => {
    calls.push([program, [...args]]);
    if (program === "launchctl" && args[0] === "print") {
      if (!loaded) throw new Error("Could not find service in user GUI domain.");
      return `path = ${definition.registration}\nprogram = ${oldRuntime}\narguments = {\n  ${oldRuntime}\n  ${definition.launcher}\n  --service\n}`;
    }
    if (program === "launchctl" && args[0] === "bootout") loaded = false;
    return "";
  };
  await controlServiceAction("repair", paths, "darwin", loadedOldRuntime);
  assert.deepEqual(calls, [
    ["launchctl", ["print", `gui/${process.getuid?.() ?? 0}/${definition.label}`]],
    ["launchctl", ["print", `gui/${process.getuid?.() ?? 0}/${definition.label}`]],
    ["launchctl", ["bootout", `gui/${process.getuid?.() ?? 0}/${definition.label}`]],
    ["launchctl", ["print", `gui/${process.getuid?.() ?? 0}/${definition.label}`]],
    ["launchctl", ["bootstrap", `gui/${process.getuid?.() ?? 0}`, definition.registration]],
  ]);
  assert.match(readFileSync(definition.registration, "utf8"), new RegExp(definition.program.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("macOS validates canonical plist and executable paths reported through aliases", async (t) => {
  const { paths } = fixture(t);
  const aliasHome = join(paths.home, "home-alias");
  symlinkSync(paths.home, aliasHome, process.platform === "win32" ? "junction" : "dir");
  const aliasedPaths = { ...paths, home: aliasHome };
  const definition = controlServiceDefinition(aliasedPaths, "darwin");
  const calls: [string, string[]][] = [];
  let loaded = false;
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, [...args]]);
    if (program === "launchctl" && args[0] === "print") {
      if (!loaded) throw new Error("Could not find service in user GUI domain.");
      const source = realpathSync(definition.registration);
      const runtime = realpathSync(definition.program);
      const launcher = realpathSync(definition.launcher);
      return `path = ${source}\nprogram = ${runtime}\narguments = {\n  ${runtime}\n  ${launcher}\n  --service\n}\nstate = running`;
    }
    if (program === "launchctl" && args[0] === "bootstrap") loaded = true;
    if (program === "launchctl" && args[0] === "bootout") loaded = false;
    return "";
  };
  await controlServiceAction("install", aliasedPaths, "darwin", command);
  assert.deepEqual(await controlServiceAction("status", aliasedPaths, "darwin", command), { installed: true, running: true });
  assert.ok(calls.some(([name, args]) => name === "launchctl" && args[0] === "bootstrap"));
});

test("macOS repair waits for a booted-out agent and its dashboard process before bootstrap", async (t) => {
  const { paths, command: installCommand } = fixture(t);
  const definition = controlServiceDefinition(paths, "darwin");
  await controlServiceAction("install", paths, "darwin", installCommand);
  let pendingPrints = 0;
  let loaded = true;
  let stoppedChecks = 0;
  const calls: [string, string[]][] = [];
  const runtime = {
    assertStopped: async () => {
      stoppedChecks++;
      if (stoppedChecks === 1) throw new Error("Dashboard service is still running.");
    },
    removeState: async () => {},
  };
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, [...args]]);
    if (program === "launchctl" && args[0] === "print") {
      if (!loaded) throw new Error("Could not find service in user GUI domain.");
      if (pendingPrints > 0) {
        pendingPrints--;
        return `path = ${definition.registration}\nprogram = ${definition.program}\narguments = {\n  ${definition.program}\n  ${definition.launcher}\n  --service\n}`;
      }
      if (pendingPrints === 0 && calls.some(([, called]) => called[0] === "bootout")) {
        loaded = false;
        throw new Error("Could not find service in user GUI domain.");
      }
      return `path = ${definition.registration}\nprogram = ${definition.program}\narguments = {\n  ${definition.program}\n  ${definition.launcher}\n  --service\n}`;
    }
    if (program === "launchctl" && args[0] === "bootout") pendingPrints = 2;
    if (program === "launchctl" && args[0] === "bootstrap") loaded = true;
    return "";
  };
  await controlServiceAction("repair", paths, "darwin", command, runtime);
  const printAfterBootout = calls.findIndex(([, args]) => args[0] === "bootout") + 1;
  assert.deepEqual(calls.slice(printAfterBootout, printAfterBootout + 5), [
    ["launchctl", ["print", `gui/${process.getuid?.() ?? 0}/${definition.label}`]],
    ["launchctl", ["print", `gui/${process.getuid?.() ?? 0}/${definition.label}`]],
    ["launchctl", ["print", `gui/${process.getuid?.() ?? 0}/${definition.label}`]],
    ["launchctl", ["print", `gui/${process.getuid?.() ?? 0}/${definition.label}`]],
    ["launchctl", ["bootstrap", `gui/${process.getuid?.() ?? 0}`, definition.registration]],
  ]);
  assert.equal(stoppedChecks, 2);
});

test("macOS stop waits for LaunchAgent unload and dashboard process exit", async (t) => {
  const { paths, command: installCommand } = fixture(t);
  const definition = controlServiceDefinition(paths, "darwin");
  await controlServiceAction("install", paths, "darwin", installCommand);
  let pendingPrints = 0;
  let loaded = true;
  let stoppedChecks = 0;
  const calls: [string, string[]][] = [];
  const runtime = {
    assertStopped: async () => {
      stoppedChecks++;
      if (stoppedChecks === 1) throw new Error("Dashboard service is still running.");
    },
    removeState: async () => {},
  };
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, [...args]]);
    if (program === "launchctl" && args[0] === "print") {
      if (!loaded) throw new Error("Could not find service in user GUI domain.");
      if (calls.some(([, called]) => called[0] === "bootout") && pendingPrints > 0) {
        pendingPrints--;
        return `path = ${definition.registration}\nprogram = ${definition.program}\narguments = {\n  ${definition.program}\n  ${definition.launcher}\n  --service\n}`;
      }
      if (calls.some(([, called]) => called[0] === "bootout") && pendingPrints === 0) {
        loaded = false;
        throw new Error("Could not find service in user GUI domain.");
      }
      return `path = ${definition.registration}\nprogram = ${definition.program}\narguments = {\n  ${definition.program}\n  ${definition.launcher}\n  --service\n}`;
    }
    if (program === "launchctl" && args[0] === "bootout") pendingPrints = 2;
    return "";
  };
  await controlServiceAction("stop", paths, "darwin", command, runtime);
  const bootout = calls.findIndex(([, args]) => args[0] === "bootout");
  assert.equal(bootout, 1);
  assert.equal(calls.filter(([, args]) => args[0] === "print").length, 5);
  assert.equal(stoppedChecks, 2);
});
