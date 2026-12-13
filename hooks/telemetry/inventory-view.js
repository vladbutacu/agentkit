// @ts-check
import { icon } from "./control-icons.js";

const toolNames = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", kilo: "Kilo", kiro: "Kiro", "kiro-cli": "Kiro CLI", "kiro-ide": "Kiro IDE", opencode: "OpenCode", crew: "Kiro Crew", vibe: "Mistral Vibe", freehand: "Freehand", pi: "Pi" };
export const deliveryLabels = { links: "Linked skills", plugin: "Native plugin" };

/** @param {Document} document @param {string} id */
export function installationHelp(document, id) {
  return helpTooltip(document, id, "About installation methods", [
    [deliveryLabels.links, "Agentkit links its skills into the tool. They follow your local Agentkit updates and work without the tool’s plugin support."],
    [deliveryLabels.plugin, "Agentkit installs through the tool’s plugin system. Available in Codex, Claude Code, and Cursor."],
    ["Automatic", "Keeps a saved preference. For a new tool, Agentkit tries native plugin installation where supported and falls back to linked skills."],
  ]);
}

/** @param {Document} document @param {string} id */
export function vaultHelp(document, id) {
  return helpTooltip(document, id, "About Vault", [
    ["Vault", "Adds skills to save and recall shared notes from your Obsidian vault. When enabled, one nightly job maintains the vault through a single runner."],
  ]);
}

/** @param {Document} document @param {string} id @param {string} name @param {Array<[string, string]>} options */
function helpTooltip(document, id, name, options) {
  const control = document.createElement("span");
  control.className = "help";
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", name);
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-describedby", id);
  button.append(icon("help", "sm", document));
  const help = document.createElement("span");
  help.className = "tip";
  help.id = id;
  help.setAttribute("role", "tooltip");
  for (const [label, body] of options) {
    const option = document.createElement("span");
    const title = document.createElement("b");
    title.textContent = label;
    option.append(title, document.createTextNode(body));
    help.append(option);
  }
  control.append(button, help);
  return control;
}

/** Official mark per tool: one file, or a light and a dark file when the mark is a single colour. */
const toolLogos = { claude: ["claude-code"], codex: ["codex", "codex-dark"], cursor: ["cursor"], kiro: ["kiro"], "kiro-cli": ["kiro"], "kiro-ide": ["kiro"],
  opencode: ["opencode"], pi: ["pi", "pi-dark"], freehand: ["freehand"], vibe: ["mistral"], kilo: ["kilo-code"], crew: ["kiro-crew"] };

/** The tool tile for lists, panels and the setup steps.
 * @param {Document} document @param {string} id */
export function toolMark(document, id) {
  const tile = document.createElement("span");
  tile.setAttribute("aria-hidden", "true");
  const files = Object.hasOwn(toolLogos, id) ? toolLogos[/** @type {keyof typeof toolLogos} */ (id)] : undefined;
  if (!files) {
    tile.className = "mark";
    const label = toolLabel(id);
    const initials = label.split(/[\s-]/).map((word) => word.charAt(0));
    tile.textContent = initials.length > 1 ? initials.slice(0, 2).join("").toUpperCase() : label.slice(0, 2);
    return tile;
  }
  tile.className = "mark logo";
  files.forEach((file, index) => {
    const image = document.createElement("img");
    image.src = `/control-logos/${file}.svg`;
    image.alt = "";
    image.className = index ? "lg-d" : "lg-l";
    tile.append(image);
  });
  if (files.length === 1) tile.firstElementChild?.classList.remove("lg-l");
  return tile;
}

/** @param {string} id */
export function toolLabel(id) {
  return Object.hasOwn(toolNames, id) ? toolNames[/** @type {keyof typeof toolNames} */ (id)] : id;
}

/** @typedef {{id:"install"|"repair"|"remove"|"delivery",value?:"native"|"links"}} ToolAction */
/** @typedef {{tool:string,action:ToolAction["id"],value?:ToolAction["value"]}} ToolChoice */

const actionLabels = { install: "Install Agentkit", repair: "Repair Agentkit", remove: "Remove Agentkit", delivery: "Change delivery" };

