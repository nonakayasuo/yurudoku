/**
 * 記事本文を、読みやすい表示に必要なタグだけに絞って複製する。
 * ページのスクリプトやイベント属性は持ち込まない。
 */

const DROP = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON",
  "SELECT", "TEXTAREA", "SVG", "CANVAS", "VIDEO", "AUDIO", "TEMPLATE", "LINK", "META", "DIALOG",
]);

/** 残すタグと、そのタグで残す属性 */
const KEEP: Record<string, readonly string[]> = {
  P: [], H1: [], H2: [], H3: [], H4: [], H5: [], H6: [],
  UL: [], OL: ["start"], LI: [], DL: [], DT: [], DD: [],
  BLOCKQUOTE: [], FIGURE: [], FIGCAPTION: [], PRE: [], CODE: [],
  IMG: ["src", "alt"], A: ["href"],
  STRONG: [], B: [], EM: [], I: [], S: [], DEL: [], MARK: [], SMALL: [], SUB: [], SUP: [],
  BR: [], HR: [],
  TABLE: [], CAPTION: [], THEAD: [], TBODY: [], TR: [], TD: ["colspan", "rowspan"], TH: ["colspan", "rowspan", "scope"],
  RUBY: [], RT: [], RP: [],
};

/** 中に文字が直接あれば段落として扱う入れ物 */
const CONTAINERS = new Set(["DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "ASIDE", "CENTER"]);

/**
 * 記号だけでできた区切り線（*** や ━━━ など）。
 * 見た目の飾りだが、読み上げると「アスタリスク アスタリスク…」になるので <hr> に置き換える。
 */
const DECORATIVE = /^[\s*＊・･\-－ー―─━=＝~〜～◆◇■□●○▼▽△▲☆★♪_＿]{3,}$/u;

/** 代替テキストのない画像に付ける説明 */
export const MISSING_ALT = "画像（説明はありません）";

export interface SanitizeOptions {
  /** 相対 URL を解決する基準 */
  baseUrl: string;
  /** 表示中のページから複製するとき true。表示されていない要素は持ち込まない */
  visibleOnly?: boolean;
  /** 取り除く要素のセレクタ（購読ボタンなど） */
  remove?: readonly string[];
}

export function sanitize(src: Element, doc: Document, opts: SanitizeOptions): DocumentFragment {
  const out = doc.createDocumentFragment();
  const removeSel = opts.remove?.length ? opts.remove.join(",") : "";
  const ctx = { doc, opts, removeSel };
  for (const child of Array.from(src.childNodes)) appendClean(child, out, ctx);
  return out;
}

interface Ctx {
  doc: Document;
  opts: SanitizeOptions;
  removeSel: string;
}

function appendClean(node: Node, parent: Node, ctx: Ctx): void {
  const { doc } = ctx;
  if (node.nodeType === 3) {
    const text = (node as Text).data.replace(/\s+/g, " ");
    // ブロックの間の空白（HTML の字下げ）は捨てる。段落の中の空白は語の区切りなので残す
    if (text === " " && isBlockParent(parent)) return;
    if (text) parent.appendChild(doc.createTextNode(text));
    return;
  }
  if (node.nodeType !== 1) return;

  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (DROP.has(tag)) return;
  if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return;
  if (ctx.removeSel && safeMatches(el, ctx.removeSel)) return;
  if (ctx.opts.visibleOnly && !isVisible(el)) return;

  if (isDecorativeRule(el, tag)) {
    parent.appendChild(doc.createElement("hr"));
    return;
  }

  let allowed = KEEP[tag];
  let outTag = tag;
  if (!allowed) {
    if (CONTAINERS.has(tag) && hasDirectText(el)) {
      allowed = KEEP.P!;
      outTag = "P";
    } else {
      for (const child of Array.from(el.childNodes)) appendClean(child, parent, ctx);
      return;
    }
  }

  const copy = doc.createElement(outTag.toLowerCase());
  for (const name of allowed) {
    if (tag === "IMG" && name === "src") {
      const src = absoluteUrl(
        el.getAttribute("src") || el.getAttribute("data-src") || el.getAttribute("data-original"),
        ctx.opts.baseUrl,
        ["http:", "https:"],
      );
      if (src) copy.setAttribute("src", src);
      continue;
    }
    if (tag === "A" && name === "href") {
      const href = absoluteUrl(el.getAttribute("href"), ctx.opts.baseUrl, ["http:", "https:", "mailto:"]);
      if (href) {
        copy.setAttribute("href", href);
        copy.setAttribute("target", "_blank");
        copy.setAttribute("rel", "noopener noreferrer");
      }
      continue;
    }
    const value = el.getAttribute(name);
    if (value !== null) copy.setAttribute(name, value);
  }

  if (tag === "IMG") {
    if (!copy.hasAttribute("src")) return;
    // 代替テキストのない画像は、読み上げソフトがファイル名を読むのを避け、説明がないことを伝える（WCAG 1.1.1）。
    // alt="" は書き手が「飾り」と決めたものなので、そのままにする
    if (!el.hasAttribute("alt")) {
      copy.setAttribute("alt", MISSING_ALT);
      copy.setAttribute("data-missing-alt", "");
    }
    parent.appendChild(copy);
    return;
  }

  for (const child of Array.from(el.childNodes)) appendClean(child, copy, ctx);

  if (isEmpty(copy)) return;
  parent.appendChild(copy);
}

function isDecorativeRule(el: Element, tag: string): boolean {
  if (!(tag === "P" || CONTAINERS.has(tag) || /^H[1-6]$/.test(tag))) return false;
  if (el.querySelector("img")) return false;
  const text = el.textContent ?? "";
  return text.trim().length >= 3 && DECORATIVE.test(text);
}

const BLOCK_PARENTS = new Set([
  "UL", "OL", "DL", "TABLE", "THEAD", "TBODY", "TR", "FIGURE", "BLOCKQUOTE",
]);

function isBlockParent(parent: Node): boolean {
  if (parent.nodeType === 11) return true; // DocumentFragment
  return parent.nodeType === 1 && BLOCK_PARENTS.has((parent as Element).tagName.toUpperCase());
}

function hasDirectText(el: Element): boolean {
  return Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n as Text).data.trim() !== "");
}

const VOID = new Set(["BR", "HR", "IMG"]);

function isEmpty(el: Element): boolean {
  if (VOID.has(el.tagName.toUpperCase())) return false;
  if ((el.textContent ?? "").trim() !== "") return false;
  return !el.querySelector("img,hr");
}

function isVisible(el: Element): boolean {
  const check = (el as Element & { checkVisibility?: () => boolean }).checkVisibility;
  return typeof check === "function" ? check.call(el) : true;
}

function safeMatches(el: Element, selector: string): boolean {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
}

function absoluteUrl(value: string | null, base: string, protocols: string[]): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    return protocols.includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
