import { startDashboardClient } from "./dashboard-client.js";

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

startDashboardClient();
