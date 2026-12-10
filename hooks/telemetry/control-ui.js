import { deliveryLabels, installationHelp, renderInventory, toolLabel, vaultHelp } from "./inventory-view.js";
import { startVisualSetup } from "./control-setup.js";
import { startReleaseControls } from "./control-updates.js";
import { cacheDashboardBearer, forgetDashboardBrowser, rememberDashboardBrowser } from "./session-token.js";

const screens = ["overview", "analytics", "settings", "setup"];
const activeStatus = { current: "Current", missing: "Missing", drifted: "Drifted", disabled: "Disabled", unmanaged: "Unmanaged", unknown: "Unknown" };
const toolMarks = { codex: "codex.svg", claude: "claude-code.svg", cursor: "cursor.svg" };

const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const byId = (id) => document.getElementById(id);
const show = (id, value = "") => { byId(id).textContent = value; };

function controlLink(label, screen, tool) {
  const link = node("a", label);
  const params = new URLSearchParams({ view: screen });
  if (tool) params.set("tool", tool);
  link.href = "?" + params;
  link.dataset.controlNav = "";
  return link;
}

function agentkitStatusFor(tool, hooksNeedTrust = false) {
  if (hooksNeedTrust && tool.enrolled && tool.delivery === "plugin") return ["Hooks need trust", "reload"];
  if (tool.status === "current" && tool.runningVersion && tool.version && tool.runningVersion.value !== tool.version.value) {
    return ["Reload needed", "reload"];
  }
  return [activeStatus[tool.status] ?? "Unknown", tool.status ?? "unknown"];
}

function vaultFor(tool) {
  return tool.features.find(feature => feature.id === "obsidian");
}

function toolInventoryNode(tool, selected, hooksNeedTrust = false) {
  const row = node("tr");
  const toolCell = node("td");
  const toolName = toolLabel(tool.id);
  const toolLabelNode = node("span", toolName, "control-tool-name");
  if (Object.hasOwn(toolMarks, tool.id)) {
    const icon = node("img");
    icon.src = "/control-logos/" + toolMarks[tool.id];
    icon.alt = "";
    toolLabelNode.prepend(icon);
  }
  toolCell.append(toolLabelNode);
  const status = node("td", tool.detected ? "Installed" : "Not detected");
  if (!tool.detected) status.dataset.state = "not-detected";
  const version = node("td", tool.version?.value ?? "—");
  if (tool.enrolled) {
    const [label, state] = agentkitStatusFor(tool, hooksNeedTrust);
    const health = node("span", label, "control-tool-health");
    health.dataset.state = state;
    version.append(health);
  }
  const vault = vaultFor(tool);
  const vaultState = vault?.status === "enabled" ? "On" : !tool.enrolled ? "—" : vault?.status === "missing" ? "Off" : "Unknown";
  const action = node("td");
  const canInstall = tool.actions?.some(item => item.id === "install");
  if (canInstall || tool.enrolled) {
    const manage = controlLink(canInstall ? "Set up" : selected ? "Close" : "Manage", canInstall ? "setup" : "overview",
      selected ? undefined : tool.id);
    manage.id = `manage-${tool.id}`;
    manage.setAttribute("aria-label", canInstall ? `Set up ${toolName}` : selected ? `Close ${toolName} settings` : `Manage ${toolName}`);
    if (!canInstall) manage.setAttribute("aria-expanded", String(selected));
    if (selected) manage.setAttribute("aria-controls", "inventory-tools");
    action.append(manage);
  }
  row.append(toolCell, status, version, node("td", deliveryLabels[tool.delivery] ?? "—"), node("td", vaultState), action);
  return row;
}

