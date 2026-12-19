import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import {
  controlServiceAction, controlServiceDefinition, readControlServiceSettings, setControlServiceStartup,
} from "../../src/installer/control-service.mts";
import type { InstallPaths } from "../../src/installer/paths.mts";
import { controlSettingsRoute } from "../../hooks/telemetry/control-settings-routes.mts";
import { deleteMaintenanceTask, dispatchControlMaintenance, maintainControlService } from "../../src/installer/control-maintenance.mts";

const origin = "http://127.0.0.1:39524";
const startupPath = "/api/control/settings";
const servicePath = "/api/control/service";

function request(method: string, from?: string): IncomingMessage {
  return { method, headers: from ? { origin: from } : {} } as IncomingMessage;
}

function instance(t: TestContext, repo?: string): InstallPaths {
  const username = process.env.USERNAME;
  process.env.USERNAME = "AgentkitTest";
  t.after(() => {
    if (username === undefined) delete process.env.USERNAME;
    else process.env.USERNAME = username;
  });
  const home = mkdtempSync(join(tmpdir(), "agentkit control settings "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return {
    home, repo: repo ?? join(home, "release"), config: join(home, "config"),
    state: join(home, "state", "agentkit"), data: join(home, "data", "agentkit"),
    tools: {} as InstallPaths["tools"],
  };
}

test("Control Settings reads readiness and applies only confirmed same-origin maintenance", async (t) => {
  const paths = instance(t);
  const changes: boolean[] = [];
  const jobs: string[] = [];
  const replies: (() => void)[] = [];
  const status = { installed: true, running: true, startAtLogin: true };
  const ops = {
    resolveRoot: () => paths.repo,
    readService: () => Promise.resolve(status),
    setStartup: async (enabled: boolean, target: InstallPaths) => {
      assert.equal(target.state, paths.state);
      changes.push(enabled);
      return { ...status, startAtLogin: enabled };
    },
    dispatch: (_target: InstallPaths, action: "repair" | "remove") => { jobs.push(action); },
  };
  const read = async (value: unknown) => value;
  const route = (method: string, url: string, payload?: unknown, from?: string) =>
    controlSettingsRoute(request(method, from), url, origin, () => read(payload), paths.state,
      afterResponse => replies.push(afterResponse), ops);
  assert.deepEqual(await route("GET", startupPath), {
    status: 200, body: { installPath: paths.repo, service: status, supported: true },
  });
  assert.equal((await route("PUT", startupPath, { startAtLogin: false }, origin + ".invalid"))?.status, 403);
  assert.equal((await route("PUT", startupPath, { startAtLogin: false, command: "stop" }, origin))?.status, 400);
  assert.equal((await route("POST", servicePath, { action: "remove", confirmed: false }, origin))?.status, 400);
  assert.equal((await route("POST", servicePath, { action: "repair", confirmed: true, path: "/tmp/foreign" }, origin))?.status, 400);
  assert.deepEqual(changes, []);
  assert.deepEqual(jobs, []);
  assert.deepEqual(await route("PUT", startupPath, { startAtLogin: false }, origin), {
    status: 200, body: { installPath: paths.repo, service: { ...status, startAtLogin: false }, supported: true },
  });
  assert.deepEqual(changes, [false]);
  assert.deepEqual(await route("POST", servicePath, { action: "repair", confirmed: true }, origin), {
    status: 202, body: { accepted: true },
  });
  assert.deepEqual(jobs, []);
  replies[0]?.();
  assert.deepEqual(jobs, ["repair"]);
});

test("Control Settings leaves an installation without owned registration unchanged", async (t) => {
  const paths = instance(t);
  const notInstalled = { installed: false, running: false, startAtLogin: null };
  function unexpected(): never { assert.fail("Unowned registration must remain unchanged"); }
  const ops = {
    resolveRoot: () => paths.repo,
    readService: () => Promise.resolve(notInstalled),
    setStartup: unexpected,
    dispatch: unexpected,
  };
  assert.deepEqual(await controlSettingsRoute(request("GET"), startupPath, origin, unexpected, paths.state, undefined, ops), {
    status: 200, body: { installPath: paths.repo, supported: true, service: notInstalled },
  });
  assert.equal((await controlSettingsRoute(request("PUT", origin), startupPath, origin, async () => ({ startAtLogin: true }),
    paths.state, undefined, ops))?.status, 409);
  assert.equal((await controlSettingsRoute(request("POST", origin), servicePath, origin, async () => ({ action: "remove", confirmed: true }),
    paths.state, () => assert.fail("Unowned maintenance cannot be scheduled"), ops))?.status, 409);
});

for (const platform of ["darwin", "linux", "win32"] as const) {
  test(`Control Settings verifies ${platform} startup without stopping a running service`, async (t) => {
    const paths = instance(t);
    const definition = controlServiceDefinition(paths, platform);
    let enabled = true;
    const calls: [string, string[]][] = [];
    const gui = `gui/${process.getuid?.() ?? 0}`;
    const command = (program: string, args: readonly string[]) => {
      calls.push([program, [...args]]);
      if (program === "launchctl") {
        if (args[0] === "print-disabled") return `"${definition.label}" => ${enabled ? "enabled" : "disabled"}`;
        if (args[0] === "enable" && args[1] === `${gui}/${definition.label}`) enabled = true;
        if (args[0] === "disable" && args[1] === `${gui}/${definition.label}`) enabled = false;
        if (args[0] === "print") {
          if (!calls.some(([, recorded]) => recorded[0] === "bootstrap")) throw new Error("Could not find service");
          return `path = ${definition.registration}\nprogram = ${definition.program}\narguments = {\n  ${definition.program}\n  ${definition.launcher}\n  --service\n}\nstate = running`;
        }
      }
      if (program === "systemctl") {
        if (args.includes("--property=UnitFileState")) return enabled ? "enabled" : "disabled";
        if (args.includes("--property=ActiveState")) return "active";
        if (args[1] === "enable" && args.length === 3) enabled = true;
        if (args[1] === "disable" && args.length === 3) enabled = false;
      }
      if (program === "schtasks") {
        if (args.includes("/XML") && args[0] === "/Query") return `<Task><RegistrationInfo><Description>Agentkit Control managed service:${definition.id}</Description></RegistrationInfo><Settings><Enabled>${enabled}</Enabled></Settings></Task>`;
        if (args[0] === "/Query" && args.includes("/V")) return "Status: Running";
        if (args[0] === "/Change") enabled = args.includes("/ENABLE");
      }
      return "";
    };
    await controlServiceAction("install", paths, platform, command);
    assert.deepEqual(await readControlServiceSettings(paths, platform, command), { installed: true, running: true, startAtLogin: true });
    const mutationStart = calls.length;
    assert.deepEqual(await setControlServiceStartup(false, paths, platform, command),
      { installed: true, running: true, startAtLogin: false });
    assert.deepEqual(await setControlServiceStartup(true, paths, platform, command),
      { installed: true, running: true, startAtLogin: true });
    const operations = calls.slice(mutationStart).flatMap(([, args]) => args);
    assert.ok(operations.includes(platform === "win32" ? "/DISABLE" : "disable"));
    assert.ok(operations.includes(platform === "win32" ? "/ENABLE" : "enable"));
    assert.ok(!operations.some((argument) => ["--now", "/End", "stop", "bootout"].includes(argument)));
  });
}

test("initial Control setup resolves only its owned packaged release if the installer receipt is absent", async (t) => {
  const { managedInstallationRoot } = await import(new URL("../../dist/hooks/telemetry/inventory.mjs", import.meta.url).href) as typeof import("../../hooks/telemetry/inventory.mts");
  const paths = instance(t, resolve("dist"));
  const platform = process.platform;
  if (!["darwin", "linux", "win32"].includes(platform)) return t.skip("Control service platforms only");
  if (platform === "win32") process.env.USERNAME ??= "AgentkitTest";
  const command = (program: string, args: readonly string[]) => {
    if (program === "launchctl" && args[0] === "print") throw new Error("Could not find service");
    return "";
  };
  await controlServiceAction("install", paths, platform, command);
  assert.equal(managedInstallationRoot(paths.state), paths.repo);
  const receipt = join(paths.state, "installation.json");
  mkdirSync(paths.state, { recursive: true });
  writeFileSync(receipt, "{", { mode: 0o600 });
  assert.equal(managedInstallationRoot(paths.state), undefined);
  rmSync(receipt);
  const definition = controlServiceDefinition(paths, platform);
  const launcher = readFileSync(definition.launcher, "utf8");
  assert.match(launcher, /"--open" \? "--open-control" : "--service"/);
  const registration = readFileSync(definition.registration, "utf8");
  writeFileSync(definition.registration, "// unrelated registration");
  assert.equal(managedInstallationRoot(paths.state), undefined);
  writeFileSync(definition.registration, registration);
  assert.equal(managedInstallationRoot(paths.state), paths.repo);
  writeFileSync(definition.launcher, "// unrelated script");
  assert.equal(managedInstallationRoot(paths.state), undefined);
});

test("Linux browser repairs use an independent unit and preserve disabled startup", async (t) => {
  const paths = instance(t);
  const freehand = join(paths.home, "Custom Freehand profile");
  const definition = controlServiceDefinition(paths, "linux");
  const calls: [string, string[]][] = [];
  let enabled = false;
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, [...args]]);
    if (args.includes("--property=UnitFileState")) return enabled ? "enabled" : "disabled";
    if (args.includes("--property=ActiveState")) return "active";
    if (args[1] === "enable") enabled = true;
    if (args[1] === "disable") enabled = false;
    return "";
  };
  await controlServiceAction("install", { ...paths, tools: { ...paths.tools, freehand } }, "linux", command);
  const record = JSON.parse(readFileSync(definition.record, "utf8")) as { environment: Record<string, string> };
  record.environment.CODEX_HOME = join(paths.home, "custom-agent-profile");
  writeFileSync(definition.record, JSON.stringify(record), { mode: 0o600 });
  await setControlServiceStartup(false, paths, "linux", command);
  calls.length = 0;
  dispatchControlMaintenance(paths, "repair", "linux", command);
  assert.deepEqual(calls, [["systemd-run", ["--user", "--collect", "--quiet",
    `--setenv=XDG_CONFIG_HOME=${paths.config}`, `--setenv=XDG_DATA_HOME=${join(paths.data, "..")}`,
    "--", process.execPath, join(paths.repo, "hooks", "runtime", "control-service.mjs"), "--maintenance", "repair", paths.state]]]);
  await maintainControlService("repair", paths, "linux", command);
  assert.deepEqual(await readControlServiceSettings(paths, "linux", command), { installed: true, running: true, startAtLogin: false });
  const repaired = JSON.parse(readFileSync(definition.record, "utf8")) as { environment: Record<string, string> };
  assert.equal(repaired.environment.CODEX_HOME, join(paths.home, "custom-agent-profile"));
  assert.equal(repaired.environment.FREEHAND_HOME, freehand);
  assert.ok(calls.some(([program, args]) => program === "systemctl" &&
    args.join(" ") === `--user disable ${definition.unit}.service`));
});

