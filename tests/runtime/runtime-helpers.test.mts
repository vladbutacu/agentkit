import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { writeControlRecord } from "../../hooks/runtime/control-record.mts";

const posix = process.platform !== "win32";

// The authored sources and the compiled copies that the installer loads are separate files, so both run the same checks.
const copies = [
  ["authored", "../../hooks/runtime/"], ["compiled", "../../.typescript-build/hooks/runtime/"],
] as const;
const extension = (kind: string) => kind === "authored" ? ".mts" : ".mjs";
const load = <T,>(kind: string, base: string, name: string): Promise<T> => import(new URL(`${base}${name}${extension(kind)}`, import.meta.url).href) as Promise<T>;

function folder(t: TestContext, name = "agentkit runtime ") {
  const path = mkdtempSync(join(realpathSync(tmpdir()), name));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

function withEnv(t: TestContext, values: Record<string, string | undefined>) {
  const saved = Object.keys(values).map((name) => [name, process.env[name]] as const);
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  t.after(() => { for (const [name, value] of saved) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
}

function asPlatform(t: TestContext, platform: NodeJS.Platform) {
  const original = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { value: platform });
  t.after(() => Object.defineProperty(process, "platform", original));
}

for (const [kind, base] of copies) {
  type Value = typeof import("../../hooks/runtime/value.mts");
  type Process = typeof import("../../hooks/runtime/process.mts");
  type Paths = typeof import("../../hooks/runtime/tool-paths.mts");

  test(`${kind} value helpers recognise records and explain errors without secrets`, async () => {
    const { isRecord, errorText } = await load<Value>(kind, base, "value");
    assert.equal(isRecord({}), true);
    for (const value of [null, [], "x", 5, undefined]) assert.equal(isRecord(value), false);
    assert.equal(errorText("plain"), "plain");
    assert.equal(errorText(42), "Unknown error");
    assert.equal(errorText(null), "Unknown error");
    const text = errorText(new Error("call https://user:pw@example.invalid/x?access_token=abc&key=def failed password=hunter2 token=t2"));
    assert.doesNotMatch(text, /pw@|abc|def|hunter2|t2/);
    assert.match(text, /\[redacted\]/);
    assert.match(errorText(new Error("x".repeat(900))), /…$/);
    const loop = new Error("loop");
    const aggregate = new AggregateError([loop, loop], "many", { cause: loop });
    assert.match(errorText(aggregate), /Repeated error omitted/);
    let deep: Error = new Error("bottom");
    for (let level = 0; level < 6; level++) deep = new Error(`level ${level}`, { cause: deep });
    assert.match(errorText(deep), /Additional error details omitted/);
    let aggregated: Error = new AggregateError([new Error("inner")], "bottom");
    for (let level = 0; level < 3; level++) aggregated = new Error(`wrap ${level}`, { cause: aggregated });
    assert.match(errorText(aggregated), /Additional error details omitted/);
    const wide = new AggregateError(Array.from({ length: 12 }, (_, index) => new Error(`failure ${index}`)), "wide");
    assert.match(errorText(wide), /Additional error details omitted/);
    assert.match(errorText(new AggregateError([], "empty")), /empty/);
    assert.equal(errorText(new Error("ok", { cause: undefined })), "ok");
  });

  test(`${kind} cleanup helpers keep the first failure and report a second one beside it`, async () => {
    const { cleanupAfterFailure, withCleanup } = await load<Value>(kind, base, "value");
    const operation = new Error("operation");
    assert.throws(() => cleanupAfterFailure(operation, "stage", () => undefined), (error) => error === operation);
    assert.throws(() => cleanupAfterFailure(operation, "stage", () => { throw new Error("cleanup"); }), (error) =>
      error instanceof AggregateError && error.errors[0] === operation && /stage/.test(error.message));
    let cleaned = 0;
    assert.equal(withCleanup("stage", () => 7, () => { cleaned++; }), 7);
    assert.throws(() => withCleanup("stage", () => { throw operation; }, () => { cleaned++; }), (error) => error === operation);
    assert.equal(cleaned, 2);
  });

  test(`${kind} executable lookup honours the search path, the execute bit and Windows extensions`, { skip: process.platform === "win32" && "relies on the execute bit, which Windows does not have" }, async (t) => {
    const { executable } = await load<Process>(kind, base, "process");
    const bin = folder(t);
    const other = folder(t);
    writeFileSync(join(bin, "tool"), "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(bin, "plain"), "data", { mode: 0o644 });
    mkdirSync(join(bin, "dir"));
    assert.equal(executable("tool", `${other}${delimiter}${bin}`), join(bin, "tool"));
    assert.equal(executable("tool", ""), undefined);
    assert.equal(executable("tool", `${delimiter}${delimiter}`), undefined);
    assert.equal(executable("missing", bin), undefined);
    assert.equal(executable("dir", bin), undefined);
    if (posix) assert.equal(executable("plain", bin), undefined);
    withEnv(t, { PATH: bin });
    assert.equal(executable("tool"), join(bin, "tool"));
    withEnv(t, { PATH: undefined });
    assert.equal(executable("tool"), undefined);
    asPlatform(t, "win32");
    writeFileSync(join(bin, "winexe.EXE"), "x", { mode: 0o755 });
    writeFileSync(join(bin, "script.BAT"), "x", { mode: 0o755 });
    withEnv(t, { PATHEXT: undefined });
    assert.equal(executable("winexe", bin), join(bin, "winexe.EXE").replace(/\.EXE$/, ".EXE"));
    withEnv(t, { PATHEXT: ".COM;.CMD" });
    assert.equal(executable("script", bin), undefined);
    withEnv(t, { PATHEXT: ".BAT" });
    assert.equal(executable("script", bin), join(bin, "script.BAT"));
    assert.equal(executable("tool.exe", bin), undefined);
  });

  test(`${kind} Windows executable names are recognised by extension`, async () => {
    const { isWindowsExecutable } = await load<Process>(kind, base, "process");
    for (const name of ["a.exe", "A.EXE", "b.com", "dir/c.Com"]) assert.equal(isWindowsExecutable(name), true, name);
    for (const name of ["a.cmd", "a.bat", "exe", "a.exe.txt", ""]) assert.equal(isWindowsExecutable(name), false, name);
  });

  test(`${kind} commands run on the host, and Windows scripts never receive multiline arguments`, { skip: !posix && "uses POSIX shebang scripts" }, async (t) => {
    const { spawnOnHost } = await load<Process>(kind, base, "process");
    const options = { encoding: "utf8" as const };
    assert.equal(spawnOnHost(process.execPath, ["-e", "process.stdout.write('hi')"], options).stdout, "hi");
    const bin = folder(t);
    const script = (name: string) => {
      writeFileSync(join(bin, name), `#!${process.execPath}\nprocess.stdout.write("ran:" + process.argv.slice(2).join(","));\n`, { mode: 0o755 });
      chmodSync(join(bin, name), 0o755);
    };
    script("viaexe.EXE");
    script("viacmd.CMD");
    withEnv(t, { PATH: `${bin}${delimiter}${process.env.PATH}`, PATHEXT: ".EXE;.CMD" });
    asPlatform(t, "win32");
    assert.equal(spawnOnHost("viaexe", ["a"], options).stdout, "ran:a");
    assert.equal(spawnOnHost("viacmd", ["a", "b"], options).stdout, "ran:a,b");
    assert.throws(() => spawnOnHost("viacmd", ["a\nb"], options), /multiline arguments/);
    assert.throws(() => spawnOnHost("viacmd", ["a\rb"], options), /multiline arguments/);
    assert.equal(spawnOnHost("viaexe", ["a\nb"], options).stdout, "ran:a\nb");
    assert.equal(spawnOnHost(process.execPath, ["-e", "process.stdout.write('direct')"], options).stdout, "direct");
  });

  test(`${kind} command lines split like a shell on POSIX and keep backslashes on Windows`, async () => {
    const { splitCommand } = await load<Process>(kind, base, "process");
    assert.deepEqual(splitCommand("a b  c", false), ["a", "b", "c"]);
    assert.deepEqual(splitCommand("  ", false), []);
    assert.deepEqual(splitCommand("", false), []);
    assert.deepEqual(splitCommand(`a "b c" 'd e' f\\ g`, false), ["a", "b c", "d e", "f g"]);
    assert.deepEqual(splitCommand(`"a\\"b" "c\\\\d" "e\\nf" 'g\\h'`, false), ['a"b', "c\\d", "e\\nf", "g\\h"]);
    assert.deepEqual(splitCommand(`a""b ''`, false), ["ab", ""]);
    assert.deepEqual(splitCommand("a\tb\nc\rd", false), ["a", "b", "c", "d"]);
    assert.deepEqual(splitCommand(`C:\\tools\\run.exe "C:\\My Files\\x"`, true), ["C:\\tools\\run.exe", "C:\\My Files\\x"]);
    assert.throws(() => splitCommand("a \\", false), /No escaped character/);
    assert.throws(() => splitCommand('a "b', false), /No closing quotation/);
    assert.throws(() => splitCommand("a 'b", true), /No closing quotation/);
    assert.deepEqual(splitCommand("a b"), ["a", "b"]);
  });

  test(`${kind} install paths follow the environment and a profile's own overrides`, async (t) => {
    const { installPaths, isTool, tools } = await load<Paths>(kind, base, "tool-paths");
    const home = folder(t);
    withEnv(t, { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: undefined, XDG_STATE_HOME: undefined, XDG_DATA_HOME: undefined, CODEX_HOME: undefined,
      CLAUDE_CONFIG_DIR: undefined, VIBE_HOME: undefined, FREEHAND_HOME: undefined, PI_CODING_AGENT_DIR: undefined, KIRO_HOME: undefined });
    const defaults = installPaths("/repo");
    assert.equal(defaults.home, homedir());
    assert.equal(defaults.state, join(home, ".local", "state", "agentkit"));
    assert.equal(defaults.tools.codex, join(home, ".codex"));
    assert.equal(defaults.tools.opencode, join(home, ".config", "opencode"));
    assert.equal(defaults.tools.pi, join(home, ".pi", "agent"));
    assert.equal("kiroCliProfile" in defaults, false);
    for (const tool of tools) assert.equal(isTool(tool), true);
    for (const value of ["nobody", 5, null, undefined]) assert.equal(isTool(value), false);

    withEnv(t, { XDG_CONFIG_HOME: join(home, "cfg"), XDG_STATE_HOME: join(home, "st"), XDG_DATA_HOME: join(home, "da"), CODEX_HOME: join(home, "cx"),
      CLAUDE_CONFIG_DIR: join(home, "cl"), FREEHAND_HOME: join(home, "fh"), VIBE_HOME: "~", PI_CODING_AGENT_DIR: "~/pi-agent" });
    const custom = installPaths("/repo");
    assert.equal(custom.config, join(home, "cfg"));
    assert.equal(custom.state, join(home, "st", "agentkit"));
    assert.equal(custom.data, join(home, "da", "agentkit"));
    assert.equal(custom.tools.codex, join(home, "cx"));
    assert.equal(custom.tools.claude, join(home, "cl"));
    assert.equal(custom.tools.freehand, join(home, "fh"));
    assert.equal(custom.tools.opencode, join(home, "cfg", "opencode"));
    assert.equal(custom.tools.vibe, homedir());
    assert.equal(custom.tools.pi, resolve(homedir() + "/pi-agent"));
    withEnv(t, { VIBE_HOME: "relative-vibe", PI_CODING_AGENT_DIR: resolve("/abs/pi") });
    assert.equal(installPaths("/repo").tools.vibe, resolve("relative-vibe"));
    assert.equal(installPaths("/repo").tools.pi, resolve("/abs/pi"));
  });

  test(`${kind} a custom Kiro profile counts only when it is absolute, not holding the home and not the default`, async (t) => {
    const { installPaths } = await load<Paths>(kind, base, "tool-paths");
    const home = folder(t);
    const elsewhere = folder(t);
    withEnv(t, { HOME: home, USERPROFILE: home });
    const profile = (value: string | undefined) => { withEnv(t, { KIRO_HOME: value }); return installPaths("/repo").kiroCliProfile; };
    assert.equal(profile(undefined), undefined);
    assert.equal(profile(""), undefined);
    assert.equal(profile("relative"), undefined);
    assert.equal(profile(resolve("/")), undefined);
    assert.equal(profile(home), undefined);
    assert.equal(profile(dirname(home)), undefined);
    assert.equal(profile(join(home, "inside")), join(home, "inside"));
    assert.equal(profile(join(home, ".kiro")), undefined);
    assert.equal(profile(elsewhere), elsewhere);
    if (posix) {
      const link = join(folder(t), "link");
      symlinkSync(home, link);
      assert.equal(profile(link), undefined);
    }
    assert.equal(profile(join(elsewhere, "missing")), join(elsewhere, "missing"));
  });

  test(`${kind} tool detection finds a tool by its program, its folder or its editor extension`, { skip: process.platform === "win32" && "relies on the execute bit, which Windows does not have" }, async (t) => {
    const { detectTools, installPaths } = await load<Paths>(kind, base, "tool-paths");
    const home = folder(t);
    const bin = folder(t);
    withEnv(t, { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: undefined, CODEX_HOME: undefined, CLAUDE_CONFIG_DIR: undefined, PATH: bin, KIRO_HOME: undefined,
      VIBE_HOME: undefined, FREEHAND_HOME: undefined, PI_CODING_AGENT_DIR: undefined });
    const paths = installPaths("/repo");
    assert.deepEqual([...detectTools(paths, [])], []);
    const program = (name: string) => writeFileSync(join(bin, name), "#!/bin/sh\n", { mode: 0o755 });
    program("codex");
    program("kirocrew");
    program("kiro-cli");
    program("kiro");
    program("kilo");
    assert.deepEqual([...detectTools(paths, [])].sort(), ["codex", "crew", "kilo", "kiro-cli", "kiro-ide"]);
    rmSync(bin, { recursive: true });
    mkdirSync(bin);
    mkdirSync(join(home, ".claude"));
    mkdirSync(join(home, ".cursor"));
    assert.deepEqual([...detectTools(paths, [])].sort(), ["claude", "cursor", "kilo"].filter((name) => name !== "kilo"));
    const apps = join(home, "Kiro.app");
    mkdirSync(apps);
    assert.equal(detectTools(paths, [apps]).has("kiro-ide"), true);
    assert.equal(detectTools(paths, [join(home, "none")]).has("kiro-ide"), false);
    mkdirSync(join(home, ".config", "kilo"), { recursive: true });
    assert.equal(detectTools(paths, []).has("kilo"), true);
    rmSync(join(home, ".config"), { recursive: true });
    for (const editor of [".vscode", ".vscode-insiders", ".windsurf"]) {
      mkdirSync(join(home, editor, "extensions", "kilocode.kilo-code-3.0.0"), { recursive: true });
      assert.equal(detectTools(paths, []).has("kilo"), true, editor);
      rmSync(join(home, editor), { recursive: true });
    }
    mkdirSync(join(home, ".vscode", "extensions", "other.extension-1.0.0"), { recursive: true });
    writeFileSync(join(home, ".windsurf"), "a file");
    assert.equal(detectTools(paths, []).has("kilo"), false);
  });

test(`${kind} the prose rule is the first line under the Prose heading`, async () => {
  const { proseInstruction } = await load<typeof import("../../hooks/runtime/prose-instruction.mts")>(kind, base, "prose-instruction");
  assert.equal(proseInstruction("# Rules\n\n## Prose\n\n  Write plainly.  \nMore\n"), "Write plainly.");
  assert.equal(proseInstruction("## Prose\r\n\r\nWindows line\r\n"), "Windows line");
  assert.equal(proseInstruction("## Other\n\ntext"), "");
  assert.equal(proseInstruction("## Prose\n\n\n"), "");
  assert.equal(proseInstruction(""), "");
});
}

test("Control records replace a file atomically and refuse to replace anything else", (t) => {
  const directory = folder(t);
  const file = join(directory, "nested", "state.json");
  writeControlRecord(file, { a: 1 });
  writeControlRecord(file, { a: 2, b: "x" });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { a: 2, b: "x" });
  assert.deepEqual(readdirSync(join(directory, "nested")), ["state.json"]);
  mkdirSync(join(directory, "folder"));
  assert.throws(() => writeControlRecord(join(directory, "folder"), {}), /non-file Control state/);
});
