export function proseInstruction(rules: string): string {
  return /^## Prose\r?\n\r?\n([^\r\n]+)/m.exec(rules)?.[1]?.trim() ?? "";
}