test("Windows browser maintenance uses an owned one-off task and does not end its own host task", (t) => {
  const paths = instance(t);
  mkdirSync(paths.state, { recursive: true });
  let name = "";
  let xml = "";
  const commands: string[][] = [];
  const command = (program: string, args: readonly string[]) => {
    assert.equal(program, "schtasks");
    commands.push([...args]);
    if (args[0] === "/Create") {
      name = args[2] ?? "";
      xml = readFileSync(args[4] ?? "", "utf8");
    }
    return xml;
  };
  dispatchControlMaintenance(paths, "remove", "win32", command);
  assert.deepEqual(commands.map(args => args[0]), ["/Create", "/Run"]);
  assert.match(xml, /--maintenance remove/);
  assert.doesNotMatch(xml, /LogonTrigger/);
  assert.match(name, /^Agentkit Control maintenance /);
  assert.deepEqual(commands[1], ["/Run", "/TN", name]);
  deleteMaintenanceTask(name.split(" ").at(-1) ?? "", command);
  assert.deepEqual(commands.slice(-2), [["/Query", "/TN", name, "/XML"], ["/Delete", "/F", "/TN", name]]);
  assert.throws(() => deleteMaintenanceTask("arbitrary-task", command), /Invalid maintenance task ID/);
});

test("Control rejects an owned launcher pointing at the source checkout without a packaged installer", async t => {
  const { managedInstallationRoot } = await import("../../hooks/telemetry/inventory.mts");
  const paths = instance(t, resolve("."));
  if (process.platform === "win32") process.env.USERNAME ??= "AgentkitTest";
  await controlServiceAction("install", paths, process.platform, (program, args) => {
    if (program === "launchctl" && args[0] === "print") throw new Error("Could not find service");
    return "";
  });
  assert.equal(managedInstallationRoot(paths.state), undefined);
});
