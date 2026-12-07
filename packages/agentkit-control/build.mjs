import { chmod, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";

const directory = import.meta.dirname;
const output = join(directory, "bin", "agentkit-control.mjs");
await build({
  entryPoints: [join(directory, "bootstrap.mts")],
  outfile: output,
  bundle: true,
  platform: "node",
  target: "node26",
  format: "esm",
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
await chmod(output, 0o755);
await copyFile(join(directory, "../../LICENSE"), join(directory, "LICENSE"));
