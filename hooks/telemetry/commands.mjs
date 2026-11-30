export function isDashboardCommand(prompt) {
    return ["/agentkit-dashboard", "open agentkit dashboard"].includes(prompt.trim().toLowerCase());
}