/** @typedef {{id:string,detected:boolean,enrolled:boolean,delivery:string|null,status?:string,actions?:ToolAction[],hostActions?:string[],features:Array<{id:string,status:string,managed?:boolean,scope?:"per-tool"|"shared",configured?:boolean,description?:string,controlNotice?:string}>,version:{value:string,status:string}|null,runningVersion:{value:string,observedAt:number}|null}} InventoryTool */
/** @typedef {{agentkit:{version:string,source?:string},globalSelection:{features:string[],offered:string[]},cachedPlugins?:Array<{id:string,ref:string,revision:string}>,tools:InventoryTool[]}} Inventory */

/** @param {Document} document @param {HTMLElement} root @param {Inventory} inventory @param {(tool:string,enabled:boolean)=>void} onVaultChange @param {(choice:ToolChoice)=>void} [onToolAction] */
export function renderInventory(document, root, inventory, onVaultChange, onToolAction) {
  root.replaceChildren();
  const summary = document.createElement("p");
  summary.textContent = `Agentkit release ${inventory.agentkit.version}${inventory.agentkit.source ? ` · ${inventory.agentkit.source}` : ""}`;
  root.append(summary);
  const global = document.createElement("p");
  global.textContent = `Saved global feature selection · ${inventory.globalSelection.features.length ? inventory.globalSelection.features.join(", ") : "none"}`;
  root.append(global);
  for (const plugin of inventory.cachedPlugins ?? []) {
    const revision = document.createElement("p");
    revision.textContent = `Cached ${plugin.id} · ${plugin.ref} · ${plugin.revision.slice(0, 12)}`;
    root.append(revision);
  }
  for (const tool of inventory.tools) {
    const card = document.createElement("section");
    card.className = "inventory-tool panel";
    const heading = document.createElement("h3");
    heading.textContent = toolLabel(tool.id);
    card.append(heading);
    {
      const state = document.createElement("p");
      const method = tool.delivery === "links" || tool.delivery === "plugin" ? deliveryLabels[tool.delivery] : "Installation method unknown";
      state.textContent = `${tool.enrolled ? `Enrolled · ${method}` : tool.detected ? "Detected · not configured" : "Not detected"}${tool.status ? ` · ${tool.status}` : ""}`;
      const version = document.createElement("p");
      version.textContent = tool.version?.value ? `Installed version ${tool.version.value} · ${tool.version.status}` : "Installed version unknown";
      card.append(state, version);
    }
    const runtime = document.createElement("p");
    runtime.textContent = tool.runningVersion?.value
      ? `Last observed version ${tool.runningVersion.value} · ${new Date(tool.runningVersion.observedAt).toLocaleString()}`
      : "Running version unknown";
    card.append(runtime);
    for (const feature of tool.features ?? []) {
      const row = document.createElement("p");
      const name = feature.id === "obsidian" ? "Vault" : feature.id === "desloppify" ? "Desloppify" : feature.id;
      row.textContent = `${name} · ${feature.status}${feature.scope === "shared" ? " · Shared" : ""}`;
      const canToggle = feature.id === "obsidian" && tool.enrolled && (feature.managed ?? (tool.id === "codex" || tool.id === "claude"));
      card.append(row);
      if (feature.controlNotice) {
        const notice = document.createElement("p");
        notice.textContent = feature.controlNotice;
        card.append(notice);
      }
      if (canToggle) {
        const label = document.createElement("label");
        const toggle = document.createElement("input");
        toggle.type = "checkbox";
        toggle.checked = feature.configured ?? feature.status === "enabled";
        toggle.setAttribute("aria-label", `Enable Vault for ${heading.textContent}`);
        toggle.addEventListener("change", () => {
          const enabled = toggle.checked;
          toggle.checked = !enabled;
          onVaultChange(tool.id, enabled);
        });
        label.append(toggle, document.createTextNode(" Vault"));
        card.append(label);
      }
    }
    if (onToolAction && tool.actions?.length) {
      const actions = document.createElement("div");
      actions.className = "inventory-actions";
      for (const action of tool.actions) {
        if (!Object.hasOwn(actionLabels, action.id)) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = action.id !== "delivery" ? actionLabels[action.id]
          : action.value === "native" ? "Use native plugin" : "Link skills";
        button.setAttribute("aria-label", `${button.textContent} for ${heading.textContent}`);
        button.addEventListener("click", () => onToolAction({
          tool: tool.id, action: action.id, ...(action.value ? { value: action.value } : {}),
        }));
        actions.append(button);
      }
      card.append(actions);
    }
    for (const requirement of tool.hostActions ?? []) {
      const note = document.createElement("p");
      note.textContent = requirement;
      card.append(note);
    }
    root.append(card);
  }
}
