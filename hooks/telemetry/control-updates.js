import { toolLabel } from "./inventory-view.js";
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
    show("control-update-versions", `${installed ? `Installed ${installed}` : "Set up Agentkit to check for releases."} · ${checkedLabel}`);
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
