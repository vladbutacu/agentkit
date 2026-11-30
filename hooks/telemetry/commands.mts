export function isDashboardCommand(prompt: string): boolean {
  return ["/agentkit-dashboard", "open agentkit dashboard"].includes(prompt.trim().toLowerCase());
}
