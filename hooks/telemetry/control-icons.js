// One icon set, drawn in the sprite at the top of dashboard.html.
const namespace = "http://www.w3.org/2000/svg";

/** @param {string} name @param {string} [className] @param {Document} [doc] */
export function icon(name, className = "", doc = document) {
  const svg = doc.createElementNS(namespace, "svg");
  svg.setAttribute("class", `ico ${className}`.trim());
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = doc.createElementNS(namespace, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

const statusIcons = { ok: "check-circle", warn: "alert", bad: "x-circle", none: "dash", info: "sync" };

/** A status is always an icon shape plus a word, so colour is never the only signal.
 * @param {"ok"|"warn"|"bad"|"none"|"info"} kind @param {string} text @param {boolean} [wrap] */
export function status(kind, text, wrap = false) {
  const root = document.createElement("span");
  root.className = `st ${kind}${wrap ? " wrap" : ""}`;
  const label = document.createElement("span");
  if (!wrap) label.className = "ell";
  label.textContent = text;
  label.title = wrap ? "" : text;
  root.append(icon(statusIcons[kind] ?? "dash"), label);
  return root;
}
