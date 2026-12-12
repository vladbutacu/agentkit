// A small stand-in for the parts of the DOM the analytics drawing code touches, for the
// branches a real page cannot be driven into (bad data, impossible states).
export class FakeNode {
  readonly children: FakeNode[] = [];
  readonly attributes: Record<string, string> = {};
  readonly dataset: Record<string, string> = {};
  readonly listeners = new Map<string, ((event: any) => unknown)[]>();
  readonly styles: Record<string, string> = {};
  readonly classes = new Set<string>();
  readonly style = new Proxy(this.styles, {
    get: (target, name) => name === "setProperty" ? (key: string, value: string) => { target[key] = value; } : target[name as string],
    set: (target, name, value) => { target[name as string] = String(value); return true; },
  }) as unknown as CSSStyleDeclaration & Record<string, string>;
  readonly classList = {
    add: (name: string) => { this.classes.add(name); },
    toggle: (name: string, on?: boolean) => { if (on ?? !this.classes.has(name)) this.classes.add(name); else this.classes.delete(name); },
    contains: (name: string) => this.classes.has(name),
  };
  textContent = "";
  className = "";
  title = "";
  hidden = false;
  tabIndex = 0;
  type = "";
  offsetLeft = 10;
  offsetWidth = 20;
  offsetTop = 30;
  offsetHeight = 10;
  scrollLeft = 0;
  clientWidth = 400;
  files: unknown[] | undefined;
  value = "";
  valueAsNumber = Number.NaN;
  disabled = false;
  required = false;
  open = false;
  dateTime = "";
  validity = true;
  validated = 0;
  readonly tagName: string;
  constructor(tagName = "div") { this.tagName = tagName; }
  contains(): boolean { return false; }
  checkValidity(): boolean { return this.validity; }
  reportValidity(): boolean { this.validated++; return this.validity; }
  querySelector(): FakeNode { return new FakeNode(); }
  querySelectorAll(): FakeNode[] { return []; }
  removeAttribute(name: string): void { delete this.attributes[name]; }
  getAttribute(name: string): string | undefined { return this.attributes[name]; }
  append(...children: FakeNode[]): void { this.children.push(...children); }
  replaceChildren(...children: FakeNode[]): void { this.children.length = 0; this.children.push(...children); }
  setAttribute(name: string, value: string): void { this.attributes[name] = value; }
  addEventListener(name: string, listener: (event: any) => unknown): void { this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]); }
  async fire(name: string, event: Record<string, unknown> = {}): Promise<void> {
    for (const listener of this.listeners.get(name) ?? []) await listener({ preventDefault() {}, ...event });
  }
  focus(): void {}
  getBoundingClientRect() { return { left: 0, width: 100, top: 0, height: 10 }; }
  setPointerCapture(): void {}
  find(predicate: (node: FakeNode) => boolean): FakeNode[] {
    return [this, ...this.children.flatMap((child) => child instanceof FakeNode ? child.find(predicate) : [])].filter(predicate);
  }
}

export class FakeDocument {
  readonly nodes = new Map<string, FakeNode>();
  readonly missing = new Set<string>();
  readonly listeners = new Map<string, ((event: any) => unknown)[]>();
  hidden = false;
  activeElement: FakeNode | null = null;
  addEventListener(name: string, listener: (event: any) => unknown): void { this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]); }
  async fire(name: string): Promise<void> { for (const listener of this.listeners.get(name) ?? []) await listener({}); }
  getElementById(id: string): FakeNode | null {
    if (this.missing.has(id)) return null;
    let node = this.nodes.get(id);
    if (!node) this.nodes.set(id, node = new FakeNode());
    return node;
  }
  createElement(tag: string): FakeNode { return new FakeNode(tag); }
  createElementNS(_namespace: string, tag: string): FakeNode { return new FakeNode(tag); }
  node(id: string): FakeNode { return this.getElementById(id)!; }
}
