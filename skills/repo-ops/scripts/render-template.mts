import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { EOL } from "node:os";
import { inspect, parseArgs } from "node:util";
import { isRecord } from "../../../hooks/runtime/value.mts";

const templates = new URL("../templates/", import.meta.url);
const placeholder = /\{\{([A-Z_]+)\}\}/g;
const hostKeys = new Set(["GIT_HOST_NAME", "GIT_TOKEN_VAR", "GIT_TOKEN_HINT", "ISSUES_SUFFIX"]);
const otherHost = "other";
class SettingsError extends Error {}
export const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const usage = `Usage:
  render-template.mjs <makefile|pyproject> list NAME
  render-template.mjs <makefile|pyproject> render NAME --set KEY=VALUE ... --out PATH`;

function readText(file: URL): string {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file)).replaceAll(/\r\n?/g, "\n");
}

function templateText(family: "makefile" | "pyproject", name: string): string {
  const folder = new URL(`${family}-generator/`, templates);
  const matches = readdirSync(folder).filter((file) => file.startsWith(`${name}.`));
  const file = matches[0];
  if (matches.length !== 1 || file === undefined) throw new Error(`unknown template: ${name}`);
  return readText(new URL(encodeURIComponent(file), folder));
}

function required(text: string): Set<string> {
  const keys = new Set(Array.from(text.matchAll(placeholder), ([, key]) => key as string));
  if ([...keys].some((key) => hostKeys.has(key))) keys.add("GIT_HOST");
  return keys;
}

function parseSettings(pairs: string[]): Map<string, string> {
  const settings = new Map<string, string>();
  for (const pair of pairs) {
    const separator = pair.indexOf("=");
    if (separator <= 0) throw new SettingsError(`expected KEY=VALUE, got: ${pair}`);
    const key = pair.slice(0, separator);
    if (settings.has(key)) throw new SettingsError(`duplicate setting: ${key}`);
    settings.set(key, pair.slice(separator + 1));
  }
  return settings;
}

export function fillGitHost(keys: Set<string>, settings: Map<string, string>,
  source = () => readText(new URL("git-hosts.json", templates))): void {
  const host = settings.get("GIT_HOST");
  if (host === undefined || host === otherHost) return;

  const hosts: unknown = JSON.parse(source());
  if (!isRecord(hosts)) throw new Error("expected an object in git-hosts.json");
  if (!Object.hasOwn(hosts, host)) {
    throw new SettingsError(`unknown GIT_HOST: ${host}. Expected one of ${[...Object.keys(hosts), otherHost].join(", ")}`);
  }
  const values = hosts[host];
  if (!isRecord(values)) throw new Error(`expected an object for GIT_HOST: ${host}`);
  for (const [key, value] of Object.entries(values)) {
    if (!keys.has(key) || settings.has(key)) continue;
    if (typeof value !== "string") throw new Error(`expected a string for ${host}.${key} in git-hosts.json`);
    settings.set(key, value);
  }
}

function render(text: string, keys: Set<string>, settings: Map<string, string>): string {
  const missing = [...keys].filter((key) => !settings.has(key));
  const unused = [...settings.keys()].filter((key) => !keys.has(key));
  if (missing.length || unused.length) {
    const format = (values: string[]) => `[${values.sort().map((value) => inspect(value)).join(", ")}]`;
    throw new SettingsError(`missing: ${format(missing)}; unused: ${format(unused)}`);
  }
  return text.replace(placeholder, (_, key: string) => settings.get(key)!);
}

export function main(argv: string[]): number {
  const [family, command, ...args] = argv;
  if (family === "--help" || family === "-h" || command === "--help" || command === "-h") {
    console.log(usage);
    return 0;
  }
  if ((family !== "makefile" && family !== "pyproject") || (command !== "list" && command !== "render")) {
    console.error(usage);
    return 2;
  }

  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: { set: { type: "string", multiple: true }, out: { type: "string" }, help: { type: "boolean", short: "h" } },
    });
  } catch (error) {
    console.error(`error: ${messageOf(error)}`);
    return 2;
  }
  const { positionals: [name], values } = parsed;
  if (values.help) {
    console.log(usage);
    return 0;
  }
  if (parsed.positionals.length !== 1 || name === undefined ||
      (command === "render" ? values.out === undefined : values.out !== undefined || values.set !== undefined)) {
    console.error(usage);
    return 2;
  }

  let settings: Map<string, string> | undefined;
  if (command === "render") {
    try {
      settings = parseSettings(values.set ?? []);
    } catch (error) {
      console.error(`error: ${messageOf(error)}`);
      return 2;
    }
  }

  try {
    const text = templateText(family, name);
    const keys = required(text);
    if (command === "list") {
      process.stdout.write(`${[...keys].sort().join(EOL)}${EOL}`);
    } else if (values.out !== undefined) {
      fillGitHost(keys, settings!);
      writeFileSync(values.out, render(text, keys, settings!).replaceAll("\n", EOL), "utf8");
    }
  } catch (error) {
    console.error(`error: ${messageOf(error)}`);
    return error instanceof SettingsError ? 2 : 1;
  }
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
