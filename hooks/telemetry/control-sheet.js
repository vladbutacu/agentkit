// @ts-nocheck
// The detail panel, popovers and help buttons. Everything here floats over the page or fills the
// panel column, so opening one never moves the content next to it.
let doc;
let current;
let opener;

const page = () => doc ?? globalThis.document;
const sheet = () => page().getElementById("sheet");

/** @param {string} pane Id of the pane to show. @param {(() => void)} [onClose] Called when the person closes the panel. */
export function openSheet(pane, onClose) {
  const d = page();
  // Switching rows moves the opener to the row now shown, so closing returns focus there.
  if (!current || d.activeElement?.closest?.("[data-sheet-opener]")) opener = d.activeElement;
  current = { pane, onClose };
  for (const item of sheet().children) item.hidden = item.id !== pane;
  sheet().hidden = false;
  d.getElementById("app").classList.toggle("sheet-open", true);
  d.getElementById("scrim").hidden = false;
  sheet().focus({ preventScroll: true });
}

export const sheetPane = () => current?.pane;

/** Points the panel at a document without wiring page listeners; the analytics client uses it.
 * @param {Document} document */
export function useSheetDocument(document) { doc = document; }

/** @param {{notify?: boolean, restoreFocus?: boolean}} [options] */
export function closeSheet({ notify = true, restoreFocus = true } = {}) {
  if (!current) return;
  const d = page();
  const { onClose } = current;
  current = undefined;
  sheet().hidden = true;
  d.getElementById("app").classList.toggle("sheet-open", false);
  d.getElementById("scrim").hidden = true;
  // A tool row marks itself current; the rows are redrawn while the panel is open, so the opener can be stale.
  const selectedRow = d.querySelector?.("[aria-current=true]");
  for (const row of d.querySelectorAll?.("[aria-selected]") ?? []) row.removeAttribute("aria-selected");
  selectedRow?.removeAttribute("aria-current");
  const back = opener?.isConnected && opener !== d.body ? opener : selectedRow;
  if (restoreFocus && back?.isConnected) back.focus();
  opener = undefined;
  if (notify) onClose?.();
}

/** @param {boolean} [restore] Also reset help buttons. */
function closePopovers(d, restore = true) {
  for (const pop of d.querySelectorAll(".pop")) pop.hidden = true;
  for (const button of d.querySelectorAll("[data-pop]")) button.setAttribute("aria-expanded", "false");
  if (restore) for (const help of d.querySelectorAll(".help > button")) help.setAttribute("aria-expanded", "false");
}

// Rows that open the panel carry data-sheet-opener, so a click on another row switches the panel instead of closing it.
const keepsSheet = "#sheet, [data-sheet-opener], dialog, .toast";

/** Wires outside-click and Escape for the panel, popovers and help buttons. Call once per page.
 * @param {Document} document */
export function installSheet(document) {
  doc = document;
  document.addEventListener("click", event => {
    if (!(event.target instanceof Element)) return;
    const target = event.target;
    if (current && !target.closest(keepsSheet)) closeSheet({ restoreFocus: false });
    if (target.closest("[data-sheet-close]")) { closeSheet(); return; }
    const toggle = target.closest("[data-pop]");
    if (toggle) {
      const pop = document.getElementById(toggle.dataset.pop);
      const wasHidden = pop.hidden;
      closePopovers(document);
      pop.hidden = !wasHidden;
      toggle.setAttribute("aria-expanded", String(wasHidden));
      return;
    }
    if (target.closest("[data-pop-close]") || !target.closest(".pop")) closePopovers(document, false);
    const help = target.closest(".help > button");
    const helps = document.querySelectorAll(".help > button");
    if (help) {
      const wasOpen = help.getAttribute("aria-expanded") === "true";
      for (const other of helps) other.setAttribute("aria-expanded", "false");
      help.setAttribute("aria-expanded", String(!wasOpen));
    } else if (!target.closest(".help")) {
      for (const other of helps) other.setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    closePopovers(document);
    if (current && !document.querySelector("dialog[open]")) closeSheet();
  });
}
