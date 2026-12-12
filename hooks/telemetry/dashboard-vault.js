// @ts-check
import { toolLabel } from "./inventory-view.js";

/** @typedef {{tool:string,enabled:boolean,dream?:"none"|"codex"|"claude"}} VaultChoice */
/** @typedef {import("./inventory-view.js").ToolChoice} ToolChoice */

/** @typedef {{id:string,revision:string,choice:unknown,expiresAt:number,warnings?:string[]}} VaultPlan */

/** @param {{api:Function,byId:(id:string)=>HTMLElement,write:(id:string,value:string)=>void,button:(id:string)=>HTMLButtonElement,select:(id:string)=>HTMLSelectElement,dialog:(id:string)=>HTMLDialogElement,document:Document,listen:(target:EventTarget,event:string,handler:EventListener)=>void,refreshInventory:()=>Promise<void>}} context */
export function startVaultControls({ api, byId, write, button, select, dialog, document, listen, refreshInventory }) {
  const vaultReview = dialog("vault-review");
  /** @type {VaultPlan|undefined} */ let plan;
  /** @type {VaultChoice|ToolChoice|undefined} */ let pending;
  let planRequest = 0;
  let reviewGeneration = 0;

  /** @param {VaultChoice|ToolChoice} choice */
  async function requestPlan(choice) {
    const request = ++planRequest;
    plan = undefined;
    button("vault-review-apply").disabled = true;
    const notice = byId("inventory-notice");
    notice.classList.toggle("error", false);
    notice.textContent = "Preparing change…";
    try {
      const currentPlan = await api("/api/plan", isVaultPlan, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(choice),
      });
      if (request !== planRequest || pending !== choice) return;
      plan = currentPlan;
      write("vault-review-summary", actionTitle(choice));
      const warnings = Array.isArray(currentPlan.warnings) ? currentPlan.warnings.filter((/** @type {unknown} */ warning) => typeof warning === "string") : [];
      write("vault-review-choice", [describeChoice(currentPlan.choice), ...warnings].filter(Boolean).join(" "));
      byId("vault-dream-field").hidden = true;
      write("vault-job-status", "");
      button("vault-review-apply").disabled = false;
      vaultReview.showModal();
      if (document.activeElement !== button("vault-review-apply")) button("vault-review-apply").focus();
      notice.textContent = "";
    } catch (error) {
      if (request !== planRequest) return;
      if (error instanceof Error && "dreamRequired" in error) {
        byId("vault-dream-field").hidden = false;
        notice.textContent = "Choose what happens to the nightly dream, then update the preview.";
        notice.classList.toggle("error", false);
        write("vault-review-summary", actionTitle(choice));
        write("vault-review-choice", "The current nightly dream uses this Vault integration.");
        write("vault-job-status", "Choose a dream action to prepare the plan.");
        vaultReview.showModal();
        select("vault-dream-choice").focus();
        return;
      }
      const message = error instanceof Error ? error.message : "Could not prepare this change.";
      // The refresh clears the notice, so the reason is shown after it.
      await refreshInventory();
      if (request !== planRequest) return;
      notice.textContent = message;
      notice.classList.toggle("error", true);
    }
  }

  async function apply() {
    if (!plan || plan.expiresAt <= Date.now()) {
      plan = undefined;
      button("vault-review-apply").disabled = true;
      write("vault-job-status", "This plan expired. Close this review and prepare a new plan.");
      return;
    }
    const currentPlan = plan;
    const generation = reviewGeneration;
    const label = pending && "enabled" in pending ? "Vault change" : "Change";
    const applyButton = button("vault-review-apply");
    applyButton.disabled = true;
    write("vault-job-status", "Applying change…");
    try {
      const job = await api("/api/apply", isVaultJob, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: currentPlan.id, revision: currentPlan.revision }),
      });
      if (plan === currentPlan) plan = undefined;
      await pollJob(job.id, generation, label);
    } catch (error) {
      if (generation === reviewGeneration && vaultReview.open) write("vault-job-status", error instanceof Error ? error.message : "Could not apply this change.");
    } finally {
      if (generation === reviewGeneration) applyButton.disabled = !plan || plan.expiresAt <= Date.now();
    }
  }

  /** @param {string} jobId @param {number} generation @param {string} label */
  async function pollJob(jobId, generation, label) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const job = await api(`/api/jobs/${encodeURIComponent(jobId)}`, isVaultJobStatus);
      if (generation === reviewGeneration && vaultReview.open) {
        write("vault-job-status", job.status === "succeeded" ? `${label} completed.` : job.status === "failed" ? failureText(label, job) : "Applying change…");
      }
      if (job.status === "succeeded" || job.status === "failed") {
        await refreshInventory();
        if (generation !== reviewGeneration || !vaultReview.open) return;
        if (job.status === "succeeded") {
          // A finished change needs no further choice: close the review and confirm it in the page.
          const summary = byId("vault-review-summary").textContent?.trim();
          vaultReview.close();
          write("inventory-notice", summary ? `${summary}: done.` : `${label} completed.`);
        } else {
          // Nothing is left to apply, so the remaining button only closes the review.
          button("vault-review-cancel").textContent = "Close";
        }
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (generation === reviewGeneration && vaultReview.open) write("vault-job-status", "The change is still running. Refresh installation status to check again.");
  }

  /** @param {VaultChoice|ToolChoice} choice */
  function review(choice) {
    reviewGeneration++;
    pending = choice;
    void requestPlan(choice);
  }

  listen(button("vault-dream-preview"), "click", () => {
    if (!pending || !("enabled" in pending)) return;
    const dream = /** @type {"none"|"codex"|"claude"} */ (select("vault-dream-choice").value);
    pending = { ...pending, dream };
    void requestPlan(pending);
  });
  listen(button("vault-review-cancel"), "click", () => vaultReview.close());
  listen(vaultReview, "close", () => { plan = undefined; planRequest++; reviewGeneration++; button("vault-review-apply").disabled = true; button("vault-review-cancel").textContent = "Cancel"; });
  listen(button("vault-review-apply"), "click", () => { void apply(); });
  return review;
}

