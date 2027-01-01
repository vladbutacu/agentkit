import { deliveryLabels, installationHelp, toolLabel, toolMark, vaultHelp } from "./inventory-view.js";
import { startVisualSetup } from "./control-setup.js";
import { startReleaseControls, startToolUpdates } from "./control-updates.js";
import { cacheDashboardBearer, expireSettings, forgetDashboardBrowser, rememberDashboardBrowser } from "./session-token.js";
import { icon, status } from "./control-icons.js";
import { closeSheet, openSheet, sheetPane } from "./control-sheet.js";

const screens = ["overview", "analytics", "settings", "setup"];
const analyticsTabs = ["overview", "delegation", "skills", "references", "sessions", "review"];
const activeStatus = { current: ["Up to date", "ok"], missing: ["Missing", "bad"], drifted: ["Drifted", "warn"], disabled: ["Disabled", "none"], unmanaged: ["Unmanaged", "none"], unknown: ["Unknown", "none"] };

const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const byId = (id) => document.getElementById(id);
const show = (id, value = "") => { byId(id).textContent = value; };
const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const dateTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** @param {number|undefined} at */
function seenLabel(at) {
  if (!at) return "Never";
  const today = new Date().toDateString();
  const day = new Date(at).toDateString();
  if (day === today) return `Today, ${time.format(at)}`;
  if (day === new Date(Date.now() - 86_400_000).toDateString()) return "Yesterday";
  return dateTime.format(at);
}

/** Status is a word and an icon shape; the tool list and the panel use the same pair. */
function toolStatus(tool, hooksNeedTrust = false) {
  if (!tool.enrolled) return tool.detected ? ["none", "Not set up"] : ["none", "Not detected"];
  if (hooksNeedTrust && tool.delivery === "plugin") return ["warn", "Hooks need trust"];
  if (tool.status === "current" && tool.runningVersion && tool.version && tool.runningVersion.value !== tool.version.value) return ["info", "Reload needed"];
  const [text, kind] = activeStatus[tool.status] ?? activeStatus.unknown;
  return [kind, text];
}

const vaultFor = (tool) => tool.features.find(feature => feature.id === "obsidian");
const canToggleVault = (tool) => {
  const vault = vaultFor(tool);
  return Boolean(vault && tool.enrolled && (vault.managed ?? (tool.id === "codex" || tool.id === "claude")));
};

function toolRow(tool, selected, hooksNeedTrust) {
  const row = node("button", "", "tr");
  row.type = "button";
  row.dataset.id = tool.id;
  row.dataset.sheetOpener = "";
  if (selected) row.setAttribute("aria-current", "true");
  const name = node("span", "", "nm");
  const label = node("span", toolLabel(tool.id), "clamp2");
  label.title = toolLabel(tool.id);
  name.append(toolMark(document, tool.id), label);
  const [kind, text] = toolStatus(tool, hooksNeedTrust);
  const vault = vaultFor(tool);
  const vaultState = vault?.status === "enabled" ? "On" : !tool.enrolled ? "—" : vault?.status === "missing" ? "Off" : "Unknown";
  const method = node("span", tool.enrolled ? deliveryLabels[tool.delivery] ?? "—" : "—", "ell");
  const seen = node("span", seenLabel(tool.runningVersion?.observedAt), "t-detail ell");
  row.append(name, status(kind, text), node("span", tool.version?.value ?? "—", "mono nw"), method, node("span", vaultState), seen, icon("chev-r", "sm chev"));
  return row;
}

