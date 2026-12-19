import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { installerDependencyManifest } from "../installer/updates/runtime-manifest.mts";
import { runtimeArtifacts } from "./runtime-inventory.mts";

type Options = {
  /** Where the compiled sources are. */
  compiledRoot: URL;
  /** Root of the generated plugin. */
  checkoutRoot: URL;
  /** Rewrite the files instead of checking that they are current. */
  write: boolean;
};

/** Builds or checks every generated runtime file. Returns the exit status. */
export async function buildRuntime(
  { compiledRoot, checkoutRoot, write }: Options,
  artifacts: typeof runtimeArtifacts = runtimeArtifacts,
  manifestPath: string = installerDependencyManifest,
): Promise<number> {
  let installerDependencies: string[] | undefined;
  let status = 0;

  for (const [compiledPath, runtimePath, bundle, external] of artifacts) {
    const compiled = new URL(compiledPath, compiledRoot);
    const runtime = new URL(runtimePath, checkoutRoot);
    let contents = readFileSync(compiled, "utf8");
    if (bundle) {
      const { build } = await import("esbuild");
      const result = await build({
        absWorkingDir: fileURLToPath(new URL("../", compiledRoot)),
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
      const output = result.outputFiles[0]!; // one entry point gives one output file
      contents = output.text;
      if (runtimePath === "hooks/runtime/install.mjs") {
        const metadata = Object.values(result.metafile.outputs).find((item) => item.entryPoint?.endsWith("src/installer/install.mjs"));
        if (!metadata) throw new Error("No installer bundle metadata produced");
        const externalDependencies = metadata.imports.filter((item) => item.external && item.path.startsWith("."));
        if (externalDependencies.length) {
          throw new Error(`Installer bundle must be self-contained: ${externalDependencies.map(({ path }) => path).join(", ")}`);
        }
        installerDependencies = [];
      }
    }
    contents = contents.replaceAll("\r\n", "\n");
    if (write) {
      mkdirSync(new URL(".", runtime), { recursive: true });
      writeFileSync(runtime, contents, "utf8");
    } else if (!existsSync(runtime) ||
        readFileSync(runtime, "utf8").replaceAll("\r\n", "\n") !== contents) {
      console.error(`${runtimePath} is out of date. Run npm run build:runtime.`);
      status = 1;
      break;
    }
  }

  if (installerDependencies !== undefined) {
    const manifest = `${JSON.stringify(installerDependencies)}\n`;
    const manifestFile = new URL(manifestPath, checkoutRoot);
    if (write) writeFileSync(manifestFile, manifest, "utf8");
    else if (!existsSync(manifestFile) || readFileSync(manifestFile, "utf8").replaceAll("\r\n", "\n") !== manifest) {
      console.error(`${manifestPath} is out of date. Run npm run build:runtime.`);
      status = 1;
    }
  } else if (status === 0 && write) {
    throw new Error("Installer dependency manifest was not generated");
  }
  return status;
}

// The entry point runs only from the compiled copy, by the npm scripts and by the release test in a temporary folder.
/* node:coverage ignore next 4 */
if (import.meta.main) {
  const compiledRoot = new URL("../../", import.meta.url);
  process.exitCode = await buildRuntime({ compiledRoot, checkoutRoot: new URL("../dist/", compiledRoot), write: false });
}
