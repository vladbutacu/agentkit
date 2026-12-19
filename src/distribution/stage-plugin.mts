import { chmodSync, copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cleanupAfterFailure, errorText } from "../../hooks/runtime/value.mts";
import { pathToFileURL } from "node:url";
import { buildRuntime } from "./runtime-artifacts.mts";
import { generatedRuntimeFiles } from "./runtime-inventory.mts";
import { pluginFiles } from "./plugin-files.mts";
import { validateRelativeRuntimeImports } from "./runtime-dependencies.mts";

const makefile = `ifneq ($(lastword $(MAKEFILE_LIST)),Makefile)
$(error Run make in the Agentkit package directory)
endif

.DEFAULT_GOAL := help
.PHONY: help update uninstall

help:
\t@echo "Targets: update, uninstall"

update:
\t$(error Run node with the absolute path to hooks/runtime/install.mjs and --update from outside the installation)

uninstall:
\tnode hooks/runtime/install.mjs --uninstall
`;

export async function stagePlugin(destination: string, root: string, compiledRoot?: URL) {
  if (lstatSync(destination, { throwIfNoEntry: false })) {
    throw new Error(`Destination already exists: ${destination}`);
  }

  const files = pluginFiles.filter(name => !compiledRoot || !generatedRuntimeFiles.includes(name)).map((name) => {
    const source = join(root, name);
    const stat = lstatSync(source, { throwIfNoEntry: false });
    if (!stat) {
      throw new Error(`Missing required plugin file: ${name}`);
    }
    if (!stat.isFile() || realpathSync(source) !== source) {
      throw new Error(`Expected a regular plugin file without symlinks: ${name}`);
    }
    return { name, source, mode: stat.mode & 0o777 };
  });

  mkdirSync(destination);
  try {
    for (const { name, source, mode } of files) {
      const target = join(destination, name);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
      chmodSync(target, mode);
    }
    if (compiledRoot) {
      await buildRuntime({ compiledRoot, checkoutRoot: pathToFileURL(destination + "/"), write: true });
    }
    const codex = JSON.parse(readFileSync(join(destination, ".codex-plugin/plugin.json"), "utf8"));
    const { name, version, description, hooks, interface: presentation, extensions } = codex;
    writeFileSync(join(destination, "plugin.json"), JSON.stringify({
      name, version, description,
      extensions: { "com.openai": { ...extensions["com.openai"], hooks, interface: presentation } },
    }, null, 2) + "\n");
    writeFileSync(join(destination, "Makefile"), makefile);
    writeFileSync(join(destination, ".agentkit-package"), "agentkit\n");
    // Pi loads the package root as a Pi package; ship only its resource declarations, not the development manifest.
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    writeFileSync(join(destination, "package.json"), `${JSON.stringify({
      name: "agentkit", private: true, pi: manifest.pi, "pi-subagents": manifest["pi-subagents"],
    }, null, 2)}\n`);
    writeFileSync(join(destination, "hooks/band/evals-enabled.ts"), "export const showEvals = false\n");
    validateRelativeRuntimeImports(destination, [...pluginFiles, "hooks/band/evals-enabled.ts"]);
  } catch (error) {
    cleanupAfterFailure(error, `plugin staging at ${destination}`, () => rmSync(destination, { recursive: true, force: true }));
  }
}

if (import.meta.main) try {
  const destination = process.argv[2];
  if (!destination || process.argv.length !== 3) {
    throw new Error("Usage: npm run package -- <absent-destination>");
  }
  const cwd = realpathSync(".");
  const source = cwd === realpathSync(new URL("../../", import.meta.url)) ? join(cwd, "dist") : cwd;
  await stagePlugin(resolve(destination), source);
} catch (error) {
  console.error(errorText(error));
  process.exitCode = 1;
}
