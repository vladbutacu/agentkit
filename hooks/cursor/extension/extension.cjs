const { execFile } = require("node:child_process");
const { readFileSync, realpathSync } = require("node:fs");
const { isAbsolute, join } = require("node:path");
const { promisify } = require("node:util");
const vscode = require("vscode");

const run = promisify(execFile);
const action = "agentkit.openDashboard";

function extensionSource() {
  const directory = realpathSync(__dirname);
  try {
    const origin = readFileSync(join(directory, ".agentkit-source"), "utf8").trim();
    if (!isAbsolute(origin)) throw new Error("Invalid Agentkit source path");
    return origin;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return directory;
  }
}

function activate(context) {
  const button = vscode.window.createStatusBarItem("agentkit.dashboard", vscode.StatusBarAlignment.Left);
  button.name = "Agentkit dashboard";
  button.text = "$(graph) Agentkit";
  button.tooltip = "Open Agentkit dashboard";
  button.accessibilityInformation = { label: "Open Agentkit dashboard", role: "button" };
  button.command = action;
  const command = vscode.commands.registerCommand(action, async () => {
    try {
      const source = extensionSource();
      const dashboard = join(source, "..", "..", "telemetry", "dashboard.mjs");
      await run("node", [dashboard, "--open"], { cwd: source, windowsHide: true, timeout: 10_000 });
    } catch {
      void vscode.window.showErrorMessage("Could not open the Agentkit dashboard. Check that Agentkit is installed and Node.js 26 is available to Cursor.");
    }
  });
  context.subscriptions.push(button, command);
  button.show();
}

module.exports = { activate };
