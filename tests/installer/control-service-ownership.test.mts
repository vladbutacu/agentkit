import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { mock, test, type TestContext } from "node:test";
import {
  controlServiceAction, controlServiceDefinition, ownsControlServiceLauncher, readControlServiceSettings,
  setControlServiceStartup, type ControlServiceDefinition, type ControlServiceRuntime,
} from "../../src/installer/control-service.mts";
import type { InstallPaths } from "../../src/installer/paths.mts";

type Platform = "darwin" | "linux" | "win32";
const platforms: Platform[] = ["darwin", "linux", "win32"];
const marker = "Agentkit Control managed service";

function withEnv(t: TestContext, values: Record<string, string | undefined>) {
  const saved = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });
}

/** A fake service manager for one platform that keeps the state the real one would. */
function setup(t: TestContext, platform: Platform) {
  withEnv(t, { USERNAME: "AgentkitTest", USERDOMAIN: undefined });
  const home = realpathSync(mkdtempSync(join(tmpdir(), "agentkit control ownership & ")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const paths: InstallPaths = { home, repo: join(home, "Agentkit Release"), config: join(home, "config"),
    state: join(home, "state", "agentkit"), data: join(home, "data", "agentkit"), tools: {} as InstallPaths["tools"] };
  const definition = controlServiceDefinition(paths, platform);
  const state = { loaded: false, taskCreated: false, startup: true as boolean | "unknown", ignoreChange: false,
    foreignTask: false, foreignLoaded: false, stuck: false, running: true, hook: undefined as ((program: string, args: readonly string[]) => void) | undefined };
  const calls: string[][] = [];
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, ...args]);
    state.hook?.(program, args);
    if (program === "launchctl") {
      if (args[0] === "print") {
        if (!state.loaded) throw new Error("Could not find service in user GUI domain.");
        const program = state.foreignLoaded ? "/somewhere/else" : definition.program;
        return `path = ${definition.registration}\nprogram = ${program}\narguments = {\n  ${program}\n  ${definition.launcher}\n  --service\n}\nstate = running`;
      }
      if (args[0] === "print-disabled") {
        if (state.startup === "unknown") return `\t"${definition.label}" => maybe`;
        return state.startup ? "" : `\t"${definition.label}" => disabled`;
      }
      if (args[0] === "bootstrap") state.loaded = true;
      if (args[0] === "bootout" && !state.stuck) state.loaded = false;
      if ((args[0] === "enable" || args[0] === "disable") && !state.ignoreChange) state.startup = args[0] === "enable";
      return "";
    }
    if (program === "schtasks") {
      if (args[0] === "/Create") state.taskCreated = true;
      if (args[0] === "/Delete") state.taskCreated = false;
      if (args[0] === "/Change" && !state.ignoreChange) state.startup = args[3] === "/ENABLE";
      if (args[0] === "/End") state.running = false;
      if (args[0] === "/Query" && args[1] === "/FO") return state.taskCreated || state.foreignTask ? `"\\${definition.task}","N/A","Ready"` : "";
      if (args.includes("/XML")) {
        if (state.foreignTask) return "<Description>Somebody else's task</Description>";
        const enabled = state.startup === "unknown" ? "" : `<Enabled>${state.startup}</Enabled>`;
        return `<Description>${marker}:${definition.id}</Description><Settings>${enabled}</Settings>`;
      }
      if (args[0] === "/Query") return `Status: ${state.running ? "Running" : "Ready"}`;
      return "";
    }
    if (args[1] === "show" && args[3] === "--property=UnitFileState") {
      return state.startup === "unknown" ? "static" : state.startup ? "enabled" : "disabled";
    }
    if (args[1] === "show") return "active";
    if ((args[1] === "enable" || args[1] === "disable") && args.length === 3 && !state.ignoreChange) state.startup = args[1] === "enable";
    return "";
  };
  const runtime: ControlServiceRuntime = { assertStopped: async () => {}, removeState: async () => {} };
  const record = () => JSON.parse(readFileSync(definition.record, "utf8")) as Record<string, unknown>;
  const editRecord = (change: (value: Record<string, unknown>) => void) => {
    const value = record();
    change(value);
    writeFileSync(definition.record, JSON.stringify(value));
  };
  const act = (action: "install" | "status" | "stop" | "remove" | "repair") =>
    controlServiceAction(action, paths, platform, command, runtime);
  const shortcutFile = platform === "darwin" ? join(definition.shortcut, "Contents", "MacOS", "Agentkit Control") : definition.shortcut;
  const foreign = (path: string, text = "someone else's file\n") => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  return { home, paths, definition, state, calls, command, runtime, record, editRecord, act, shortcutFile, foreign };
}

