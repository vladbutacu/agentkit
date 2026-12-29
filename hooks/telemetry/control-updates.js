import { toolLabel, toolMark } from "./inventory-view.js";
import { renderReleaseMarkdown } from "./release-markdown.js";

const byId = id => document.getElementById(id);
const show = (id, value = "") => { byId(id).textContent = value; };
const text = (tag, value) => {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
};
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

export function startReleaseControls({ request, showReview }) {
  let release;
  let notesKey = "";
  let inventory;
  let requestVersion = 0;
  let checking = false;
  let savingPolicy = false;
  let applying = false;
  const policy = byId("control-policy");
  const check = byId("control-check-releases");
  const review = byId("control-review-update");
  const retryVersion = () => release?.job?.status === "failed" && release.job.version === release.installed
    ? release.job.version : undefined;

  function drawButtons() {
    const retry = retryVersion();
    const available = Boolean(retry || release?.latest && release.latest !== release.installed);
    check.disabled = !release?.installed || checking || applying || savingPolicy;
    review.textContent = retry ? "Retry update" : available ? `Review update` : "Review installation";
    review.hidden = !available;
    review.disabled = !available || applying || ["queued", "running"].includes(release?.job?.status);
    policy.disabled = !release?.installed || checking || savingPolicy;
  }

  function setState(kind, text) {
    const root = byId("control-update-state");
    root.className = `st ${kind}`;
    root.lastElementChild.textContent = text;
    root.firstElementChild.firstElementChild.setAttribute("href", `#i-${{ ok: "check-circle", warn: "alert", info: "sync", none: "dash" }[kind]}`);
  }

  function draw() {
    const { installed, latest, checkedAt, error, releases, job } = release;
    const available = Boolean(latest && latest !== installed);
    const busy = ["queued", "running"].includes(job?.status);
    const checkedLabel = checkedAt ? `Last checked ${new Date(checkedAt).toLocaleString()}` : "No release check recorded";
    show("control-update-title", `Agentkit ${available ? latest : installed ?? ""}`.trim());
    show("control-update-versions", installed && checkedAt && !available ? checkedLabel : `${installed ? `Installed ${installed}` : "Set up Agentkit to check for releases."} · ${checkedLabel}`);
    if (retryVersion()) setState("warn", "Update incomplete");
    else if (available) setState("info", "Update available");
    else if (installed && checkedAt && !error && !busy) setState("ok", "Up to date");
    else setState("none", installed ? "Not checked" : "Not set up");
    const alert = job?.status === "failed" ? "Agentkit update needs attention" : available ? `Agentkit ${latest} is available` : "";
    byId("control-release-notice").hidden = !alert;
    show("control-release-title", alert);
    show("release-changes-title", latest ? `Changes in ${latest}` : "Changes");
    const messages = [];
    if (job?.status === "done" && !available) messages.push(job.message || `Agentkit ${job.version} was verified.`);
    if (job?.status === "failed") messages.push(job.message || "The update failed. Review the current installation before retrying.");
    if (busy) messages.push(`Installing Agentkit ${job.version}…`);
    if (error) messages.push(`Could not check for updates. ${error}`);
    if (messages.length || !applying && !checking) show("control-update-status", messages.join(" "));
    drawButtons();
    policy.value = release.policy;
    byId("release-changes").hidden = !available;
    // Tools included describes an update in progress or one that failed; current versions live on Integrations.
    const results = (busy || job?.status === "failed") && (!available || job?.version === latest) ? job?.results ?? [] : [];
    byId("control-update-scope").hidden = !available && !results.length;
    const nextNotes = JSON.stringify(releases ?? []);
    if (notesKey !== nextNotes) {
      notesKey = nextNotes;
      const body = byId("release-notes");
      body.replaceChildren();
      for (const entry of releases ?? []) {
        const container = document.createElement("section");
        renderReleaseMarkdown(document, container, entry.markdown);
        if (releases.length > 1) body.append(text("h4", `Agentkit ${entry.version}`));
        body.append(...container.childNodes);
      }
      if (!body.hasChildNodes()) body.append(text("p", "No release notes are available."));
    }
    const affected = results.length ? [] : inventory?.tools.filter(tool => tool.enrolled) ?? [];
    const scope = byId("control-update-tools");
    const line = (name, detail) => {
      const item = document.createElement("li");
      const label = text("span", name);
      label.className = "ell";
      label.title = name;
      const note = text("span", detail);
      note.className = "t-detail nw";
      item.append(label, note);
      return item;
    };
    scope.replaceChildren(...affected.map(tool => line(toolLabel(tool.id), `${tool.version?.value ?? "—"}${latest ? ` → ${latest}` : ""}`)));
    if (!affected.length && !results.length) scope.append(text("li", "No managed integrations detected."));
    for (const result of results) {
      const details = [result.version ? `Installed ${result.version}` : "Installed version unknown",
        result.observed ? `Last observed ${result.observed}` : "Running version unknown"];
      if (result.state !== "current") details.push(result.state);
      else if (result.observed && result.version !== result.observed) details.push("Reload needed");
      scope.append(line(result.name ?? toolLabel(result.id), details.join(" · ")));
    }
  }

  async function refresh() {
    if (checking || savingPolicy) return;
    const version = ++requestVersion;
    try {
      const result = await request("/api/releases");
      if (requestVersion !== version) return;
      release = result;
      draw();
    } catch (error) {
      if (requestVersion === version) {
        show("control-update-status", error.message);
      }
    }
  }

  check.addEventListener("click", async () => {
    if (checking) return;
    checking = true;
    const version = ++requestVersion;
    drawButtons();
    show("control-update-status", "Checking for updates…");
    try {
      const result = await request("/api/check", {});
      if (requestVersion === version) release = result;
    } catch (error) {
      if (requestVersion === version) {
        if (release) release = { ...release, error: error.message };
        else show("control-update-status", error.message);
      }
    } finally { checking = false; drawButtons(); }
    if (release) draw();
  });

  async function writePolicy(value) {
    const version = ++requestVersion;
    savingPolicy = true;
    drawButtons();
    try {
      const result = await request("/api/releases", { policy: value }, "PUT");
      if (requestVersion === version) {
        release = result;
        draw();
        show("control-settings-status", "Update policy saved.");
      }
    } catch (error) {
      if (requestVersion === version) {
        if (release) policy.value = release.policy;
        show("control-settings-status", error.message);
      }
    } finally { savingPolicy = false; drawButtons(); }
  }

  policy.addEventListener("change", () => {
    const value = policy.value;
    if (value === "automatic") {
      policy.value = release?.policy ?? "check";
      showReview("Enable automatic updates",
        text("p", "Agentkit can update its shared release and restart Control without asking each time. The update preserves per-tool settings."),
        () => writePolicy(value));
    } else void writePolicy(value);
  });

  function reviewContent(plan) {
    const content = document.createElement("div");
    content.append(text("p", "The shared release preserves tool settings. Control may disconnect while the service restarts."));
    if (plan.tools?.length) {
      const list = document.createElement("ul");
      for (const tool of plan.tools) list.append(text("li", `${tool.name ?? toolLabel(tool.id)}${tool.version ? ` · ${tool.version}` : ""}`));
      content.append(list);
    }
    for (const warning of plan.warnings ?? []) content.append(text("p", warning));
    return content;
  }

  review.addEventListener("click", async () => {
    const retry = retryVersion();
    const target = retry ?? release?.latest;
    if (!target || applying) return;
    review.disabled = true;
    try {
      const plan = await request("/api/update/plan", { version: target });
      draw();
      showReview(`${retry ? "Finish updating" : "Install"} Agentkit ${plan.version}`, reviewContent(plan), async () => {
        if (applying) return;
        applying = true;
        draw();
        try {
          const job = await request("/api/update/apply", { id: plan.id });
          release.job = job;
          show("control-update-status", `Agentkit ${job.version} update queued.`);
          void follow(job);
        } catch (error) {
          applying = false;
          draw();
          throw error;
        }
      });
    } catch (error) {
      review.disabled = false;
      show("control-update-status", error.message);
    }
  });

  async function follow(initial) {
    try {
      let job = initial;
      for (let attempt = 0; attempt <= 120; attempt++) {
        if (job.status === "done" || job.status === "failed") {
          applying = false;
          await refresh();
          return;
        }
        if (attempt === 120) break;
        await delay(800);
        job = await request(`/api/update/jobs/${encodeURIComponent(job.id)}`);
        release.job = job;
        show("control-update-status", job.message || `Installing Agentkit ${job.version}…`);
      }
      show("control-update-status", "Update still running. Reopen Control from the shortcut to verify the result.");
    } catch {
      show("control-update-status", "Control disconnected during the update. Reopen it from the operating system shortcut to verify the result.");
    } finally {
      applying = false;
      drawButtons();
    }
  }

  return { refresh, setInventory(value) { inventory = value; if (release) draw(); } };
}

