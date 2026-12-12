import { deliveryLabels, installationHelp, toolLabel, toolMark, vaultHelp } from "./inventory-view.js";
import { icon, status } from "./control-icons.js";

const draftKey = "agentkit-control-setup";
const kiroTools = new Set(["kiro-cli", "kiro-ide"]);
const nativeTools = new Set(["codex", "claude", "cursor"]);
const defaults = () => ({ step: 0, selected: [], choices: {}, results: {}, job: null, kiroConsent: false });
const element = (tag, text, className) => {
  const value = document.createElement(tag);
  if (text) value.textContent = text;
  if (className) value.className = className;
  return value;
};
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const available = tool => tool.detected || tool.enrolled;
const vaultFeature = tool => tool.features.find(item => item.id === "obsidian");

function loadDraft() {
  try {
    const value = JSON.parse(localStorage.getItem(draftKey) ?? "null");
    if (value && [0, 1, 2, 3].includes(value.step) && Array.isArray(value.selected) && value.choices && value.results) return value;
  } catch { /* The current session can still use the wizard. */ }
  return defaults();
}

export function startVisualSetup({ request, refreshInventory }) {
  const root = document.getElementById("control-setup");
  const notice = document.getElementById("control-setup-status");
  let draft = loadDraft();
  let tools = [];
  let running = false;
  let nextTool;

  function save() {
    try { localStorage.setItem(draftKey, JSON.stringify(draft)); } catch { /* The current session can still use the wizard. */ }
  }
  const eligible = id => tools.find(tool => tool.id === id && available(tool));
  const choiceFor = tool => {
    const vault = vaultFeature(tool);
    return draft.choices[tool.id] ??= { delivery: tool.delivery === "plugin" ? "native" : tool.delivery || "", vault: vault?.managed ? (vault.configured ?? vault.status === "enabled") : null };
  };

  function otherVaultOwner(id) {
    return tools.find(tool => {
      if (tool.id === id) return false;
      const vault = vaultFeature(tool);
      return (tool.enrolled && (vault?.configured === true || vault?.status === "enabled")) ||
        (draft.selected.includes(tool.id) && draft.choices[tool.id]?.vault === true);
    });
  }

  function move(step) {
    draft.step = step;
    if (step < 2) draft.kiroConsent = false;
    save();
    draw();
    root.querySelector("h1")?.focus();
  }

  function button(label, action, primary = false, quiet = false) {
    const control = element("button", label, `btn${primary ? " primary" : quiet ? " quiet" : ""}`);
    control.type = "button";
    control.addEventListener("click", action);
    return control;
  }

  function assistedLink(label) {
    const link = element("a", "", "btn quiet sm");
    link.append(icon("external", "sm"), label);
    link.href = "https://github.com/VladButacu/agentkit#assisted-setup";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  const stepNames = ["Choose tools", "Configure", "Review", "Results"];

  function head(actions) {
    const lead = element("div", "", "head");
    const text = element("div");
    const title = element("h1", "Set up tools", "t-page");
    title.tabIndex = -1;
    text.append(title, element("p", `Step ${draft.step + 1} of 4 · ${stepNames[draft.step]}`, "t-detail"));
    const acts = element("div", "", "acts");
    acts.append(...actions);
    lead.append(text, acts);
    const steps = element("ol", "", "steps");
    steps.setAttribute("aria-label", "Setup steps");
    stepNames.forEach((name, index) => {
      const item = element("li", "", index < draft.step ? "done" : "");
      if (index === draft.step) item.setAttribute("aria-current", "step");
      const number = element("span", "", "n");
      if (index < draft.step) number.append(icon("check", "sm")); else number.textContent = String(index + 1);
      item.append(number, element("span", name, "t"));
      steps.append(item);
    });
    return [lead, steps];
  }

  function block(title, ...children) {
    const root = element("section", "", "blk");
    root.append(element("h2", title, "t-sec"), ...children);
    return root;
  }

  function summaryRow(left, right) {
    const row = element("div", "", "row stackrow");
    const name = element("span", left, "t-item ell");
    name.title = left;
    row.append(name, element("span", right, "t-detail"));
    return row;
  }

  function chooseTools() {
    const list = element("div");
    for (const tool of tools.filter(available)) {
      const row = element("label", "", "pick");
      const check = element("input", "", "chk");
      check.type = "checkbox";
      check.checked = draft.selected.includes(tool.id);
      check.addEventListener("change", () => {
        if (check.checked) draft.selected.push(tool.id);
        else draft.selected = draft.selected.filter(id => id !== tool.id);
        for (const next of root.querySelectorAll("[data-setup-next]")) next.disabled = !draft.selected.some(eligible);
        save();
      });
      const name = element("span", "", "lab");
      const label = element("span", toolLabel(tool.id), "t-item ell");
      label.title = toolLabel(tool.id);
      name.append(label);
      row.append(check, toolMark(document, tool.id), name, element("span", tool.enrolled ? "Agentkit installed" : "Detected", "t-detail nw"));
      list.append(row);
    }
    return list;
  }

  function labelWithHelp(text, help, htmlFor) {
    const label = element("label", "", "lab");
    label.htmlFor = htmlFor;
    const name = element("span", text, "t-item");
    const wrap = element("span", "", "t-item");
    wrap.style.setProperty("display", "flex");
    wrap.style.setProperty("align-items", "center");
    wrap.style.setProperty("gap", "8px");
    wrap.append(text);
    if (help) wrap.append(help);
    label.append(wrap);
    return label;
  }

  function configure(tool) {
    const choice = choiceFor(tool);
    const group = element("fieldset", "", "grp-set");
    const legend = element("legend");
    const name = element("span", toolLabel(tool.id), "ell");
    name.title = toolLabel(tool.id);
    legend.append(toolMark(document, tool.id), name);
    group.append(legend);
    const rows = element("div", "", "rows");
    const delivery = element("select", "", "sel");
    delivery.id = `setup-method-${tool.id}`;
    for (const [value, title] of [["", "Automatic"], ["links", deliveryLabels.links], ...(nativeTools.has(tool.id) ? [["native", deliveryLabels.plugin]] : [])]) {
      const option = element("option", title);
      option.value = value;
      delivery.append(option);
    }
    delivery.value = choice.delivery;
    delivery.addEventListener("change", () => { choice.delivery = delivery.value; save(); });
    const method = element("div", "", "row inline");
    const control = element("div", "", "ctl");
    control.append(delivery);
    method.append(labelWithHelp("Installation method", installationHelp(document, `setup-method-help-${tool.id}`), delivery.id), control);
    rows.append(method);
    if (choice.vault !== null) {
      const toggle = element("input", "", "switch");
      toggle.type = "checkbox";
      toggle.setAttribute("role", "switch");
      toggle.id = `setup-vault-${tool.id}`;
      toggle.checked = choice.vault;
      toggle.addEventListener("change", () => {
        const owner = toggle.checked ? otherVaultOwner(tool.id) : undefined;
        if (owner) {
          toggle.checked = false;
          notice.textContent = `Turn off Vault in ${toolLabel(owner.id)} before enabling it in ${toolLabel(tool.id)}.`;
          return;
        }
        choice.vault = toggle.checked;
        notice.textContent = "";
        save();
      });
      const featureRow = element("div", "", "row inline keep");
      const toggleBox = element("div", "", "ctl");
      toggleBox.append(toggle);
      featureRow.append(labelWithHelp("Vault", vaultHelp(document, `setup-vault-help-${tool.id}`), toggle.id), toggleBox);
      rows.append(featureRow);
    }
    const compatible = tools.filter(candidate => candidate.id !== tool.id && candidate.enrolled);
    if (compatible.length) {
      const picks = element("select", "", "sel");
      picks.id = `setup-copy-${tool.id}`;
      picks.append(element("option", "Choose a tool"));
      for (const candidate of compatible) {
        const option = element("option", toolLabel(candidate.id));
        option.value = candidate.id;
        picks.append(option);
      }
      picks.addEventListener("change", () => {
        const source = compatible.find(candidate => candidate.id === picks.value);
        if (!source) return;
        const settings = choiceFor(source);
        choice.delivery = settings.delivery === "native" && !nativeTools.has(tool.id) ? "links" : settings.delivery;
        save();
        draw();
        notice.textContent = `Copied compatible settings from ${toolLabel(source.id)}. Review them before continuing.`;
      });
      const copyRow = element("div", "", "row inline");
      const copyBox = element("div", "", "ctl");
      copyBox.append(picks);
      copyRow.append(labelWithHelp("Copy compatible settings", null, picks.id), copyBox);
      rows.append(copyRow);
    }
    group.append(rows);
    return group;
  }

  function sharedKiroScope(selected) {
    const changed = selected.filter(tool => kiroTools.has(tool.id) &&
      (!tool.enrolled || choiceFor(tool).delivery && choiceFor(tool).delivery !== tool.delivery));
    return {
      affectsSharedRoot: changed.length > 0,
      requiresAssistedSetup: changed.some(tool => tools.some(other => other.id !== tool.id && kiroTools.has(other.id) &&
        (other.enrolled || selected.includes(other)))),
    };
  }

  function draw() {
    const selected = draft.selected.map(eligible).filter(Boolean);
    if (draft.job && !running) {
      const lead = head([]);
      const wrap = element("div", "", "wz one");
      const card = element("div", "", "notice info");
      card.append(status("info", "A previously accepted operation may still be running", true),
        element("span", "Check it before you change anything else.", "t-detail"));
      const resume = element("div");
      resume.append(button("Resume verification", apply, true));
      card.append(resume);
      wrap.append(block("Verification", card));
      root.replaceChildren(...lead, wrap);
      return;
    }
    if (draft.step === 0) {
      const skip = element("a", "Skip for now", "btn quiet");
      skip.href = "?view=overview";
      skip.dataset.controlNav = "";
      const next = button("Continue", () => move(1), true);
      next.dataset.setupNext = "";
      next.disabled = !selected.length;
      const blocks = [];
      if (tools.some(available)) blocks.push(block("Detected on this computer", chooseTools()));
      const missing = tools.filter(tool => !available(tool));
      if (missing.length) {
        const refresh = button("Check for tools", async () => {
          const restoreFocus = document.activeElement === refresh;
          refresh.disabled = true;
          try { await refreshInventory(); }
          finally {
            refresh.disabled = false;
            if (restoreFocus && document.activeElement === document.body) {
              (root.querySelector("[data-check-tools]") ?? root.querySelector("h1"))?.focus();
            }
          }
        });
        refresh.className = "btn sm";
        refresh.prepend(icon("refresh", "sm"));
        refresh.dataset.checkTools = "";
        const list = element("div");
        for (const tool of missing) {
          const line = element("div", "", "pick");
          line.style.setProperty("cursor", "default");
          line.append(toolMark(document, tool.id), element("span", toolLabel(tool.id), "t-item ell lab"));
          list.append(line);
        }
        const section = block("Not detected", list);
        const title = section.firstElementChild;
        const bar = element("div", "", "bar-head");
        bar.append(title, refresh);
        section.prepend(bar);
        blocks.push(section);
      }
      const grid = element("div", "", "wz");
      grid.append(...blocks);
      root.replaceChildren(...head([skip, next]), grid);
    } else if (draft.step === 1) {
      const grid = element("div", "", "wzgrid");
      grid.append(...selected.map(configure));
      if (selected.some(tool => choiceFor(tool).vault !== null)) {
        const shared = element("div", "", "row stackrow");
        shared.append(element("span", "Shared Vault and nightly dream", "t-item"), assistedLink("Open assisted setup instructions"));
        grid.append(shared);
      }
      root.replaceChildren(...head([button("Back", () => move(0), false, true), button("Review changes", () => move(2), true)]), grid);
    } else if (draft.step === 2) {
      const changes = element("div", "", "rows");
      for (const tool of selected) {
        const choice = choiceFor(tool);
        const description = [tool.enrolled ? "Configure integration" : "Install Agentkit core",
          choice.delivery === "native" ? deliveryLabels.plugin : choice.delivery === "links" ? deliveryLabels.links : "Automatic installation method",
          ...(choice.vault === null ? [] : [choice.vault ? "Vault on" : "Vault off"])];
        changes.append(summaryRow(toolLabel(tool.id), description.join(" · ")));
      }
      const before = [];
      const trust = element("div", "", "notice info");
      trust.append(status("info", "Trust may be needed", true),
        element("span", "A tool may ask you to trust Agentkit. Links, configuration and shared Vault preferences change only for the tools above, after verification.", "t-detail"));
      before.push(trust);
      const shared = sharedKiroScope(selected);
      const applyButton = button(running ? "Applying…" : "Apply changes", apply, true);
      applyButton.disabled = running || !selected.length || shared.requiresAssistedSetup ||
        (shared.affectsSharedRoot && !draft.kiroConsent);
      if (shared.requiresAssistedSetup) {
        const sharedKiro = element("div", "", "notice");
        const wrap = element("div");
        wrap.append(assistedLink("Open assisted setup instructions"));
        sharedKiro.append(status("warn", "Change both Kiro integrations with assisted setup", true),
          element("span", "Kiro CLI and Kiro IDE share one skill directory. Use assisted setup to change both together.", "t-detail"), wrap);
        before.push(sharedKiro);
      } else if (shared.affectsSharedRoot) {
        const label = element("label", "", "pick");
        const check = element("input", "", "chk");
        check.type = "checkbox";
        check.checked = Boolean(draft.kiroConsent);
        check.disabled = running;
        check.addEventListener("change", () => {
          draft.kiroConsent = check.checked;
          applyButton.disabled = !check.checked;
          save();
        });
        label.append(check, element("span", "Allow changes to the shared Kiro skill directory", "t-item lab"));
        before.push(label);
      }
      const back = button("Back", () => move(1), false, true);
      back.disabled = running;
      const grid = element("div", "", "wz");
      grid.append(block("Changes", changes), block("Before you apply", ...before));
      root.replaceChildren(...head([back, applyButton]), grid);
    } else {
      const failed = selected.filter(tool => draft.results[tool.id]?.ok === false);
      const list = element("div");
      for (const tool of selected) {
        const result = draft.results[tool.id];
        const line = element("div", "", "res");
        const name = element("span", toolLabel(tool.id), "t-item ell");
        name.title = toolLabel(tool.id);
        const outcome = element("span");
        outcome.append(status(result?.ok ? "ok" : result ? "bad" : "none", result?.message ?? "No result", true));
        line.append(name, outcome);
        list.append(line);
      }
      const choose = button("Choose tools", () => {
        draft = { ...defaults(), selected: eligible(nextTool) ? [nextTool] : [] };
        nextTool = undefined;
        move(0);
      }, false, true);
      const acts = [choose];
      if (failed.length) {
        acts.push(button("Retry unresolved", () => {
          draft.selected = failed.map(tool => tool.id);
          draft.results = {};
          move(2);
        }, true));
      } else {
        const done = element("a", "Back to Integrations", "btn primary");
        done.href = "?view=overview";
        done.dataset.controlNav = "";
        acts.push(done);
      }
      const wrap = element("div", "", "wz one");
      wrap.append(block(failed.length ? `${selected.length - failed.length} of ${selected.length} tools verified` : "All tools verified", list));
      root.replaceChildren(...head(acts), wrap);
    }
  }

  async function waitForJob() {
    const current = draft.job;
    for (let attempt = 0; attempt < 120; attempt++) {
      const status = await request(`/api/jobs/${encodeURIComponent(current.id)}`);
      if (status.status === "succeeded" || status.status === "failed") {
        draft.job = null;
        save();
        if (status.status === "succeeded") return;
        const message = typeof status.message === "string" ? status.message.trim() : "";
        throw new Error(message || `The integration could not be verified${status.outcome ? ` (${status.outcome})` : ""}.`);
      }
      await delay(500);
    }
    throw new Error("The operation is still running. Resume verification to check it again.");
  }

  async function change(choice) {
    const plan = await request("/api/plan", choice);
    const acceptedSharedScope = plan.sharedScope === "kiro" && draft.kiroConsent && kiroTools.has(choice.tool);
    if (plan.warnings?.length && !acceptedSharedScope) {
      throw new Error(`Review this tool on Integrations first. ${plan.warnings.join(" ")}`);
    }
    const job = await request("/api/apply", { id: plan.id, revision: plan.revision });
    draft.job = { id: job.id, tool: choice.tool };
    save();
    await waitForJob();
  }

  async function apply() {
    if (running) return;
    const shared = sharedKiroScope(draft.selected.map(eligible).filter(Boolean));
    if (shared.requiresAssistedSetup || shared.affectsSharedRoot && !draft.kiroConsent) return;
    running = true;
    const selected = [...draft.selected];
    notice.textContent = "Applying and verifying selected integrations…";
    draw();
    try {
      if (draft.job) await waitForJob();
      for (const id of selected) {
        if (draft.results[id]?.ok) continue;
        const choice = draft.choices[id];
        if (!choice) continue;
        try {
          let current = (await request("/api/inventory")).tools.find(tool => tool.id === id);
          if (!current || !available(current)) throw new Error("The tool is no longer detected.");
          if (!current.enrolled) {
            await change({ tool: id, action: "install" });
            current = (await request("/api/inventory")).tools.find(tool => tool.id === id);
          }
          if (!current?.enrolled) throw new Error("Agentkit integration was not verified.");
          const expected = choice.delivery === "native" ? "plugin" : choice.delivery;
          if (expected && expected !== current.delivery) await change({ tool: id, action: "delivery", value: choice.delivery });
          const vault = vaultFeature(current);
          if (choice.vault !== null && vault?.managed && (vault.configured ?? vault.status === "enabled") !== choice.vault) {
            await change({ tool: id, enabled: choice.vault });
          }
          draft.results[id] = { ok: true, message: "Verified" };
        } catch (error) {
          if (draft.job) throw error;
          draft.results[id] = { ok: false, message: error.message };
        }
        save();
      }
      notice.textContent = "";
      move(3);
      await refreshInventory();
    } catch (error) {
      notice.textContent = error.message;
    } finally { running = false; draw(); }
  }

  return {
    render(inventory, selected) {
      if (!inventory) { notice.textContent = "Loading detected tools…"; return; }
      tools = inventory.tools;
      if (!running && !draft.job && selected) {
        const target = eligible(selected);
        if (draft.step === 3) nextTool = target?.id;
        else {
          draft = { ...defaults(), selected: target ? [selected] : [] };
          save();
        }
      }
      if (!running) { notice.textContent = ""; draw(); }
    },
  };
}