async function installed(t: TestContext, platform: Platform) {
  const service = setup(t, platform);
  await service.act("install");
  service.calls.length = 0;
  return service;
}

/** Makes code that reads `process.platform` behave as it does on another system for the rest of the test. */
function pretendPlatform(t: TestContext, value: NodeJS.Platform) {
  const original = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { value, configurable: true });
  t.after(() => Object.defineProperty(process, "platform", original));
}

for (const platform of platforms) {
test(`a ${platform} launcher is recognized as owned only while every recorded file is intact`, async (t) => {
  // File permissions follow the real system, so a Windows host only checks its own kind.
  if (process.platform === "win32" && platform !== "win32") return;
  pretendPlatform(t, platform);
  const service = await installed(t, platform);
  const { paths, definition } = service;
  assert.equal(ownsControlServiceLauncher(paths), true);
  assert.equal(ownsControlServiceLauncher({ ...paths, repo: join(paths.home, "another release") }), false);

  const original = readFileSync(definition.record, "utf8");
  const restore = () => writeFileSync(definition.record, original);
  for (const change of [
    (value: Record<string, unknown>) => { value.owner = "someone"; },
    (value: Record<string, unknown>) => { value.id = "other"; },
    (value: Record<string, unknown>) => { value.platform = "plan9"; },
    (value: Record<string, unknown>) => { value.runtime = "relative/node"; },
    (value: Record<string, unknown>) => { value.runtime = 7; },
    (value: Record<string, unknown>) => { value.registration = "relative.plist"; },
    (value: Record<string, unknown>) => { value.registration = 7; },
    (value: Record<string, unknown>) => { value.registration = join(paths.home, "other-name"); },
  ]) {
    service.editRecord(change);
    assert.equal(ownsControlServiceLauncher(paths), false);
    restore();
  }
  for (const text of ["[]", "not json", "x".repeat(70_000)]) {
    writeFileSync(definition.record, text);
    assert.equal(ownsControlServiceLauncher(paths), false);
  }
  restore();
  assert.equal(ownsControlServiceLauncher(paths), true);

  const launcher = readFileSync(definition.launcher, "utf8");
  writeFileSync(definition.launcher, `${launcher}// changed\n`);
  assert.equal(ownsControlServiceLauncher(paths), false);
  writeFileSync(definition.launcher, launcher);
  const registration = readFileSync(definition.registration, "utf8");
  writeFileSync(definition.registration, `${registration}\n`);
  assert.equal(ownsControlServiceLauncher(paths), false);
  writeFileSync(definition.registration, "x".repeat(70_000));
  assert.equal(ownsControlServiceLauncher(paths), false);
  writeFileSync(definition.registration, registration);
  if (platform !== "win32") {
    chmodSync(definition.launcher, 0o666);
    assert.equal(ownsControlServiceLauncher(paths), false);
    chmodSync(definition.launcher, 0o600);
  }
  rmSync(definition.launcher);
  mkdirSync(definition.launcher);
  assert.equal(ownsControlServiceLauncher(paths), false);
  rmSync(definition.launcher, { recursive: true });
  assert.equal(ownsControlServiceLauncher(paths), false);
  rmSync(definition.record);
  assert.equal(ownsControlServiceLauncher(paths), false);
});
}

