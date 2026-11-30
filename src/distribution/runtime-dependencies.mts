import { lstatSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative, resolve, sep } from "node:path";

const staticImports = /\b(?:import\s+(?:[^;"']+?\s+from\s+)?|export\s+[^;"']+?\s+from\s+)['"]([^'"]+)['"]/g;
const dynamicImports = /\b(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g;
const sourceFile = /\.(?:cjs|cts|js|jsx|mjs|mts|ts|tsx)$/;
const sourceExtensions = [".mjs", ".js", ".cjs", ".mts", ".ts", ".tsx", ".cts", ".jsx", ".d.mts", ".d.cts", ".d.ts"];

function resolveDependency(path: string): string | undefined {
  if (lstatSync(path, { throwIfNoEntry: false })?.isFile()) return path;
  if (sourceFile.test(path)) return undefined;
  return sourceExtensions.map((extension) => path + extension)
    .find((candidate) => lstatSync(candidate, { throwIfNoEntry: false })?.isFile());
}

export function validateRelativeRuntimeImports(root: string, runtimeFiles: readonly string[]): void {
  const packageRoot = resolve(root);
  for (const file of runtimeFiles) {
    if (!sourceFile.test(file)) continue;
    const importer = join(packageRoot, file);
    const source = readFileSync(importer, "utf8");
    for (const pattern of [staticImports, dynamicImports]) {
      pattern.lastIndex = 0;
      for (const match of source.matchAll(pattern)) {
        const specifier = match[1];
        if (!specifier?.startsWith(".")) continue;
        const dependencyPath = resolve(dirname(importer), specifier);
        const dependency = resolveDependency(dependencyPath);
        const fromRoot = relative(packageRoot, dependency ?? dependencyPath);
        if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || fromRoot.startsWith(sep)) {
          throw new Error(`Runtime import escapes package: ${file} -> ${specifier}`);
        }
        if (!dependency) {
          throw new Error(`Missing runtime dependency: ${file} -> ${specifier} (${normalize(fromRoot)})`);
        }
      }
    }
  }
}
