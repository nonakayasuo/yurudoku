import { TokenizerBuilder } from "@patdx/kuromoji";
import { assetUrl } from "./assets";
import { kanjiGrade } from "./kanji-grades";

/** 形態素解析の結果のうち、ルビに使うもの（reading はカタカナ） */
export interface Token {
  surface: string;
  reading?: string;
  /** 利用者が直した読み */
  fixed?: boolean;
}

export type Tokenize = (text: string) => Token[];

/** ルビを振る単位。ruby があればその読みを振る */
export interface Segment {
  text: string;
  ruby?: string;
  /** ルビを振った語（形態素）とその読み（ひらがな）。「読みを直す」で使う */
  word?: string;
  wordReading?: string;
  fixed?: boolean;
}

const KANJI_CHAR = "\\p{Script=Han}々〆ヶ";
const KANJI = new RegExp(`[${KANJI_CHAR}]`, "u");
const RUNS = new RegExp(`[${KANJI_CHAR}]+|[^${KANJI_CHAR}]+`, "gu");

export const hasKanji = (s: string): boolean => KANJI.test(s);

export function toHiragana(s: string): string {
  return s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/**
 * 語の読みを、漢字の部分だけに割り当てる（送り仮名には振らない）。
 * 「引き出し」＋「ひきだし」→ 引(ひ)き出(だ)し
 * 割り当てられないときは、語が漢字だけなら語全体に、そうでなければ振らない（間違った位置に振るよりよい）。
 */
export function alignReading(surface: string, reading: string | undefined): Segment[] {
  if (!hasKanji(surface) || !reading || reading === "*") return [{ text: surface }];
  const hira = toHiragana(reading);
  const runs = surface.match(RUNS) ?? [surface];
  const pattern = runs.map((r) => (hasKanji(r) ? "(.+?)" : `(${escapeRe(toHiragana(r))})`)).join("");
  const m = new RegExp(`^${pattern}$`, "u").exec(hira);
  if (!m) return runs.every(hasKanji) ? [{ text: surface, ruby: hira }] : [{ text: surface }];
  return runs.map((r, i) => (hasKanji(r) ? { text: r, ruby: m[i + 1] } : { text: r }));
}

/**
 * ルビの段階。-1: なし、0: すべての漢字、1〜6: 小学 N 年までに習う漢字には振らない、7: 常用漢字には振らない
 */
export const RUBY_LEVELS: [number, string][] = [
  [-1, "なし"],
  [0, "すべての漢字"],
  [1, "小学2年からの漢字"],
  [3, "小学4年からの漢字"],
  [6, "中学からの漢字"],
  [7, "常用漢字以外"],
];

/** 漢字の並びに、この段階でルビが要るか（習っていない漢字が1字でもあれば振る） */
export function needsRuby(kanji: string, level: number): boolean {
  if (level < 0) return false;
  for (const ch of kanji) {
    if (ch === "々" || ch === "〆" || ch === "ヶ") continue;
    if (kanjiGrade(ch) > level) return true;
  }
  return false;
}

export function rubySegments(tokens: Token[], level: number): Segment[] {
  const out: Segment[] = [];
  for (const token of tokens) {
    let segs = alignReading(token.surface, token.reading);
    // 利用者が直した読みが送り仮名と合わないときは、語全体に振る（直した読みを必ず見せる）
    if (token.fixed && token.reading && !segs.some((x) => x.ruby)) segs = [{ text: token.surface, ruby: toHiragana(token.reading) }];
    for (const seg of segs) {
      const s: Segment =
        seg.ruby && needsRuby(seg.text, level)
          ? { ...seg, word: token.surface, wordReading: toHiragana(token.reading ?? ""), fixed: token.fixed }
          : { text: seg.text };
      const last = out.at(-1);
      if (!s.ruby && last && !last.ruby) last.text += s.text;
      else out.push({ ...s });
    }
  }
  return out;
}

/** ルビを付けない場所 */
const SKIP = new Set(["RUBY", "RT", "RP", "CODE", "PRE", "SCRIPT", "STYLE", "TEXTAREA"]);

/**
 * root の中の文字にルビを付け、付けたテキストノードの数を返す。
 * <rt> は読み上げソフトに読ませない（漢字は読み上げソフト自身が読むので、二重に読まれるのを防ぐ）。
 */
export function applyRuby(root: Element, tokenize: Tokenize, level: number): number {
  if (level < 0) return 0;
  const doc = root.ownerDocument;
  const targets: Text[] = [];
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      for (let p = node.parentElement; p && p !== root; p = p.parentElement) {
        if (SKIP.has(p.tagName) || p.hasAttribute("data-no-ruby")) return NodeFilter.FILTER_REJECT;
      }
      return hasKanji((node as Text).data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) targets.push(n as Text);

  let count = 0;
  for (const node of targets) {
    const tokens = tokenize(node.data);
    // 解析結果をつなげて元の文字列に戻らなければ、そのノードは触らない
    if (tokens.map((t) => t.surface).join("") !== node.data) continue;
    const segs = rubySegments(tokens, level);
    if (!segs.some((s) => s.ruby)) continue;
    const frag = doc.createDocumentFragment();
    for (const seg of segs) frag.append(seg.ruby ? rubyElement(doc, seg) : seg.text);
    node.replaceWith(frag);
    count++;
  }
  return count;
}

function rubyElement(doc: Document, seg: Segment): HTMLElement {
  const base = seg.text;
  const reading = seg.ruby!;
  const ruby = doc.createElement("ruby");
  if (seg.word) {
    ruby.dataset.word = seg.word;
    ruby.dataset.reading = seg.wordReading ?? "";
  }
  if (seg.fixed) ruby.dataset.fixed = "";
  const rp = (t: string) => {
    const el = doc.createElement("rp");
    el.textContent = t;
    el.setAttribute("aria-hidden", "true");
    return el;
  };
  const rt = doc.createElement("rt");
  rt.textContent = reading;
  rt.setAttribute("aria-hidden", "true");
  ruby.append(base, rp("（"), rt, rp("）"));
  return ruby;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

let tokenizer: Promise<Tokenize | null> | undefined;

/**
 * 同梱の辞書（IPADIC、17MB）から形態素解析器を作る。最初の1回だけ数秒かかる。
 * 拡張の外では null。
 */
export function loadTokenizer(): Promise<Tokenize | null> {
  tokenizer ??= (async () => {
    if (!assetUrl("dict/")) return null;
    const t = await new TokenizerBuilder({
      loader: {
        async loadArrayBuffer(name: string) {
          const res = await fetch(assetUrl(`dict/${name}`)!);
          if (!res.ok || !res.body) throw new Error(`辞書を読み込めません: ${name}`);
          return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
        },
      },
    }).build();
    return (text: string) => t.tokenize(text).map((x) => ({ surface: x.surface_form, reading: x.reading }));
  })().catch((e) => {
    tokenizer = undefined;
    throw e;
  });
  return tokenizer;
}
