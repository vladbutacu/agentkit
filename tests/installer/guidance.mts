import { posix } from "node:path";

export function guidanceIssues(files: ReadonlyMap<string, string>) {
  const errors: string[] = [];
  const warnings: string[] = [];
  const paragraphs = new Map<string, string>();
  const passages = new Map<string, { file: string; line: number; text: string }>();
  const edges = new Map<string, string[]>();
  const reachable = new Set<string>();
  for (const [file, text] of files) {
    // These are user document templates copied as a directory, not agent instructions.
    if (file.startsWith("features/obsidian/vault/references/vault-setup/vault/")) continue;
    const router = file.endsWith("/SKILL.md");
    if (router || file.startsWith("instructions/")) reachable.add(file);
    const parts = file.split("/references/")[1]?.split("/");
    if (parts && parts.length > 2) errors.push(`Reference depth exceeds two levels: ${file}`);
    const words = text.match(/\S+/g)?.length ?? 0;
    if ((router && words > 400) || (file === "instructions/global.md" && words > 800)) {
      warnings.push(`Review reading budget: ${file} (${words} words)`);
    }
    const body = text.replace(/^```[^\n]*\n[\s\S]*?^```[ \t]*$/gm, block => block.replace(/[^\n]/g, ""));
    for (const match of body.matchAll(/^[^\n]+(?:\n[^\n]+)*/gm)) {
      const paragraph = match[0];
      if (paragraph.length < 180) continue;
      const location = `${file}:${body.slice(0, match.index).split("\n").length}`;
      const previous = paragraphs.get(paragraph);
      if (previous) warnings.push(`Review duplicate guidance: ${previous} and ${location}`);
      paragraphs.set(paragraph, location);
    }
    // A long shared phrase can hide different instructions. Leave the decision to a reviewer.
    for (const [index, line] of body.split("\n").entries()) {
      if (!/^[\p{L}*0-9-]/u.test(line)) continue;
      const words = line.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
      for (let i = 0; i + 12 <= words.length; i++) {
        const phrase = words.slice(i, i + 12).join(" ");
        const prior = passages.get(phrase);
        if (!prior) passages.set(phrase, { file, line: index + 1, text: line });
        else if (prior.file !== file && prior.text !== line) {
          warnings.push(`Review possible conflict: ${prior.file}:${prior.line} and ${file}:${index + 1}`);
          break;
        }
      }
    }
    const links = [...body.matchAll(/\]\(([^ )#]+\.md)(?:#[^)]*)?\)/g)].map(match => match[1]!);
    if (router) for (const match of body.matchAll(/`(references\/[^`]+\.md)`/g)) links.push(match[1]!);
    const targets = links.filter(link => !link.includes(":")).map(link => posix.join(posix.dirname(file), link));
    for (const target of targets) if (!files.has(target)) errors.push(`${file}: missing ${target}`);
    edges.set(file, targets);
  }
  for (const file of reachable) for (const target of edges.get(file) ?? []) reachable.add(target);
  for (const file of edges.keys()) if (!reachable.has(file)) errors.push(`unreachable guidance: ${file}`);
  return { errors, warnings };
}