export function startToolUpdates(request) {
  const endpoint = "/api/tool-updates";
  const list = byId("tool-update-rows");
  const check = byId("tool-update-check");
  const cue = byId("tool-update-notice");
  const status = byId("tool-update-status");
  let busy = false;
  const expanded = new Set();

  function draw({ rows, attemptedAt, manualOnly, checking }, failure) {
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.action : undefined;
    byId("tool-update-platform").hidden = !manualOnly;
    if (!checking) {
      const count = rows.filter(row => row.id || row.manualUpdate).length;
      cue.hidden = !count;
      cue.textContent = count === 1 ? "1 tool update available" : `${count} tool updates available`;
      status.textContent = attemptedAt ? `Last attempt ${new Date(attemptedAt).toLocaleString()}` : "Not checked";
      if (!rows.length && attemptedAt) status.textContent = "No tools set up.";
    }
    const fragment = document.createDocumentFragment();
    for (const [index, item] of rows.entries()) {
      const row = text("div", "");
      row.className = "update-entry";
      const cells = text("div", "");
      cells.className = "update-cells";
      const name = toolLabel(item.tool);
      const identity = text("div", "");
      identity.className = "nm";
      identity.append(toolMark(document, item.tool), text("span", name));
      cells.append(identity);
      for (const [label, value] of [["Installer", item.manager], ["Installed", item.installed], ["Latest", item.latest]]) {
        const cell = text("div", "");
        cell.className = "update-value";
        cell.append(text("span", label), text("span", value || "Unknown"));
        cells.append(cell);
      }
      const needsReview = !item.checking && !item.id && !item.manualUpdate && item.latest && item.installed !== item.latest && item.message;
      const state = item.checking ? "Checking…" : item.failed ? "Check failed" : item.id ? "Update available"
        : item.manualUpdate ? "Manual update" : item.manager === "Not found" ? "Not found"
          : needsReview ? "Review needed" : item.latest && item.installed === item.latest ? "Up to date" : "Check installer";
      const kind = item.failed ? "bad" : item.id || item.manualUpdate || needsReview ? "warn" : state === "Up to date" ? "ok" : "none";
      const stateCell = text("div", "");
      stateCell.className = "update-state";
      const badge = text("span", state);
      badge.className = `st ${kind}`;
      stateCell.append(badge);
      cells.append(stateCell);
      const key = `${item.tool}:${item.path ?? ""}`;
      const action = `update:${key}`;
      // Keep focus on the tool while a partial check temporarily removes its update action.
      if (checking && !item.id && focused === action) {
        identity.tabIndex = -1;
        identity.dataset.action = action;
      }
      const disclosure = text("button", "");
      disclosure.type = "button";
      disclosure.className = "btn quiet sm update-disclosure";
      disclosure.dataset.action = `details:${key}`;
      disclosure.setAttribute("aria-label", `Details for ${name} via ${item.manager}`);
      disclosure.setAttribute("aria-controls", `tool-update-detail-${index}`);
      const detail = text("div", "");
      detail.className = "update-detail";
      detail.id = `tool-update-detail-${index}`;
      const setExpanded = () => {
        const open = expanded.has(key);
        disclosure.setAttribute("aria-expanded", String(open));
        detail.hidden = !open;
      };
      disclosure.addEventListener("click", () => {
        if (expanded.has(key)) expanded.delete(key);
        else expanded.add(key);
        setExpanded();
      });
      setExpanded();
      cells.append(disclosure);
      for (const value of [item.path, item.checking ? "Checking…" : item.message]) {
        if (value) detail.append(text("p", value));
      }
      if (item.checkedAt) {
        const date = new Date(item.checkedAt);
        const stamp = text("time", `${item.failed ? "Last successful check" : "Checked"} ${date.toLocaleString()}`);
        stamp.dateTime = date.toISOString();
        detail.append(stamp);
      }
      if (item.npx) {
        detail.append(text("code", item.npx));
        const copy = text("button", "Copy command");
        copy.className = "btn sm";
        copy.type = "button";
        copy.dataset.action = "copy:" + key;
        copy.setAttribute("aria-label", `Copy command for ${name}`);
        copy.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(item.npx);
            status.textContent = `${name} command copied.`;
          } catch { status.textContent = "Could not copy. Select the command and copy it manually."; }
        });
        detail.append(copy);
      }
      if (item.id) {
        const button = text("button", item.followsChannel ? "Update to latest" : "Update");
        button.className = "btn sm";
        button.type = "button";
        button.dataset.action = action;
        button.setAttribute("aria-label", `${button.textContent} ${name} via ${item.manager} at ${item.path}`);
        button.addEventListener("click", () => {
          if (busy) return;
          button.textContent = "Updating…";
          void run({ id: item.id }, name, key);
        });
        stateCell.append(button);
      }
      const issue = failure?.key === key ? failure.message : item.failed || needsReview ? item.message : undefined;
      if (issue) {
        const error = text("p", issue);
        error.className = item.failed || failure?.key === key ? "update-error" : "t-detail";
        error.setAttribute("role", "status");
        stateCell.append(error);
      }
      row.append(cells, detail);
      fragment.append(row);
    }
    list.replaceChildren(fragment);
    if (focused) {
      const next = [...list.querySelectorAll("[data-action]")].find(button => button.dataset.action === focused);
      (next ?? byId("tool-updates-title")).focus({ preventScroll: true });
    }
  }

  async function run(body, name = "", key = "") {
    if (busy) return;
    busy = true;
    check.setAttribute("aria-disabled", "true");
    let timer;
    function poll() {
      timer = window.setTimeout(async () => {
        try {
          const partial = await request(endpoint);
          if (timer && partial.checking) draw(partial);
        } catch { /* The original request reports the outcome. */ }
        if (timer) poll();
      }, 600);
    }
    try {
      if (body === undefined) {
        const cached = await request(endpoint);
        if (!cached.due && !cached.checking) {
          draw(cached);
          return;
        }
        body = { refresh: true };
      }
      for (const button of list.querySelectorAll('button[data-action^="update:"]')) button.setAttribute("aria-disabled", "true");
      status.textContent = name ? `Updating ${name}…` : "Checking tools…";
      if (!name) poll();
      const result = await request(endpoint, body);
      draw(result);
      if (name) status.textContent = `${name} updated.`;
    } catch (error) {
      try { draw(await request(endpoint), { key, message: error.message }); } catch { cue.hidden = true; }
      status.textContent = error.message;
    } finally {
      clearTimeout(timer);
      timer = undefined;
      busy = false;
      check.disabled = false;
      check.removeAttribute("aria-disabled");
    }
  }

  check.addEventListener("click", () => void run({}));
  return () => run(undefined);
}
