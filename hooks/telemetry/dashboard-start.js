import { startDashboardClient } from "./dashboard-client.js";
import { startControlUi } from "./control-ui.js";
import { exchangeDashboardCredential } from "./session-token.js";

const theme = document.querySelector("select#theme");
if (theme instanceof HTMLSelectElement) {
  const url = new URL(location.href);
  const preset = url.searchParams.get("theme");
  theme.value = preset === "dark" || preset === "light" ? preset : "system";
  const apply = () => {
    if (theme.value === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme.value;
  };
  apply();
  theme.addEventListener("change", () => {
    apply();
    const current = new URL(location.href);
    if (theme.value === "system") current.searchParams.delete("theme");
    else current.searchParams.set("theme", theme.value);
    history.replaceState(history.state, "", current);
  });
}

const legacyToken = /^#[a-f0-9]{64}$/.test(location.hash) ? location.hash.slice(1) : undefined;
void exchangeDashboardCredential().then(exchangeToken => {
  const token = exchangeToken ?? legacyToken;
  if (!token) throw new Error("Open Agentkit Control from its operating system shortcut.");
  if (legacyToken) history.replaceState(history.state, "", `${location.pathname}${location.search}`);
  const onInventory = startControlUi(token, legacyToken ? "analytics" : "overview");
  startDashboardClient({ token, onInventory });
}).catch(error => {
  const notice = document.querySelector("#control-auth-status");
  if (notice) {
    notice.textContent = error instanceof Error ? error.message : "Could not authenticate the dashboard launch.";
    notice.classList.add("error");
  }
});