for (const platform of platforms) {
  test(`${platform} install refuses a damaged or foreign ownership record`, async (t) => {
    const service = await installed(t, platform);
    const { definition } = service;
    const original = readFileSync(definition.record, "utf8");
    for (const text of ["[]", "null", "not json", "x".repeat(70_000)]) {
      writeFileSync(definition.record, text);
      await assert.rejects(service.act("install"), /ownership record is invalid/);
      await assert.rejects(service.act("stop"), /ownership record is invalid/);
      assert.deepEqual(await service.act("status"), { installed: false, running: false });
    }
    rmSync(definition.record);
    mkdirSync(definition.record);
    await assert.rejects(service.act("install"), /ownership record is invalid/);
    rmSync(definition.record, { recursive: true });
    writeFileSync(definition.record, original);

    for (const change of [
      (value: Record<string, unknown>) => { value.owner = "someone"; },
      (value: Record<string, unknown>) => { value.id = "other"; },
      (value: Record<string, unknown>) => { value.platform = "plan9"; },
      (value: Record<string, unknown>) => { value.registration = "/elsewhere"; },
      (value: Record<string, unknown>) => { value.shortcut = "/elsewhere"; },
    ]) {
      service.editRecord(change);
      await assert.rejects(service.act("install"), /belongs to another installation/);
      await assert.rejects(service.act("repair"), /belongs to another installation/);
      await assert.rejects(service.act("remove"), /ownership check failed/);
      assert.deepEqual(await service.act("status"), { installed: false, running: false });
      writeFileSync(definition.record, original);
    }
    for (const runtime of [undefined, "relative/node", 3]) {
      service.editRecord((value) => { if (runtime === undefined) delete value.runtime; else value.runtime = runtime; });
      await assert.rejects(service.act("install"), /runtime ownership record is invalid/);
      writeFileSync(definition.record, original);
    }
  });

  test(`${platform} install refuses files it does not own`, async (t) => {
    const service = setup(t, platform);
    const { definition } = service;
    service.foreign(definition.launcher);
    await assert.rejects(service.act("install"), /unowned Agentkit Control launcher/);
    rmSync(definition.launcher);

    if (platform === "win32") {
      service.foreign(definition.registration);
      await assert.rejects(service.act("install"), /Task Scheduler definition is not owned/);
      rmSync(definition.registration);
      service.state.foreignTask = true;
      await assert.rejects(service.act("install"), /Windows task with this name is not owned/);
      service.state.foreignTask = false;
    } else {
      service.foreign(definition.registration);
      await assert.rejects(service.act("install"), /service definition is not owned/);
      rmSync(definition.registration);
    }

    service.foreign(service.shortcutFile);
    await assert.rejects(service.act("install"), /unowned Agentkit Control shortcut/);
    rmSync(service.shortcutFile, { recursive: true });
    if (platform === "darwin") {
      mkdirSync(definition.shortcut, { recursive: true });
      await assert.rejects(service.act("install"), /unowned Agentkit Control shortcut/);
      rmSync(definition.shortcut, { recursive: true });
    }
    await service.act("install");
    assert.ok(existsSync(definition.launcher));
  });

  test(`${platform} stop and remove refuse files they do not own and leave them in place`, async (t) => {
    const service = await installed(t, platform);
    const { definition } = service;
    const launcher = readFileSync(definition.launcher, "utf8");
    writeFileSync(definition.launcher, "no marker here\n");
    await assert.rejects(service.act("stop"), /launcher is not owned/);
    writeFileSync(definition.launcher, launcher);

    const shortcut = readFileSync(service.shortcutFile, "utf8");
    writeFileSync(service.shortcutFile, "someone else's file\n");
    await assert.rejects(service.act("remove"), /shortcut is not owned/);
    writeFileSync(service.shortcutFile, shortcut);

    const registration = readFileSync(definition.registration, "utf8");
    writeFileSync(definition.registration, "someone else's file\n");
    await assert.rejects(service.act("stop"), platform === "win32" ? /Task Scheduler definition is not owned/ : /service definition is not owned/);
    writeFileSync(definition.registration, registration);

    if (platform === "win32") {
      service.state.foreignTask = true;
      await assert.rejects(service.act("stop"), /Windows task is not owned/);
      service.state.foreignTask = false;
    }
    if (platform === "darwin") {
      service.state.loaded = true;
      service.state.foreignLoaded = true;
      await assert.rejects(service.act("stop"), /loaded LaunchAgent is not owned/);
      await assert.rejects(service.act("install"), /loaded LaunchAgent is not owned/);
      service.state.foreignLoaded = false;
      service.state.loaded = false;
    }
    rmSync(definition.record);
    assert.equal(await service.act("stop"), undefined);
    assert.equal(await service.act("remove"), undefined);
    assert.deepEqual(await service.act("status"), { installed: false, running: false });
  });

  test(`${platform} removal and installation notice a file that changes while they work`, async (t) => {
    // The ownership checks run again right before files are replaced or removed.
    const record = await installed(t, platform);
    // Linux has no service-manager call between its checks and the write, so only the other platforms can change in between.
    if (platform !== "linux") {
    record.state.hook = (program, args) => {
      if (platform === "win32" ? args[0] === "/Query" && args[1] === "/FO" : args.includes("daemon-reload") || args[0] === "print") {
        record.state.hook = undefined;
        record.editRecord((value) => { value.owner = "someone"; });
      }
    };
    await assert.rejects(record.act("install"), /belongs to another installation|ownership/);

    const launcher = await installed(t, platform);
    launcher.state.hook = (program, args) => {
      if (platform === "win32" ? args[0] === "/Query" && args[1] === "/FO" : args.includes("daemon-reload") || args[0] === "print") {
        launcher.state.hook = undefined;
        writeFileSync(launcher.definition.launcher, "changed by someone\n");
      }
    };
    await assert.rejects(launcher.act("repair"), /unowned Agentkit Control launcher|belongs to another|ownership/);
    }

    const shortcut = await installed(t, platform);
    shortcut.state.hook = (program, args) => {
      if (args.includes("daemon-reload") || args[0] === "/Create" || args[0] === "bootstrap") {
        shortcut.state.hook = undefined;
        writeFileSync(shortcut.shortcutFile, "someone else's file\n");
      }
    };
    await assert.rejects(shortcut.act("install"), /unowned Agentkit Control shortcut|not owned/);

    const removal = await installed(t, platform);
    removal.runtime.removeState = async () => { writeFileSync(removal.shortcutFile, "someone else's file\n"); };
    await assert.rejects(removal.act("remove"), /Refusing to remove an unowned Agentkit Control shortcut/);
    assert.ok(existsSync(removal.shortcutFile));
  });

  test(`${platform} startup reads and changes the login setting and checks the result`, async (t) => {
    const service = setup(t, platform);
    const { paths, command, state } = service;
    assert.deepEqual(await readControlServiceSettings(paths, platform, command), { installed: false, running: false, startAtLogin: null });
    await assert.rejects(setControlServiceStartup(true, paths, platform, command), /Set up the owned Agentkit Control service/);
    await service.act("install");

    const read = async () => (await readControlServiceSettings(paths, platform, command)).startAtLogin;
    assert.equal(await read(), true);
    state.startup = false;
    assert.equal(await read(), false);
    state.startup = "unknown";
    assert.equal(await read(), null);
    await assert.rejects(setControlServiceStartup(true, paths, platform, command), /Could not verify the current startup setting/);

    state.startup = true;
    service.calls.length = 0;
    assert.equal((await setControlServiceStartup(true, paths, platform, command)).startAtLogin, true);
    assert.equal(service.calls.some((call) => ["enable", "disable", "/Change"].includes(call[1]!) && call.length < 6 && call[2] !== "--now"), false);
    assert.equal((await setControlServiceStartup(false, paths, platform, command)).startAtLogin, false);
    assert.equal(state.startup, false);
    assert.equal((await setControlServiceStartup(true, paths, platform, command)).startAtLogin, true);
    state.ignoreChange = true;
    await assert.rejects(setControlServiceStartup(false, paths, platform, command), /Could not verify the new startup setting/);
    state.ignoreChange = false;

    // A failing startup query leaves the setting unknown instead of failing the read.
    let taskQueries = 0;
    const failing = (program: string, args: readonly string[]) => {
      if (args.includes("/XML") && ++taskQueries === 2) throw new Error("denied");
      if (args.includes("print-disabled") || args.includes("--property=UnitFileState")) throw new Error("denied");
      return command(program, args);
    };
    const settings = await readControlServiceSettings(paths, platform, failing);
    assert.equal(settings.installed, true);
    assert.equal(settings.startAtLogin, null);
  });
}