export function startControlUi(token, defaultView, browserAccess = true) {
  const review = byId("control-review");
  const details = byId("inventory-tools");
  byId("control-install-help").append(installationHelp(document, "control-install-methods"));
  byId("control-vault-help").append(vaultHelp(document, "control-vault-feature"));
  let inventory;
  let actions;
  let currentView;
  let currentTool;
  let setupTarget;
  let confirm;
  let focusAfterClose;
  let settingsVersion = 0;
  let browserRemembered;
  let browserUpdating = false;
  const rememberButton = byId("control-remember-browser");
  byId("control-browser-access").hidden = !browserAccess;

  async function request(path, body, method = body === undefined ? "GET" : "POST") {
    const headers = { authorization: `Bearer ${token}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await fetch(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : `Request failed (${response.status}).`);
    return data;
  }

  function showReview(title, content, action) {
    confirm = action;
    focusAfterClose = document.activeElement;
    show("control-review-title", title);
    byId("control-review-content").replaceChildren(content);
    show("control-review-status");
    byId("control-review-confirm").disabled = false;
    if (!review.open) review.showModal();
    byId("control-review-close").focus();
  }

  byId("control-review-close").addEventListener("click", () => review.close());
  review.addEventListener("close", () => { confirm = undefined; focusAfterClose?.focus(); });
  byId("control-review-confirm").addEventListener("click", async event => {
    const submit = event.currentTarget;
    if (!confirm || submit.disabled) return;
    submit.disabled = true;
    try {
      await confirm();
      if (review.open) review.close();
    } catch (error) {
      show("control-review-status", error instanceof Error ? error.message : "The change failed.");
    } finally { submit.disabled = false; }
  });

  async function loadSettings() {
    const version = ++settingsVersion;
    const [service, retention, browser] = await Promise.allSettled([
      request("/api/control/settings"), request("/api/settings"),
      browserAccess && request("/api/session/remember"),
    ]);
    if (version !== settingsVersion) return;
    if (service.status === "fulfilled") drawSettings(service.value);
    else show("control-settings-status", service.reason.message);
    if (retention.status === "fulfilled") {
      const days = retention.value.retentionDays;
      show("control-retention", days === null ? "Keep activity indefinitely" : `Keep the last ${days} ${days === 1 ? "day" : "days"}`);
    }
    if (browserAccess && !browserUpdating) {
      if (browser.status === "fulfilled") drawBrowserAccess(browser.value.remembered);
      else show("control-browser-status", browser.reason.message);
    }
  }
  byId("settings").addEventListener("close", () => { if (currentView === "settings") void loadSettings(); });

  function drawSettings({ installPath, service, supported }) {
    show("control-install-path", installPath ?? "Unknown");
    show("control-service-line", !service.running ? "Local service not running" :
      service.startAtLogin ? "Running · starts at login" : "Local service running");
    const startup = byId("control-startup");
    startup.disabled = !supported || service.startAtLogin === null;
    startup.checked = service.startAtLogin === true;
    byId("control-repair").disabled = !supported || !service.installed;
    byId("control-uninstall").disabled = !supported || !service.installed;
  }

  function drawBrowserAccess(remembered) {
    browserRemembered = remembered;
    rememberButton.textContent = remembered ? "Revoke remembered browser" : "Remember this browser";
    rememberButton.disabled = typeof remembered !== "boolean";
    show("control-browser-status", remembered ? "A browser is remembered." : "");
  }

  rememberButton.addEventListener("click", async () => {
    browserUpdating = true;
    rememberButton.disabled = true;
    let reopen = false;
    try {
      if (browserRemembered) {
        const { token: nextToken } = await request("/api/session/remember", undefined, "DELETE");
        forgetDashboardBrowser();
        drawBrowserAccess(false);
        reopen = true;
        if (cacheDashboardBearer(nextToken)) location.reload();
        else show("control-browser-status", "Browser access revoked. Reopen Agentkit Control from the shortcut.");
        return;
      }
      const { credential } = await request("/api/session/remember", {});
      try { rememberDashboardBrowser(credential); }
      catch (error) {
        const { token: nextToken } = await request("/api/session/remember", undefined, "DELETE");
        cacheDashboardBearer(nextToken);
        throw error;
      }
      drawBrowserAccess(true);
      show("control-browser-status", "This browser is remembered. Bookmark this page to open Control again.");
    } catch (error) {
      show("control-browser-status", error instanceof Error ? error.message : "Could not change browser access.");
    } finally {
      browserUpdating = false;
      rememberButton.disabled = reopen;
    }
  });

  byId("control-startup").addEventListener("change", async (event) => {
    const toggle = event.currentTarget;
    const value = toggle.checked;
    settingsVersion++;
    toggle.disabled = true;
    try {
      drawSettings(await request("/api/control/settings", { startAtLogin: value }, "PUT"));
      show("control-settings-status", value ? "Control will start at login." : "Control will stay open until you quit or sign out.");
    } catch (error) {
      toggle.checked = !value;
      toggle.disabled = false;
      show("control-settings-status", error.message);
    }
  });
  for (const [id, action, title, copy] of [
    ["control-repair", "repair", "Repair Control service", "Control may disconnect during repair. Reopen it from the operating system shortcut afterward."],
    ["control-uninstall", "remove", "Remove Control service", "This removes the startup entry and operating system shortcut. Agentkit integrations and telemetry data stay on this computer."],
  ]) {
    byId(id).addEventListener("click", () => showReview(title, node("p", copy), async () => {
      await request("/api/control/service", { action, confirmed: true });
      show("control-settings-status", action === "repair" ? "Repair queued. Reopen Control from the shortcut if this page disconnects." : "Service removal queued.");
    }));
  }

  const setup = startVisualSetup({ request, refreshInventory: () => actions?.refreshInventory() });
  const updates = startReleaseControls({ request, showReview });
  let hookTrust;
  let hookCheck;
  const hookButton = byId("codex-hook-check");

  function codexUsesPlugin() {
    return inventory?.tools.some(tool => tool.id === "codex" && tool.enrolled && tool.delivery === "plugin");
  }

  function drawHookTrust() {
    const pending = codexUsesPlugin() && hookTrust?.status === "needs-review" ? hookTrust.pending : 0;
    byId("codex-hook-notice").hidden = !pending;
    show("codex-hook-title", pending ? `Codex is not running ${pending} Agentkit ${pending === 1 ? "hook" : "hooks"}` : "");
    drawInventory();
  }

  function checkCodexHooks(fresh = false) {
    if (!codexUsesPlugin() || hookCheck) return hookCheck;
    hookButton.disabled = true;
    hookButton.textContent = "Checking…";
    hookCheck = request(`/api/codex-hooks${fresh ? "?fresh=1" : ""}`)
      .then(value => { hookTrust = value; }, () => { hookTrust = { status: "unknown" }; })
      .finally(() => {
        hookCheck = undefined;
        hookButton.disabled = false;
        hookButton.textContent = "Check again";
        drawHookTrust();
      });
    return hookCheck;
  }
  hookButton.addEventListener("click", () => { void checkCodexHooks(true); });

  function drawSetup() {
    setup.render(inventory, setupTarget);
    if (inventory) setupTarget = undefined;
  }

  function showInventory(value, callbacks) {
    const firstCheck = !inventory;
    inventory = value;
    actions = callbacks;
    show("control-installed", inventory.agentkit.version === "unknown" ? "" : `Agentkit ${inventory.agentkit.version}`);
    show("control-overview-notice", "");
    drawInventory();
    if (currentView === "setup") drawSetup();
    updates.setInventory(inventory);
    if (firstCheck) void checkCodexHooks();
  }

  function drawInventory() {
    if (!inventory) return;
    byId("control-tool-table").hidden = !inventory.tools.length;
    byId("control-inventory-rows").replaceChildren(...inventory.tools.flatMap(tool => {
      const selected = currentView === "overview" && tool.id === currentTool && tool.enrolled;
      const row = toolInventoryNode(tool, selected, tool.id === "codex" && hookTrust?.status === "needs-review");
      if (!selected) return [row];
      renderInventory(document, details, { ...inventory, tools: [tool] }, actions.onVaultChange, actions.onToolAction, true);
      const detailRow = node("tr", "", "control-tool-details");
      const cell = node("td");
      cell.colSpan = row.cells.length;
      cell.append(details);
      detailRow.append(cell);
      return [row, detailRow];
    }));
  }

  function navigate(focus = false) {
    const params = new URL(location.href).searchParams;
    const wanted = params.get("view");
    const previousView = currentView;
    const previousTool = currentTool;
    currentTool = params.get("tool");
    const showUpdates = wanted === "updates" || wanted === "settings" && params.get("section") === "updates";
    currentView = showUpdates ? "settings" : wanted === "tools" || wanted === "features" ? "overview" : screens.includes(wanted) ? wanted : defaultView;
    for (const section of document.querySelectorAll("[data-control-page]")) section.hidden = section.dataset.controlPage !== currentView;
    for (const link of document.querySelectorAll(".control-rail nav [data-control-nav]")) {
      if (new URL(link.href).searchParams.get("view") === currentView) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (currentView === "overview") drawInventory();
    if (focus && previousView === "overview" && currentView === "overview" && previousTool !== currentTool) {
      if (currentTool) details.querySelector("h3")?.focus();
      else byId(`manage-${previousTool}`)?.focus();
    } else if (showUpdates) {
      byId("control-updates-title").focus();
    } else if (focus) {
      window.scrollTo(0, 0);
      document.querySelector(`[data-control-page="${currentView}"] h1`)?.focus({ preventScroll: true });
    }
    if (currentView === "settings") void loadSettings();
    if (!previousView || currentView === "settings" || currentView === "overview" && previousView !== currentView) {
      void updates.refresh();
    }
    if (currentView === "setup") {
      setupTarget = currentTool;
      drawSetup();
    }
  }

  document.addEventListener("click", event => {
    const link = event.target instanceof Element && event.target.closest("a[data-control-nav]");
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    const next = new URL(location.href);
    const selection = new URL(link.href).searchParams;
    next.searchParams.set("view", selection.get("view"));
    for (const key of ["tool", "section"]) {
      if (selection.has(key)) next.searchParams.set(key, selection.get(key));
      else next.searchParams.delete(key);
    }
    next.hash = "";
    history.pushState(history.state, "", next);
    navigate(true);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      for (const help of document.querySelectorAll(".installation-help:hover")) help.setAttribute("data-dismissed", "");
    }
  });
  window.addEventListener("popstate", () => navigate(true));
  const refreshVisibleReleases = () => {
    if (document.hidden) return;
    void updates.refresh();
    void checkCodexHooks(true);
  };
  document.addEventListener("visibilitychange", refreshVisibleReleases);
  window.setInterval(refreshVisibleReleases, 60 * 60 * 1_000);
  navigate();
  if (currentView !== "settings") void loadSettings();
  return showInventory;
}