/** @param {unknown} value @returns {value is VaultPlan} */
function isVaultPlan(value) { return value !== null && typeof value === "object" && "id" in value && "revision" in value && "choice" in value && "expiresAt" in value; }
/** @param {unknown} value @returns {value is {id:string,status:string}} */
function isVaultJob(value) { return value !== null && typeof value === "object" && "id" in value && "status" in value; }
/** @param {unknown} value @returns {value is {id:string,status:string,outcome?:string}} */
function isVaultJobStatus(value) { return isVaultJob(value); }

/** The reason a change failed when Control has one, otherwise the outcome code.
 * @param {string} label @param {{ outcome?: string, message?: string }} job */
export function failureText(label, job) {
  if (job.message) return `${label} failed: ${job.message}`;
  return `${label} failed${job.outcome === "interrupted" ? " · interrupted" : job.outcome ? ` · ${job.outcome}` : ""}.`;
}
/** @param {VaultChoice|ToolChoice} choice */
function actionTitle(choice) {
  const name = toolLabel(choice.tool);
  if ("enabled" in choice) return `${choice.enabled ? "Enable" : "Disable"} Vault for ${name}`;
  if (choice.action === "delivery") return `${choice.value === "native" ? "Use the native plugin" : "Link skills"} for ${name}`;
  if (choice.action === "install") return `Install Agentkit for ${name}`;
  if (choice.action === "repair") return `Repair Agentkit for ${name}`;
  return `Remove Agentkit from ${name}`;
}

/** @param {unknown} choice */
function describeChoice(choice) {
  if (!choice || typeof choice !== "object") return "Review the selected tool and Vault setting.";
  const decision = /** @type {Record<string, unknown>} */ (choice);
  const impact = [];
  if (decision.action === "remove") impact.push("Removes Agentkit's managed plugin and skills for this tool.");
  if (decision.action === "repair") impact.push("Restores Agentkit's managed integration.");
  if (decision.action === "install") impact.push("Adds the Agentkit integration.");
  if (decision.action === "delivery") impact.push(decision.value === "native" ? "Use the native plugin." : "Link Agentkit skills.");
  if (typeof decision.enabled === "boolean") impact.push(`Vault: ${decision.enabled ? "enabled" : "disabled"}`);
  if (typeof decision.dream === "string") impact.push(`Nightly dream: ${decision.dream === "none" ? "stopped" : `run with ${decision.dream === "codex" ? "Codex" : "Claude Code"}`}`);
  if (Array.isArray(decision.changes)) impact.push(...decision.changes.filter((change) => typeof change === "string"));
  return impact.join(" · ");
}