test("macOS reads every spelling of a disabled or enabled startup entry", async (t) => {
  const service = await installed(t, "darwin");
  const read = async (line: string) => (await readControlServiceSettings(service.paths, "darwin", (program, args) =>
    args[0] === "print-disabled" ? line : service.command(program, args))).startAtLogin;
  const label = service.definition.label;
  assert.equal(await read(`"other" => disabled\n"${label}" => true`), false);
  assert.equal(await read(`"${label}" => 1`), false);
  assert.equal(await read(`"${label}" => enabled`), true);
  assert.equal(await read(`"${label}" => false`), true);
  assert.equal(await read(`"${label}" => 0`), true);
  assert.equal(await read(`"${label}" => something`), null);
});

test("Windows reads a task without a settings or enabled element as unknown", async (t) => {
  const service = await installed(t, "win32");
  const read = async (xml: string) => (await readControlServiceSettings(service.paths, "win32", (program, args) =>
    args.includes("/XML") && args[1] === "/TN" && args.length === 4 && program === "schtasks" && xml !== ""
      ? `${xml}<Description>${marker}:${service.definition.id}</Description>` : service.command(program, args))).startAtLogin;
  assert.equal(await read("<Settings><Enabled> FALSE </Enabled></Settings>"), false);
  assert.equal(await read("<Settings><Enabled>true</Enabled></Settings>"), true);
  assert.equal(await read("<Settings></Settings>"), null);
  assert.equal(await read("no settings"), null);
});

