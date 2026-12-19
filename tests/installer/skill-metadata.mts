import assert from "node:assert/strict";

// The shipped metadata subset permits only quoted strings for this key.
export function autoinvoke(text: string): boolean | undefined {
  const block = text.split(/^---[ \t]*$/m)[1]?.match(/^metadata:\n((?:[ \t]+.*\n?)+)/m)?.[1];
  if (!block) return undefined;
  const values = [...block.matchAll(/^ +opencode\/autoinvoke: *(.*)$/gm)];
  if (values.length !== 1) throw new Error("Expected one opencode/autoinvoke");
  const value = values[0]?.[1]?.match(/^(["'])(true|false)\1$/)?.[2];
  if (!value) throw new Error("Expected a portable boolean string");
  return value === "true";
}

export function frontmatter(text: string, name: string): Map<string, string> {
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  assert.ok(match?.[1], `Missing or unclosed frontmatter: ${name}`);
  const fields = new Map<string, string>();
  const lines = match[1].split("\n");
  for (const [index, line] of lines.entries()) {
    const field = /^([\w-]+):\s*(.*)$/.exec(line);
    const key = field?.[1];
    if (!key) continue;
    const value = field[2]?.trim() ?? "";
    if (!/^[>|][-+]?$/u.test(value)) {
      fields.set(key, value);
      continue;
    }
    const body: string[] = [];
    for (const line of lines.slice(index + 1)) {
      if (line && !/^\s/.test(line)) break;
      body.push(line);
    }
    const indent = body.find((line) => line.trim())?.search(/\S/) ?? 0;
    fields.set(key, body.map((line) => line.slice(indent)).join(value.startsWith(">") ? " " : "\n").trim());
  }
  return fields;
}

// Agentkit writes a strict YAML subset so both gates can check the same policy.
export function checkOpenAI(text: string | undefined, name: string, manual: boolean) {
  if (text === undefined && !manual) return;
  assert.ok(text, name);
  const lines = text.trimEnd().split(/\r?\n/);
  if (lines[0] === "interface:") {
    lines.shift();
    for (const field of ["display_name", "short_description", "default_prompt"]) {
      const prefix = "  " + field + ": ";
      const line = lines.shift();
      assert.ok(line && line.startsWith(prefix), name + " " + field);
      const value = JSON.parse(line.slice(prefix.length));
      assert.ok(typeof value === "string" && value.trim(), field);
      if (field === "default_prompt") assert.ok(value.includes("$" + name + " "), name);
    }
  }
  if (manual || lines.length) assert.deepEqual(lines, ["policy:", "  allow_implicit_invocation: " + !manual], name);
}
