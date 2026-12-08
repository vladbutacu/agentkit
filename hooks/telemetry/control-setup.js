import { deliveryLabels, installationHelp, toolLabel, vaultHelp } from "./inventory-view.js";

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
    root.querySelector("h2")?.focus();
  }

  function button(label, action, primary = false) {
    const control = element("button", label, primary ? "primary" : "");
    control.type = "button";
    control.addEventListener("click", action);
    return control;
  }

  function assistedLink(label) {
    const link = element("a", label);
    link.href = "https://github.com/VladButacu/agentkit#assisted-setup";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  function summaryRow(left, right) {
    const row = element("div", "", "control-setting");
    row.append(element("span", left), element("span", right));
    return row;
  }

  function chooseTools() {
    const list = element("ul", "", "control-choices");
    for (const tool of tools.filter(available)) {
      const row = element("li", "", "control-setting");
      const label = element("label", "");
      const check = element("input");
      check.type = "checkbox";
      check.checked = draft.selected.includes(tool.id);
      check.addEventListener("change", () => {
        if (check.checked) draft.selected.push(tool.id);
        else draft.selected = draft.selected.filter(id => id !== tool.id);
        root.querySelector("[data-setup-next]").disabled = !draft.selected.some(eligible);
        save();
      });
      const status = tool.enrolled ? "Agentkit installed" : "Detected";
      label.append(check, element("span", toolLabel(tool.id)));
      row.append(label, element("span", status));
      list.append(row);
    }
    return list;
  }

  function configure(tool) {
    const choice = choiceFor(tool);
    const group = element("fieldset", "", "control-setup-group");
    group.append(element("legend", toolLabel(tool.id)));
    const row = element("div", "", "control-install-method");
    const delivery = element("select");
    delivery.id = `setup-method-${tool.id}`;
    const label = element("label", "Installation method");
    label.htmlFor = delivery.id;
    for (const [value, title] of [["", "Automatic"], ["links", deliveryLabels.links], ...(nativeTools.has(tool.id) ? [["native", deliveryLabels.plugin]] : [])]) {
      const option = element("option", title);
      option.value = value;
      delivery.append(option);
    }
    delivery.value = choice.delivery;
    delivery.addEventListener("change", () => { choice.delivery = delivery.value; save(); });
    row.append(label, installationHelp(document, `setup-method-help-${tool.id}`), delivery);
    group.append(row);
    if (choice.vault !== null) {
      const featureRow = element("div", "", "control-install-method");
      const featureLabel = element("label", "Vault");
      const toggle = element("input");
      toggle.type = "checkbox";
      toggle.id = `setup-vault-${tool.id}`;
      featureLabel.htmlFor = toggle.id;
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
      featureRow.append(featureLabel, vaultHelp(document, `setup-vault-help-${tool.id}`), toggle);
      group.append(featureRow);
    }
    const compatible = tools.filter(candidate => candidate.id !== tool.id && candidate.enrolled);
    if (compatible.length) {
      const label = element("label", "Copy compatible settings ");
      const picks = element("select");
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
      label.append(picks);
      group.append(label);
    }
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
    const title = element("h2", ["Choose tools", "Configure integrations", "Review changes", "Setup results"][draft.step]);
    title.tabIndex = -1;
    root.replaceChildren(title);
    const selected = draft.selected.map(eligible).filter(Boolean);
    const footer = element("div", "", "control-setting");
    if (draft.job && !running) {
      root.append(element("p", "A previously accepted operation may still be running.", "control-setting"));
      root.append(button("Resume verification", apply, true));
      return;
    }
    if (draft.step === 0) {
      const detected = tools.some(available);
      if (detected) root.append(chooseTools());
      const missing = tools.filter(tool => !available(tool));
      if (missing.length) {
        const section = element("section", "", "control-unavailable-tools");
        const line = element("div", "", "control-setting");
        const refresh = button("Check for tools", async () => {
          const restoreFocus = document.activeElement === refresh;
          refresh.disabled = true;
          try { await refreshInventory(); }
          finally {
            refresh.disabled = false;
            if (restoreFocus && document.activeElement === document.body) {
              (root.querySelector("[data-check-tools]") ?? root.querySelector("h2"))?.focus();
            }
          }
        });
        refresh.dataset.checkTools = "";
        line.append(element("h3", "Not detected"), refresh);
        const list = element("ul", "", "control-choices");
        for (const tool of missing) list.append(element("li", toolLabel(tool.id)));
        section.append(line, list);
        root.append(section);
      }
      const skip = element("a", "Skip for now");
      skip.href = "?view=overview";
      skip.dataset.controlNav = "";
      const next = button("Continue", () => move(1), true);
      next.dataset.setupNext = "";
      next.disabled = !selected.length;
      footer.append(skip, next);
    } else if (draft.step === 1) {
      root.append(...selected.map(configure));
      if (selected.some(tool => choiceFor(tool).vault !== null)) {
        const sharedVault = element("div", "", "control-setting");
        sharedVault.append(element("span", "Shared Vault and nightly dream"), assistedLink("Open assisted setup instructions"));
        root.append(sharedVault);
      }
      footer.append(button("Back", () => move(0)), button("Review changes", () => move(2), true));
    } else if (draft.step === 2) {
      for (const tool of selected) {
        const choice = choiceFor(tool);
        const description = [tool.enrolled ? "Configure integration" : "Install Agentkit core",
          choice.delivery === "native" ? deliveryLabels.plugin : choice.delivery === "links" ? deliveryLabels.links : "Automatic installation method",
          ...(choice.vault === null ? [] : [choice.vault ? "Vault on" : "Vault off"])];
        root.append(summaryRow(toolLabel(tool.id), description.join(" · ")));
      }
      root.append(element("p", "An integration may ask for trust in its coding tool. Links, configuration, and shared Vault preferences may change only for the selected tools after verification.", "control-setting"));
      const shared = sharedKiroScope(selected);
      const applyButton = button(running ? "Applying…" : "Apply changes", apply, true);
      applyButton.disabled = running || !selected.length || shared.requiresAssistedSetup ||
        (shared.affectsSharedRoot && !draft.kiroConsent);
      if (shared.requiresAssistedSetup) {
        const sharedKiro = element("div", "", "control-setting");
        sharedKiro.append(element("p", "Use assisted setup to change both Kiro integrations together."),
          assistedLink("Open assisted setup instructions"));
        root.append(sharedKiro);
      } else if (shared.affectsSharedRoot) {
        const label = element("label", "", "control-setting");
        const check = element("input");
        check.type = "checkbox";
        check.checked = Boolean(draft.kiroConsent);
        check.disabled = running;
        check.addEventListener("change", () => {
          draft.kiroConsent = check.checked;
          applyButton.disabled = !check.checked;
          save();
        });
        label.append(element("span", "Allow changes to the shared Kiro skill directory"), check);
        root.append(label);
      }
      const back = button("Back", () => move(1));
      back.disabled = running;
      footer.append(back, applyButton);
    } else {
      for (const tool of selected) root.append(summaryRow(toolLabel(tool.id), draft.results[tool.id]?.message ?? "No result"));
      footer.append(button("Choose tools", () => {
        draft = { ...defaults(), selected: eligible(nextTool) ? [nextTool] : [] };
        nextTool = undefined;
        move(0);
      }));
      if (selected.some(tool => draft.results[tool.id]?.ok === false)) {
        footer.append(button("Retry unresolved", () => {
          draft.selected = selected.filter(tool => draft.results[tool.id]?.ok === false).map(tool => tool.id);
          draft.results = {};
          move(2);
        }, true));
      }
    }
    root.append(footer);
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