test("Linux reads systemd unit file states", async (t) => {
  const service = await installed(t, "linux");
  const read = async (value: string) => (await readControlServiceSettings(service.paths, "linux", (program, args) =>
    args.includes("--property=UnitFileState") ? value : service.command(program, args))).startAtLogin;
  assert.equal(await read(" enabled \n"), true);
  assert.equal(await read("enabled-runtime"), false);
  assert.equal(await read("disabled"), false);
  assert.equal(await read("masked"), null);
});

test("stopping gives up after ten seconds when the service never stops", async (t) => {
  const advance = (() => { let now = 1_000_000; return () => (now += 6_000); })();
  const darwin = await installed(t, "darwin");
  darwin.state.loaded = true;
  darwin.state.stuck = true;
  mock.method(Date, "now", advance);
  t.after(() => mock.restoreAll());
  await assert.rejects(darwin.act("stop"), /LaunchAgent did not stop within 10 seconds/);

  // The agent is gone but the dashboard process keeps running.
  darwin.state.loaded = false;
  darwin.state.stuck = false;
  darwin.runtime.assertStopped = async () => { throw new Error("Dashboard is still running"); };
  await assert.rejects(darwin.act("stop"), (error: Error) => /did not stop within 10 seconds/.test(error.message) && /still running/.test(String(error.cause)));

  const linux = await installed(t, "linux");
  linux.runtime.assertStopped = async () => { throw new Error("could not be verified as stopped"); };
  await assert.rejects(linux.act("stop"), (error: Error) => /Dashboard service did not stop within 10 seconds/.test(error.message) && error.cause instanceof Error);
  linux.runtime.assertStopped = async () => { throw new Error("disk failure"); };
  await assert.rejects(linux.act("stop"), /disk failure/);
});

test("install and removal work for every platform with the real dashboard service state", async (t) => {
  withEnv(t, { LOCALAPPDATA: undefined });
  for (const platform of platforms) {
    const service = setup(t, platform);
    withEnv(t, { LOCALAPPDATA: join(service.home, "local-app-data") });
    await controlServiceAction("install", service.paths, platform, service.command);
    assert.deepEqual(await controlServiceAction("status", service.paths, platform, service.command), { installed: true, running: true });
    if (platform === "win32") {
      // Another user's task state folder, as Windows reports it, is created under the local app data folder.
      assert.ok(service.record().environment);
    }
    assert.deepEqual((service.record().environment as Record<string, string>).LOCALAPPDATA, join(service.home, "local-app-data"));
    if (process.platform !== "win32") {
      await controlServiceAction("remove", service.paths, platform, service.command);
      assert.equal(existsSync(service.definition.record), false);
    }
  }
});

