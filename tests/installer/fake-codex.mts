import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { TestContext } from "node:test";

/** Puts a stand-in `codex` first on PATH that answers the app-server model list; nothing real is started. */
export function fakeCodex(t: TestContext, models: { id: string; efforts: string[] }[] = [{ id: "model-a", efforts: ["low", "high"] }]): void {
  const bin = mkdtempSync(join(tmpdir(), "agentkit fake codex "));
  const original = process.env.PATH;
  const originalExt = process.env.PATHEXT;
  const windows = process.platform === "win32";
  const data = models.map((model) => ({ id: model.id, model: model.id, displayName: model.id.toUpperCase(), hidden: false,
    supportedReasoningEfforts: model.efforts.map((reasoningEffort) => ({ reasoningEffort })) }));
  const helper = join(bin, "server.mjs");
  writeFileSync(helper, `import { createInterface } from "node:readline";
    createInterface({ input: process.stdin }).on("line", (line) => {
      const request = JSON.parse(line);
      if (request.id === 1) console.log(JSON.stringify({ id: 1, result: {} }));
      if (request.id === 2) console.log(JSON.stringify({ id: 2, result: { data: ${JSON.stringify(data)} } }));
    });`);
  const launcher = join(bin, windows ? "codex.cmd" : "codex");
  writeFileSync(launcher, windows ? `@echo off\r\n"${process.execPath}" "${helper}"\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${helper}"\n`);
  chmodSync(launcher, 0o755);
  mkdirSync(bin, { recursive: true });
  process.env.PATH = `${bin}${delimiter}${original ?? ""}`;
  if (windows) process.env.PATHEXT = ".EXE;.CMD;.BAT";
  t.after(() => {
    if (original === undefined) delete process.env.PATH; else process.env.PATH = original;
    if (originalExt === undefined) delete process.env.PATHEXT; else process.env.PATHEXT = originalExt;
    rmSync(bin, { recursive: true, force: true });
  });
}
