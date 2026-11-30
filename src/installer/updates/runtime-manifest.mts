export const installerDependencyManifest = "hooks/runtime/install-dependencies.json";
const packageModule = /^(?:[A-Za-z0-9_-]+\.)?[A-Za-z0-9_-]+(?:\/[A-Za-z0-9._-]+)*\.(?:mjs|js|cjs)$/;

export function parseInstallerDependencies(text: string): string[] {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (cause) { throw new Error("Invalid installer runtime dependency manifest", { cause }); }
  if (!Array.isArray(value) || !value.every((file) => typeof file === "string" && packageModule.test(file) &&
      !file.split("/").some((part) => part === "." || part === ".."))) {
    throw new Error("Invalid installer runtime dependency manifest");
  }
  if (new Set(value).size !== value.length) throw new Error("Invalid installer runtime dependency manifest");
  return value;
}