test("repair keeps recorded absolute environment folders and drops everything else", async (t) => {
  const service = await installed(t, "linux");
  const environment = service.record().environment as Record<string, string>;
  const kept = join(service.home, "kept-codex");
  service.editRecord((value) => {
    value.environment = { ...environment, CODEX_HOME: kept, CLAUDE_CONFIG_DIR: "relative", UNKNOWN: "/abs", XDG_DATA_HOME: 5 };
  });
  await service.act("repair");
  const after = service.record().environment as Record<string, unknown>;
  assert.equal(after.CODEX_HOME, kept);
  assert.notEqual(after.CLAUDE_CONFIG_DIR, "relative");
  assert.equal(after.UNKNOWN, undefined);
  service.editRecord((value) => { value.environment = "text"; });
  await service.act("repair");
  await service.act("install");
});

test("service files never point at a versioned Homebrew Node path", { skip: process.platform === "win32" && "Homebrew paths exist only on macOS and Linux" }, async (t) => {
  // A Homebrew tree whose Node is a Cellar path that `brew upgrade` deletes; only the opt link survives.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit homebrew ")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cellar = join(root, "Cellar", "node", "26.14.0_2");
  mkdirSync(join(cellar, "bin"), { recursive: true });
  const binary = join(cellar, "bin", "node");
  writeFileSync(binary, "");
  mkdirSync(join(root, "opt"));
  symlinkSync(cellar, join(root, "opt", "node"));
  const empty = join(root, "empty");
  mkdirSync(empty);
  const execPath = Object.getOwnPropertyDescriptor(process, "execPath")!;
  t.after(() => Object.defineProperty(process, "execPath", execPath));
  Object.defineProperty(process, "execPath", { value: binary, configurable: true });
  withEnv(t, { PATH: empty });
  for (const platform of platforms) {
    const service = await installed(t, platform);
    const files: string[] = [service.definition.record, service.definition.launcher, service.shortcutFile, service.definition.registration];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      assert.doesNotMatch(text, /[\\/]Cellar[\\/]/, file);
    }
    assert.equal(service.definition.program, join(root, "opt", "node", "bin", "node"));
    assert.equal(lstatSync(service.definition.record).isFile(), true);
  }
});

test("a service definition path for each platform stays inside the expected folders", (t) => {
  const { paths } = setup(t, "linux");
  assert.match(controlServiceDefinition(paths, "darwin").registration, /LaunchAgents/);
  assert.match(controlServiceDefinition(paths, "win32").shortcut, /Start Menu/);
  const definition: ControlServiceDefinition = controlServiceDefinition(paths, "linux");
  assert.match(definition.registration, /systemd/);
  assert.equal(controlServiceDefinition(paths).platform, process.platform);
});

test("a missing user ID falls back to zero in LaunchAgent domains and Windows compares paths without case", async (t) => {
  const getuid = Object.getOwnPropertyDescriptor(process, "getuid");
  Object.defineProperty(process, "getuid", { value: undefined, configurable: true });
  t.after(() => {
    if (getuid) Object.defineProperty(process, "getuid", getuid); else delete (process as { getuid?: unknown }).getuid;
  });
  pretendPlatform(t, "win32");
  const service = await installed(t, "darwin");
  assert.ok(service.state.loaded);
  assert.deepEqual(await service.act("status"), { installed: true, running: true });
  assert.ok(service.calls.some((call) => call[2] === "gui/0/" + service.definition.label));
  assert.equal((await setControlServiceStartup(false, service.paths, "darwin", service.command)).startAtLogin, false);
  assert.ok(service.calls.some((call) => call[1] === "disable" && call[2] === "gui/0/" + service.definition.label));
  await service.act("repair");
  await service.act("stop");
  await service.act("remove");
  assert.equal(existsSync(service.definition.record), false);
});

test("the dashboard state folder on Windows comes from the local application data folder", async (t) => {
  pretendPlatform(t, "win32");
  const service = setup(t, "win32");
  withEnv(t, { LOCALAPPDATA: join(service.home, "local"), XDG_STATE_HOME: undefined });
  await service.act("status");
  assert.deepEqual(await controlServiceAction("status", service.paths, "win32", service.command), { installed: false, running: false });
});

test("a service manager failure while reading status reports an installed but stopped service", async (t) => {
  const service = await installed(t, "linux");
  const failing = (program: string, args: readonly string[]) => {
    if (args[1] === "show") throw new Error("bus unavailable");
    return service.command(program, args);
  };
  assert.deepEqual(await controlServiceAction("status", service.paths, "linux", failing, service.runtime), { installed: true, running: false });
});

