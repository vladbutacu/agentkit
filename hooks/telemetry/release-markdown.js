// @ts-check

/** @param {Document} document @param {HTMLElement} parent @param {string} source */
function inline(document, parent, source) {
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^\s)]+)\)/g;
  let position = 0;
  for (const match of source.matchAll(pattern)) {
    const index = /** @type {number} */ (match.index);
    const [whole, code, strong, emphasis, label, href] = match;
    parent.append(source.slice(position, index));
    const element = document.createElement(code ? "code" : strong ? "strong" : emphasis ? "em" : "a");
    if (href && !/^https?:\/\//i.test(href)) parent.append(/** @type {string} */ (label));
    else {
      if (href) {
        const link = /** @type {HTMLAnchorElement} */ (element);
        link.href = href;
        link.rel = "noopener noreferrer";
        link.target = "_blank";
      }
      element.append(/** @type {string} */ ([code, strong, emphasis, label].find(Boolean)));
      parent.append(element);
    }
    position = index + whole.length;
  }
  parent.append(source.slice(position));
}

/** Render the supported release note blocks using text nodes and fixed tags.
 * @param {Document} document @param {HTMLElement} root @param {string} markdown */
export function renderReleaseMarkdown(document, root, markdown) {
  root.replaceChildren();
  /** @type {string[]} */ let paragraph = [];
  /** @type {string[] | undefined} */ let code;
  /** @type {HTMLElement | undefined} */ let list;
  const flushParagraph = () => {
    if (!paragraph.length) return;
    const element = document.createElement("p");
    inline(document, element, paragraph.join(" "));
    root.append(element);
    paragraph = [];
  };
  const flushCode = () => {
    if (!code) return;
    const block = document.createElement("pre");
    const text = document.createElement("code");
    text.append(code.join("\n"));
    block.append(text);
    root.append(block);
    code = undefined;
  };
  for (const line of markdown.replaceAll("\r\n", "\n").split("\n")) {
    if (/^\s*```/.test(line)) {
      flushParagraph();
      list = undefined;
      if (code) flushCode();
      else code = [];
      continue;
    }
    if (code) { code.push(line); continue; }
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    const item = /^\s*(?:([-+*])|(\d+[.)]))\s+(.+)$/.exec(line);
    if (item) {
      flushParagraph();
      const tag = item[1] ? "ul" : "ol";
      if (!list || list.localName !== tag) {
        list = document.createElement(tag);
        root.append(list);
      }
      const entry = document.createElement("li");
      inline(document, entry, /** @type {string} */ (item[3]));
      list.append(entry);
    } else {
      list = undefined;
      if (heading) {
        flushParagraph();
        const element = document.createElement("h3");
        inline(document, element, /** @type {string} */ (heading[1]));
        root.append(element);
      } else if (line.trim()) paragraph.push(line.trim());
      else flushParagraph();
    }
  }
  flushParagraph();
  flushCode();
}
