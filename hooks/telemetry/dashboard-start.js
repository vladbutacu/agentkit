import { startDashboardClient } from "./dashboard-client.js";
import { startControlUi } from "./control-ui.js";
import { exchangeDashboardCredential } from "./session-token.js";
import { installSheet } from "./control-sheet.js";

installSheet(document);

const theme = document.getElementById("theme");
if (theme) {
  const buttons = [...theme.querySelectorAll("button[data-v]")];
  const url = new URL(location.href);
  const preset = url.searchParams.get("theme");
  const choose = value => {
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.v === value));
    if (value === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = value;
  };
  choose(preset === "dark" || preset === "light" ? preset : "system");
  theme.addEventListener("click", event => {
    const button = event.target instanceof Element ? event.target.closest("button[data-v]") : null;
    if (!button) return;
    choose(button.dataset.v);
    const current = new URL(location.href);
    if (button.dataset.v === "system") current.searchParams.delete("theme");
    else current.searchParams.set("theme", button.dataset.v);
    history.replaceState(history.state, "", current);
  });
}

const legacyToken = /^#[a-f0-9]{64}$/.test(location.hash) ? location.hash.slice(1) : undefined;
void (async () => {
  const token = legacyToken ?? await exchangeDashboardCredential();
  if (!token) throw new Error("Open Agentkit Control from its operating system shortcut.");
  if (legacyToken) history.replaceState(history.state, "", `${location.pathname}${location.search}`);
  const onInventory = startControlUi(token, legacyToken ? "analytics" : "overview", !legacyToken);
  startDashboardClient({ token, onInventory });
})().catch(error => {
  const notice = document.querySelector("#control-auth-status");
  if (notice) {
    notice.textContent = error instanceof Error ? error.message : "Could not authenticate the dashboard launch.";
    notice.classList.add("error");
  }
});