test("service managers that throw plain text are understood", async (t) => {
  const service = await installed(t, "darwin");
  const plain = (program: string, args: readonly string[]) => {
    if (args[0] === "print") throw "Could not find service";
    if (args[0] === "bootout") throw "Boot-out failed: not found";
    return service.command(program, args);
  };
  assert.equal(await controlServiceAction("stop", service.paths, "darwin", plain, service.runtime), undefined);
  assert.deepEqual(await controlServiceAction("status", service.paths, "darwin", plain, service.runtime), { installed: true, running: false });
  const other = (program: string, args: readonly string[]) => {
    if (args[0] === "print") throw "permission denied";
    return service.command(program, args);
  };
  await assert.rejects(controlServiceAction("install", service.paths, "darwin", other, service.runtime), /permission denied/);
});

test("a LaunchAgent that turns foreign while the old one is stopped or replaced is never touched", async (t) => {
  const stopping = await installed(t, "darwin");
  stopping.state.loaded = true;
  stopping.state.hook = (program, args) => {
    if (args[0] === "bootout") { stopping.state.foreignLoaded = true; stopping.state.stuck = true; }
  };
  await assert.rejects(stopping.act("stop"), /loaded LaunchAgent is not owned/);

  const installing = await installed(t, "darwin");
  let prints = 0;
  installing.state.hook = (program, args) => {
    if (args[0] === "print" && ++prints === 2) { installing.state.loaded = true; installing.state.foreignLoaded = true; }
  };
  await assert.rejects(installing.act("install"), /loaded LaunchAgent is not owned/);
  assert.ok(!installing.calls.some((call) => call[1] === "bootstrap"));
});

test("a failing wait for a stopped agent surfaces a message that is not text", async (t) => {
  const advance = (() => { let now = 1_000_000; return () => (now += 6_000); })();
  const service = await installed(t, "darwin");
  service.runtime.assertStopped = async () => { throw "dashboard is still running"; };
  mock.method(Date, "now", advance);
  t.after(() => mock.restoreAll());
  await assert.rejects(service.act("stop"), /did not stop within 10 seconds/);
  const linux = await installed(t, "linux");
  linux.runtime.assertStopped = async () => { throw "could not be verified as stopped"; };
  await assert.rejects(linux.act("stop"), /Dashboard service did not stop/);
});

test("removal keeps a private state folder that still holds other files", async (t) => {
  const service = await installed(t, "linux");
  writeFileSync(join(service.definition.directory, "keep.txt"), "mine");
  await service.act("remove");
  assert.equal(readFileSync(join(service.definition.directory, "keep.txt"), "utf8"), "mine");
  assert.equal(existsSync(service.definition.launcher), false);
});

test("Windows stop ignores a task that is not running and reports other failures", async (t) => {
  const service = await installed(t, "win32");
  const ending = (message: string) => (program: string, args: readonly string[]) => {
    if (args[0] === "/End") throw new Error(message);
    return service.command(program, args);
  };
  await controlServiceAction("stop", service.paths, "win32", ending("The task is not currently running"), service.runtime);
  await assert.rejects(controlServiceAction("stop", service.paths, "win32", ending("Access is denied"), service.runtime), /Access is denied/);
});

test("a LaunchAgent stop that fails for an unrelated reason is reported as it is", async (t) => {
  const service = await installed(t, "darwin");
  service.runtime.assertStopped = async () => { throw new Error("disk failure"); };
  service.state.loaded = false;
  await assert.rejects(service.act("stop"), /disk failure/);
});

test("a failing boot-out other than a missing service is reported", async (t) => {
  const service = await installed(t, "darwin");
  service.state.loaded = true;
  service.state.hook = (_program, args) => { if (args[0] === "bootout") throw new Error("permission denied"); };
  await assert.rejects(service.act("stop"), /permission denied/);
});

test("removal keeps a shortcut folder that still holds other files", async (t) => {
  const service = await installed(t, "darwin");
  const keep = join(service.definition.shortcut, "Contents", "MacOS", "keep.txt");
  writeFileSync(keep, "mine");
  await service.act("remove");
  assert.equal(readFileSync(keep, "utf8"), "mine");
});