export function startControlUi(token, defaultView, browserAccess = true) {
  const review = byId("control-review");
  const details = byId("inventory-tools");
  let inventory;
  let actions;
  let currentView;
  let currentTab;
  let currentTool;
  let setupTarget;
  let confirm;
  let focusAfterClose;
  let settingsVersion = 0;
  let browserRemembered;
  let browserUpdating = false;
  const rememberButton = byId("control-remember-browser");
  byId("control-browser-access").hidden = !browserAccess;

  // Confirmations float and clear themselves; errors stay until the next message or a click.
  const timers = new Map();
  for (const toast of document.querySelectorAll(".msg.toast")) {
    new MutationObserver(() => {
      clearTimeout(timers.get(toast));
      if (toast.textContent && !toast.classList.contains("error")) timers.set(toast, setTimeout(() => { toast.textContent = ""; }, 4_500));
    }).observe(toast, { childList: true, characterData: true, subtree: true });
    toast.addEventListener("click", () => { toast.textContent = ""; toast.classList.remove("error"); });
  }

  async function request(path, body, method = body === undefined ? "GET" : "POST") {
    const headers = { authorization: `Bearer ${token}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await fetch(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    if (response.status === 403 && data?.error === "Open the dashboard using its launch link.") {
      expireSettings(document);
    }
    if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : `Request failed (${response.status}).`);
    return data;
  }

  function showReview(title, content, action, label = "Apply change", danger = false) {
    confirm = action;
    focusAfterClose = document.activeElement;
    show("control-review-title", title);
    byId("control-review-content").replaceChildren(content);
    show("control-review-status");
    const submit = byId("control-review-confirm");
    submit.disabled = false;
    submit.textContent = label;
    submit.className = danger ? "btn danger solid" : "btn primary";
    if (!review.open) review.showModal();
    byId("control-review-close").focus();
  }

  byId("control-review-close").addEventListener("click", () => review.close());
  review.addEventListener("close", () => {
    // A close event can arrive after the next review has opened.
    if (review.open) return;
    confirm = undefined;
    focusAfterClose?.focus();
  });
  byId("control-review-confirm").addEventListener("click", async event => {
    const submit = event.currentTarget;
    if (!confirm || submit.disabled) return;
    submit.disabled = true;
    try {
      await confirm();
      if (review.open) review.close();
    } catch (error) {
      show("control-review-status", error.message);
    } finally { submit.disabled = false; }
  });

  async function loadSettings() {
    const version = ++settingsVersion;
    const [service, browser] = await Promise.allSettled([
      request("/api/control/settings"), browserAccess && request("/api/session/remember"),
    ]);
    if (version !== settingsVersion) return;
    if (service.status === "fulfilled") drawSettings(service.value);
    else show("control-settings-status", service.reason.message);
    if (browserAccess && !browserUpdating) {
      if (browser.status === "fulfilled") drawBrowserAccess(browser.value.remembered);
      else show("control-browser-status", browser.reason.message);
    }
    if (currentView === "settings") document.dispatchEvent(new CustomEvent("control:settings"));
  }

  function drawSettings({ installPath, service, supported }) {
    show("control-install-path", installPath ?? "Unknown");
    byId("control-install-path").title = installPath ?? "";
    show("control-service-line", !service.running ? "Local service not running" :
      service.startAtLogin ? "Running · starts at login" : "Local service running");
    byId("control-service").className = `st ${service.running ? "ok" : "warn"}`;
    byId("control-service").firstElementChild.firstElementChild.setAttribute("href", service.running ? "#i-check-circle" : "#i-alert");
    const state = byId("control-service-state");
    state.className = `st ${service.running ? "ok" : "warn"}`;
    state.firstElementChild.firstElementChild.setAttribute("href", service.running ? "#i-check-circle" : "#i-alert");
    state.lastElementChild.textContent = service.running ? "Running" : "Not running";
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
    show("control-browser-status", remembered ? "This browser is remembered" : "Not remembered");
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
        else show("control-settings-status", "Browser access revoked. Reopen Agentkit Control from the shortcut.");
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
      show("control-settings-status", "This browser is remembered. Bookmark this page to open Control again.");
    } catch (error) {
      show("control-settings-status", error.message);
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
  byId("control-copy-path").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(byId("control-install-path").textContent); show("control-settings-status", "Install location copied."); }
    catch { show("control-settings-status", "Could not copy. Select the path and copy it."); }
  });
  for (const [id, action, title, copy, label] of [
    ["control-repair", "repair", "Repair Control service", "Control may disconnect during the repair. Reopen it from the operating system shortcut afterwards.", "Repair"],
    ["control-uninstall", "remove", "Remove Control service", "Removes the startup entry and the operating system shortcut. Agentkit integrations and telemetry data stay on this computer.", "Remove service"],
  ]) {
    byId(id).addEventListener("click", () => showReview(title, node("p", copy, "t-detail prose"), async () => {
      await request("/api/control/service", { action, confirmed: true });
      show("control-settings-status", action === "repair" ? "Repair queued. Reopen Control from the shortcut if this page disconnects." : "Service removal queued.");
    }, label, action === "remove"));
  }

  const setup = startVisualSetup({ request, refreshInventory: () => actions?.refreshInventory() });
  const refreshTools = startToolUpdates(request);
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
    for (const control of document.querySelectorAll("[data-hook-check]")) { control.disabled = true; control.textContent = "Checking…"; }
    hookCheck = request(`/api/codex-hooks${fresh ? "?fresh=1" : ""}`)
      .then(value => { hookTrust = value; }, () => { hookTrust = { status: "unknown" }; })
      .finally(() => {
        hookCheck = undefined;
        for (const control of document.querySelectorAll("[data-hook-check]")) { control.disabled = false; control.textContent = "Check again"; }
        drawHookTrust();
      });
    return hookCheck;
  }
  hookButton.dataset.hookCheck = "";
  hookButton.addEventListener("click", () => { void checkCodexHooks(true); });
  byId("control-release-review").addEventListener("click", () => {
    const install = byId("control-review-update");
    if (install.disabled || install.hidden) go("?view=settings&section=updates");
    else install.click();
  });

  function drawSetup() {
    setup.render(inventory, setupTarget);
    if (inventory) setupTarget = undefined;
  }

  function showInventory(value, callbacks) {
    const firstCheck = !inventory;
    inventory = value;
    actions = callbacks;
    drawInventory();
    if (currentView === "setup") drawSetup();
    updates.setInventory(inventory);
    if (firstCheck) void checkCodexHooks();
  }

  function el(tag, text, className) { return node(tag, text, className); }
  function section(title, ...children) {
    const root = el("section", "", "psec");
    root.append(el("h3", title), ...children);
    return root;
  }
  function row(label, control, help) {
    const root = el("div", "", "prow");
    const lab = el("span", "", "lab");
    const name = el("span", "", "t-item");
    name.style.setProperty("display", "flex");
    name.style.setProperty("align-items", "center");
    name.style.setProperty("gap", "8px");
    name.append(label);
    if (help) name.append(help);
    lab.append(name);
    root.append(lab, control);
    return root;
  }
  /** @param {string} reason Why this is changed in setup; read as the link's description. */
  function setupLink(reason) {
    const link = el("a", "Change in setup", "btn quiet sm");
    link.href = "?view=setup";
    link.dataset.controlNav = "";
    link.title = reason;
    link.setAttribute("aria-label", `Change in setup. ${reason}`);
    return link;
  }
  function button(text, className, onClick) {
    const control = el("button", text, className);
    control.type = "button";
    control.addEventListener("click", onClick);
    return control;
  }
  function notice(kind, title, ...rest) {
    const root = el("div", "", `notice ${kind === "info" ? "info" : ""}`.trim());
    root.append(status(kind, title, true), ...rest);
    return root;
  }

  function drawToolSheet(tool) {
    const name = toolLabel(tool.id);
    const hooks = tool.id === "codex" && hookTrust?.status === "needs-review";
    const [kind, text] = toolStatus(tool, hooks);
    const top = el("div", "", "top");
    const heading = el("h2", "", "t-sec");
    heading.tabIndex = -1;
    const title = el("span", name, "full");
    title.title = name;
    heading.append(toolMark(document, tool.id), title);
    const close = el("button", "", "icon-btn");
    close.type = "button";
    close.dataset.sheetClose = "";
    close.setAttribute("aria-label", "Close tool details");
    close.append(icon("x"));
    const head = el("div");
    const sub = el("div", "", "sub-st");
    sub.append(status(kind, text));
    head.append(heading, sub);
    top.append(head, close);
    const parts = [top];
    if (!tool.enrolled) {
      parts.push(el("p", tool.detected ? "Detected. Agentkit is not installed in this tool yet." : "Not detected on this computer. Install the tool, then choose Check for tools in Set up tools.", "t-detail prose"));
      const wrap = el("div", "", "acts");
      if (tool.detected && tool.actions?.some(item => item.id === "install")) {
        wrap.append(button("Install Agentkit", "btn", () => actions.onToolAction({ tool: tool.id, action: "install" })));
      } else {
        const link = el("a", "Open Set up tools", "btn");
        link.href = "?view=setup";
        link.dataset.controlNav = "";
        wrap.append(link);
      }
      parts.push(wrap);
      details.replaceChildren(...parts);
      return;
    }
    if (hooks) {
      const check = button(hookCheck ? "Checking…" : "Check again", "btn sm", () => { void checkCodexHooks(true); });
      check.dataset.hookCheck = "";
      const wrap = el("div");
      wrap.append(check);
      parts.push(notice("warn", `Codex is not running ${hookTrust.pending} Agentkit ${hookTrust.pending === 1 ? "hook" : "hooks"}`,
        el("span", "Analytics records no Codex activity until they are trusted. In Codex, open Plugins › Agentkit and choose Trust all.", "t-detail prose"), wrap));
    } else if (kind === "info" && text === "Reload needed") {
      parts.push(notice("info", "Reload needed", el("span", `${name} still runs ${tool.runningVersion.value}. Reload it to use ${tool.version.value}.`, "t-detail")));
    }
    const facts = el("dl", "", "facts");
    for (const [label, value, mono] of [["Installed", tool.version?.value ?? "—", true], ["Running", tool.runningVersion?.value ?? "—", true], ["Last seen", seenLabel(tool.runningVersion?.observedAt), false]]) {
      facts.append(el("dt", label, "t-detail"), el("dd", value, mono ? "mono" : ""));
    }
    parts.push(section("Version", facts));
    // Configuration: how the tool loads Agentkit, then its Vault switch.
    const config = [];
    const canNative = tool.delivery === "plugin" || tool.actions?.some(item => item.id === "delivery" && item.value === "native");
    const canLinks = tool.delivery === "links" || tool.actions?.some(item => item.id === "delivery" && item.value === "links");
    if (canNative || canLinks) {
      const group = el("span", "", "seg");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", "Installation method");
      for (const [value, label, present] of [["links", deliveryLabels.links, canLinks], ["native", deliveryLabels.plugin, canNative]]) {
        if (!present) continue;
        const current = (value === "native" ? "plugin" : "links") === tool.delivery;
        const choice = button(label, "", () => { if (!current) actions.onToolAction({ tool: tool.id, action: "delivery", value }); });
        choice.setAttribute("aria-pressed", String(current));
        group.append(choice);
      }
      config.push(row("Installed as", group, installationHelp(document, `method-help-${tool.id}`)));
    } else {
      config.push(row("Installed as", el("span", deliveryLabels[tool.delivery] ?? "—", "t-detail")));
    }
    for (const feature of tool.features) {
      const label = feature.id === "obsidian" ? "Vault" : feature.id === "desloppify" ? "Desloppify" : feature.id;
      if (feature.id === "obsidian" && canToggleVault(tool)) {
        const toggle = el("input", "", "switch");
        toggle.type = "checkbox";
        toggle.id = `vault-${tool.id}`;
        toggle.setAttribute("role", "switch");
        toggle.setAttribute("aria-label", `Enable Vault for ${name}`);
        toggle.checked = feature.configured ?? feature.status === "enabled";
        toggle.addEventListener("change", () => {
          const enabled = toggle.checked;
          toggle.checked = !enabled;
          actions.onVaultChange(tool.id, enabled);
        });
        config.push(row(label, toggle, vaultHelp(document, `vault-help-${tool.id}`)));
      } else {
        // A shared setting is changed in setup, so the row offers that instead of a switch.
        const value = el("span", "", "acts");
        value.append(el("span", feature.status, "t-detail"));
        if (feature.controlNotice) value.append(setupLink(feature.controlNotice));
        config.push(row(label, value));
      }
    }
    parts.push(section("Configuration", ...config));
    if (tool.actions?.some(item => item.id === "repair")) {
      parts.push(section("Maintenance", row("Repair Agentkit",
        button("Repair", "btn", () => actions.onToolAction({ tool: tool.id, action: "repair" })))));
    }
    // Kiro CLI and Kiro IDE share one skill root, so removing one is done for both in setup.
    const sharedRemove = !tool.actions?.some(item => item.id === "remove") && tool.hostActions?.find(item => /setup/i.test(item));
    if (sharedRemove) {
      const danger = section("Danger zone", row("Remove Agentkit", setupLink(sharedRemove)));
      danger.classList.add("danger");
      parts.push(danger);
    }
    if (tool.actions?.some(item => item.id === "remove")) {
      const danger = section("Danger zone", row("Remove Agentkit",
        button("Remove", "btn danger", () => actions.onToolAction({ tool: tool.id, action: "remove" }))));
      danger.classList.add("danger");
      parts.push(danger);
    }
    details.replaceChildren(...parts);
  }

  function drawInventory() {
    if (!inventory) return;
    // The count follows the hook check too, so it is drawn with the rows.
    const need = inventory.tools.filter(tool => ["warn", "bad"].includes(toolStatus(tool, tool.id === "codex" && hookTrust?.status === "needs-review")[0])).length;
    const enrolled = inventory.tools.filter(tool => tool.enrolled).length;
    show("control-overview-notice", `${need ? `${need} ${need === 1 ? "tool needs" : "tools need"} attention · ` : ""}${enrolled} of ${inventory.tools.length} set up`);
    byId("control-tool-table").hidden = !inventory.tools.length;
    const selected = currentView === "overview" ? inventory.tools.find(tool => tool.id === currentTool) : undefined;
    const rows = byId("control-inventory-rows");
    // Rebuilding the rows must not drop the keyboard focus from the row the person is on.
    const focusedRow = rows.contains(document.activeElement) ? document.activeElement.dataset.id : undefined;
    rows.replaceChildren(...inventory.tools.map(tool =>
      toolRow(tool, tool === selected, tool.id === "codex" && hookTrust?.status === "needs-review")));
    if (focusedRow) [...rows.children].find(item => item.dataset.id === focusedRow)?.focus({ preventScroll: true });
    if (selected) {
      const focused = details.contains(document.activeElement) ? document.activeElement.id : "";
      drawToolSheet(selected);
      if (focused) byId(focused)?.focus();
      if (sheetPane() !== "inventory-tools") openSheet("inventory-tools", () => go("?view=overview"));
    } else if (sheetPane() === "inventory-tools") closeSheet({ notify: false });
  }

  function go(href) {
    const next = new URL(href, location.href);
    const theme = new URL(location.href).searchParams.get("theme");
    if (theme && !next.searchParams.has("theme")) next.searchParams.set("theme", theme);
    next.hash = "";
    history.pushState(history.state, "", next);
    navigate(true);
  }

  function navigate(focus = false) {
    const params = new URL(location.href).searchParams;
    const wanted = params.get("view");
    const previousView = currentView;
    const previousTab = currentTab;
    const previousTool = currentTool;
    currentTool = params.get("tool");
    const showUpdates = wanted === "updates" || wanted === "settings" && params.get("section") === "updates";
    currentView = showUpdates ? "settings" : wanted === "tools" || wanted === "features" ? "overview" : screens.includes(wanted) ? wanted : defaultView;
    const section = currentView === "settings" ? showUpdates ? "updates" : "general" : currentView === "analytics"
      ? analyticsTabs.includes(params.get("tab")) ? params.get("tab") : "overview" : "";
    currentTab = section;
    const review = currentView === "analytics" && section === "review";
    const skillFilter = document.getElementById("skill-filter")?.closest("label");
    if (skillFilter) skillFilter.hidden = currentView === "analytics" && section === "delegation";
    for (const id of ["filters","refresh","notice"]) {
      const control = document.getElementById(id);
      if (control) control.hidden = review;
    }
    if (review) {
      const content = document.getElementById("overview");
      if (content) content.hidden = false;
    }
    document.dispatchEvent(new Event("agentkit:analytics-tab"));
    // A page change closes the panel; opening a tool on the same page does not.
    if (previousView && (previousView !== currentView || previousTab !== currentTab) && sheetPane()) closeSheet({ notify: false, restoreFocus: false });
    for (const page of document.querySelectorAll("[data-control-page]")) page.hidden = page.dataset.controlPage !== currentView;
    for (const part of document.querySelectorAll("[data-settings-section]")) part.hidden = part.dataset.settingsSection !== section;
    for (const part of document.querySelectorAll("[data-analytics-tab]")) part.hidden = part.dataset.analyticsTab !== section;
    const here = currentView === "setup" ? "overview" : currentView;
    for (const link of document.querySelectorAll("[data-nav]")) {
      const [view, sub] = link.dataset.nav.split("/");
      const on = sub ? view === currentView && sub === section : view === here;
      if (on) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (currentView === "overview") drawInventory();
    if (focus && previousView === "overview" && currentView === "overview" && previousTool !== currentTool) {
      if (currentTool) details.querySelector("h2")?.focus();
    } else if (showUpdates && params.get("focus") === "tools") {
      byId("tool-updates-title").focus();
      byId("tool-updates-title").scrollIntoView({ block: "start" });
    } else if (focus) {
      document.getElementById("main").scrollTop = 0;
      window.scrollTo(0, 0);
      document.querySelector(`[data-control-page="${currentView}"] h1`)?.focus({ preventScroll: true });
    }
    if (currentView === "settings") void loadSettings();
    if (!previousView || currentView === "settings" || currentView === "overview" && previousView !== currentView) {
      void updates.refresh();
      void refreshTools();
    }
    if (currentView === "setup") {
      setupTarget = currentTool;
      drawSetup();
    }
  }

  document.addEventListener("click", event => {
    const row = event.target instanceof Element && event.target.closest(".tr[data-id]");
    if (row && !event.defaultPrevented) {
      const next = new URL(location.href);
      next.searchParams.set("view", "overview");
      next.searchParams.set("tool", row.dataset.id);
      next.searchParams.delete("tab");
      next.searchParams.delete("section");
      go(next.href);
      return;
    }
    const link = event.target instanceof Element && event.target.closest("a[data-control-nav]");
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    const next = new URL(location.href);
    const selection = new URL(link.href).searchParams;
    next.search = "";
    for (const key of ["view", "tool", "section", "tab", "focus"]) if (selection.has(key)) next.searchParams.set(key, selection.get(key));
    go(next.href);
  });
  window.addEventListener("popstate", () => navigate(true));
  const refreshVisibleReleases = () => {
    if (document.hidden) return;
    void updates.refresh();
    void refreshTools();
    void checkCodexHooks(true);
  };
  document.addEventListener("visibilitychange", refreshVisibleReleases);
  window.setInterval(refreshVisibleReleases, 60 * 60 * 1_000);
  navigate();
  if (currentView !== "settings") void loadSettings();
  return showInventory;
}
