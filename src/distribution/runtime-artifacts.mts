import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { installerDependencyManifest, parseInstallerDependencies } from "../installer/updates/runtime-manifest.mjs";
import { runtimeArtifacts } from "./runtime-inventory.mjs";

const compiledRoot = new URL("../../", import.meta.url);
const checkoutRoot = new URL("../", compiledRoot);
const write = process.argv[2] === "--write";
let installerDependencies: string[] | undefined;

for (const [compiledPath, runtimePath, bundle, external] of runtimeArtifacts) {
  const compiled = new URL(compiledPath, compiledRoot);
  const runtime = new URL(runtimePath, checkoutRoot);
  let contents = readFileSync(compiled, "utf8");
  if (bundle) {
    const { build } = await import("esbuild");
    const result = await build({
      absWorkingDir: fileURLToPath(checkoutRoot),
      entryPoints: [fileURLToPath(compiled)],
      external,
      bundle: true,
      metafile: true,
      format: "esm",
      platform: "node",
      target: "node26",
      banner: { js: 'import { createRequire as requireForBundle } from "node:module"; const require = requireForBundle(import.meta.url);' },
      write: false,
    });
    const output = result.outputFiles[0];
    if (!output) throw new Error(`No bundle produced for ${compiledPath}`);
    contents = output.text;
    if (runtimePath === "hooks/runtime/install.mjs") {
      const metadata = Object.values(result.metafile.outputs).find((item) => item.entryPoint?.endsWith("src/installer/install.mjs"));
      if (!metadata) throw new Error("No installer bundle metadata produced");
      const externalDependencies = [...new Set(metadata.imports.filter((item) => item.external && item.path.startsWith("."))
        .map((item) => {
          const dependency = resolve(dirname(runtimePath), item.path);
          const relativePath = relative(fileURLToPath(checkoutRoot), dependency);
          if (relativePath === ".." || relativePath.startsWith(`..${sep}`) || relativePath.startsWith(sep)) {
            throw new Error(`Installer runtime dependency escapes package: ${item.path}`);
          }
          return relativePath.split(sep).join("/");
        }))].sort();
      installerDependencies = parseInstallerDependencies(JSON.stringify(externalDependencies));
    }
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

if (installerDependencies !== undefined) {
  const manifest = `${JSON.stringify(installerDependencies)}\n`;
  const manifestFile = new URL(installerDependencyManifest, checkoutRoot);
  if (write) writeFileSync(manifestFile, manifest, "utf8");
  else if (!existsSync(manifestFile) || readFileSync(manifestFile, "utf8") !== manifest) {
    console.error(`${installerDependencyManifest} is out of date. Run npm run build:runtime.`);
    process.exitCode = 1;
  }
} else if (process.exitCode === undefined && write) {
  throw new Error("Installer dependency manifest was not generated");
}
