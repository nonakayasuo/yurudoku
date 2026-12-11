import { speakable, splitSentences } from "./sentences";

/** 読み上げの1単位（1文、または代替テキストのある画像1枚） */
export interface ReadItem {
  text: string;
  range: Range;
  block: Element;
  /** 読む前に置く間（ミリ秒）。段落や見出しの切れ目を耳で分かるようにする */
  pause: number;
}

/** 間の長さ（ミリ秒） */
export const PAUSE = { heading: 700, image: 450, block: 350, sentence: 0 } as const;

const isHeading = (el: Element | undefined) => !!el && /^H[1-6]$/.test(el.tagName);

function pauseBefore(prev: ReadItem | undefined, block: Element): number {
  if (!prev) return 0;
  if (prev.block === block) return PAUSE.sentence;
  if (isHeading(block) || isHeading(prev.block)) return PAUSE.heading;
  if (block.tagName === "IMG" || prev.block.tagName === "IMG") return PAUSE.image;
  return PAUSE.block;
}

/** 文を持つ要素。入れ子のときは内側の要素の文はそちらで数える */
export const LEAF = "p,li,h1,h2,h3,h4,h5,h6,blockquote,figcaption,pre,td,th,dt,dd,caption";

interface Segment {
  node: Text;
  start: number;
}

export interface TextIndex {
  text: string;
  segments: Segment[];
}

/**
 * 要素の文字列と、その位置がどのテキストノードにあるかの対応を作る。
 * <br> は改行として数え、内側の LEAF 要素と <rt>（ルビ）は含めない。
 */
export function indexText(block: Element): TextIndex {
  const doc = block.ownerDocument;
  const segments: Segment[] = [];
  let text = "";
  const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (node.nodeType === 1) {
        const el = node as Element;
        if (el.tagName === "RT" || el.tagName === "RP") return NodeFilter.FILTER_REJECT;
        if (el.matches(LEAF)) return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === 3) {
      segments.push({ node: n as Text, start: text.length });
      text += (n as Text).data;
    } else if ((n as Element).tagName === "BR") {
      text += "\n";
    }
  }
  return { text, segments };
}

export function rangeFor(index: TextIndex, start: number, end: number, doc: Document): Range {
  const range = doc.createRange();
  const a = locate(index, start, false);
  const b = locate(index, end, true);
  if (a && b) {
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
  }
  return range;
}

function locate(index: TextIndex, pos: number, isEnd: boolean): { node: Text; offset: number } | null {
  for (const seg of index.segments) {
    const len = seg.node.data.length;
    const segEnd = seg.start + len;
    if (pos < segEnd || (isEnd && pos === segEnd)) {
      return { node: seg.node, offset: Math.max(0, pos - seg.start) };
    }
  }
  const last = index.segments.at(-1);
  return last ? { node: last.node, offset: last.node.data.length } : null;
}

/** 記事の中の読み上げ単位を、文書の順に並べる */
export function collectItems(root: Element): ReadItem[] {
  const doc = root.ownerDocument;
  const items: ReadItem[] = [];
  for (const el of Array.from(root.querySelectorAll(`${LEAF},img`))) {
    if (el.tagName === "IMG") {
      const alt = el.getAttribute("alt")?.trim();
      // 説明のない画像は読み上げでは飛ばす（毎回「説明はありません」と聞かされるのは煩わしい）
      if (!alt || el.hasAttribute("data-missing-alt")) continue;
      const range = doc.createRange();
      range.selectNode(el);
      items.push({ text: `画像：${alt}`, range, block: el, pause: pauseBefore(items.at(-1), el) });
      continue;
    }
    const index = indexText(el);
    for (const s of splitSentences(index.text)) {
      items.push({
        text: speakable(index.text.slice(s.start, s.end)),
        range: rangeFor(index, s.start, s.end, doc),
        block: el,
        pause: pauseBefore(items.at(-1), el),
      });
    }
  }
  return items;
}
