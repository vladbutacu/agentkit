export function recoveryDiagnostic(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@")
    .replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
}
