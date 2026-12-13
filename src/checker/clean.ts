/**
 * 貼り付けた原稿の HTML から、調べるのに要るものだけを残す。
 * スクリプトや埋め込みは捨て、属性は alt・src・href などだけにする（文字の色を変えていたら data-color の印を付ける）。
 * 区切り線の記号や画像の説明の有無は、そのまま残す（それを調べるため）。
 */
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON", "SELECT", "TEXTAREA", "LINK", "META", "NOSCRIPT", "TEMPLATE", "SVG", "MATH", "VIDEO", "AUDIO", "CANVAS", "TITLE", "HEAD"]);
const KEEP_ATTRS = new Set(["alt", "src", "href", "colspan", "rowspan", "scope"]);

export function cleanHtml(html: string, doc: Document = document): DocumentFragment {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const frag = doc.createDocumentFragment();
  for (const child of Array.from(parsed.body.childNodes)) {
    const copy = cleanNode(child, doc);
    if (copy) frag.append(copy);
  }
  return frag;
}

function cleanNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.textContent ?? "");
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as Element;
  if (DROP.has(el.tagName.toUpperCase())) return null;
  const copy = doc.createElement(el.tagName.toLowerCase());
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (!KEEP_ATTRS.has(name)) continue;
    if ((name === "src" || name === "href") && !safeUrl(attr.value, name)) continue;
    copy.setAttribute(name, attr.value);
  }
  const style = el.getAttribute("style") ?? "";
  if (/(^|;)\s*color\s*:/i.test(style) || (el.tagName === "FONT" && el.hasAttribute("color"))) copy.setAttribute("data-color", "");
  for (const child of Array.from(el.childNodes)) {
    const c = cleanNode(child, doc);
    if (c) copy.append(c);
  }
  return copy;
}

function safeUrl(value: string, name: string): boolean {
  const v = value.trim().toLowerCase();
  if (v.startsWith("https://") || v.startsWith("http://")) return true;
  if (name === "href") return v.startsWith("mailto:") || v.startsWith("#");
  return v.startsWith("data:image/");
}
