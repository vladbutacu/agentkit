export function proseInstruction(rules) {
    return /^## Prose\r?\n\r?\n([^\r\n]+)/m.exec(rules)?.[1]?.trim() ?? "";
}
