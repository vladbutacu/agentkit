import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const runtimeArtifacts: readonly (readonly [string, string, boolean?])[] = [
  ["src/distribution/check-node.mjs", "hooks/runtime/check-node.mjs"],
  ["hooks/runtime/process.mjs", "hooks/runtime/process.mjs", true],
  ["hooks/runtime/prose-instruction.mjs", "hooks/runtime/prose-instruction.mjs"],
  ["skills/design/scripts/to-tickets/validate-tickets.mjs", "skills/design/scripts/to-tickets/validate-tickets.mjs"],
  ["skills/repo-ops/scripts/render-template.mjs", "skills/repo-ops/scripts/render-template.mjs"],
  ["skills/repo-ops/scripts/scratch-cleanup.mjs", "skills/repo-ops/scripts/scratch-cleanup.mjs"],
  ["src/installer/release.mjs", "hooks/runtime/release.mjs", true],
  ["hooks/engineering/engineering-mode.mjs", "hooks/engineering/engineering-mode.mjs"],
  ["hooks/engineering/kiro-mode.mjs", "hooks/engineering/kiro-mode.mjs"],
  ["hooks/kilo/server.mjs", "hooks/kilo/server.mjs"],
  ["hooks/telemetry/store.mjs", "hooks/telemetry/store.mjs"],
  ["hooks/telemetry/record.mjs", "hooks/telemetry/record.mjs"],
  ["hooks/telemetry/dashboard.mjs", "hooks/telemetry/dashboard.mjs"],
  ["hooks/engineering/session-stats.mjs", "hooks/engineering/session-stats.mjs"],
  ["hooks/band/stats.mjs", "hooks/band/stats.mjs"],
  ["hooks/opencode/server.js", "hooks/opencode/server.js"],
  ["hooks/opencode/session-stats.mjs", "hooks/opencode/session-stats.mjs"],
  ["skills/frontend/scripts/upstreams/upstreams.mjs", "skills/frontend/scripts/upstreams/upstreams.mjs"],
  ["skills/repo-ops/scripts/repo-bootstrap/bootstrap.mjs", "skills/repo-ops/scripts/repo-bootstrap/bootstrap.mjs"],
  ["src/installer/install.mjs", "hooks/runtime/install.mjs", true],
  ["src/engineering/ticket-execution.mjs", "hooks/runtime/ticket-execution.mjs", true],
  ["skills/capabilities/scripts/registry/capability.mjs", "skills/capabilities/scripts/registry/capability.mjs"],
  ["skills/writing/scripts/prose/unslop_lint.mjs", "skills/writing/scripts/prose/unslop_lint.mjs"],
  ["skills/writing/scripts/prose/unslop_data.mjs", "skills/writing/scripts/prose/unslop_data.mjs"],
  ["features/obsidian/scripts/vault.mjs", "features/obsidian/scripts/vault.mjs"],
  ["features/obsidian/scripts/vault-sessions.mjs", "features/obsidian/scripts/vault-sessions.mjs"],
  ["features/obsidian/scripts/vault-dream.mjs", "features/obsidian/scripts/vault-dream.mjs"],
  ["features/obsidian/scripts/vault-prune.mjs", "features/obsidian/scripts/vault-prune.mjs"],
];

const compiledRoot = new URL("../../", import.meta.url);
const checkoutRoot = new URL("../", compiledRoot);
const write = process.argv[2] === "--write";

for (const [compiledPath, runtimePath, bundle] of runtimeArtifacts) {
  const compiled = new URL(compiledPath, compiledRoot);
  const runtime = new URL(runtimePath, checkoutRoot);
  let contents = readFileSync(compiled, "utf8");
  if (bundle) {
    const { buildSync } = await import("esbuild");
    const output = buildSync({
      absWorkingDir: fileURLToPath(checkoutRoot),
      entryPoints: [fileURLToPath(compiled)],
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node26",
      banner: { js: 'import { createRequire as requireForBundle } from "node:module"; const require = requireForBundle(import.meta.url);' },
      write: false,
    }).outputFiles[0];
    if (!output) throw new Error(`No bundle produced for ${compiledPath}`);
    contents = output.text;
  }
  contents = contents.replaceAll("\r\n", "\n");
  if (write) {
    writeFileSync(runtime, contents, "utf8");
  } else if (!existsSync(runtime) ||
      readFileSync(runtime, "utf8").replaceAll("\r\n", "\n") !== contents) {
    console.error(`${runtimePath} is out of date. Run npm run build:runtime.`);
    process.exitCode = 1;
    break;
  }
}
