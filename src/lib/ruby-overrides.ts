import { loadTokenizer, toHiragana, type Token, type Tokenize } from "./ruby";
import { getItem, setItem } from "./storage";

/**
 * 利用者が直したルビの読み（語 → ひらがなの読み）。空の読みは「この語にはルビを付けない」。
 * 設定と同じく Chrome の同期（sync）に置き、ほかのページ・ほかの端末でも使う。
 */
export type Overrides = Record<string, string>;

const KEY = "rubyOverrides";
let cache: Promise<Overrides> | undefined;

export function loadOverrides(): Promise<Overrides> {
  cache ??= getItem<Overrides>("sync", KEY).then((o) => (o && typeof o === "object" ? o : {}));
  return cache;
}

export async function saveOverrides(overrides: Overrides): Promise<void> {
  cache = Promise.resolve(overrides);
  await setItem("sync", KEY, overrides);
}

/** 入力された読みを整える（カタカナはひらがなに）。読みとして使えない文字があれば null */
export function normalizeReading(input: string): string | null {
  const s = toHiragana(input.replace(/[\s　]+/g, ""));
  return /^[ぁ-ゖー]*$/.test(s) ? s : null;
}

/** 直した語を先に切り出し、残りだけを形態素解析にかける */
export function withOverrides(tokenize: Tokenize, overrides: Overrides): Tokenize {
  const words = Object.keys(overrides)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!words.length) return tokenize;
  const re = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gu");
  return (text) => {
    const out: Token[] = [];
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index > last) out.push(...tokenize(text.slice(last, m.index)));
      out.push({ surface: m[0], reading: overrides[m[0]] || undefined, fixed: true });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(...tokenize(text.slice(last)));
    return out;
  };
}

/** 直した読みを反映した形態素解析器（拡張の外では null） */
export async function loadRubyTokenizer(): Promise<Tokenize | null> {
  const [tokenize, overrides] = await Promise.all([loadTokenizer(), loadOverrides()]);
  return tokenize ? withOverrides(tokenize, overrides) : null;
}

export interface WordReading {
  word: string;
  reading: string;
  fixed: boolean;
}

/** root の中でルビを振った語を、出てきた順に重複なく集める */
export function collectWords(root: Element): WordReading[] {
  const seen = new Map<string, WordReading>();
  for (const ruby of root.querySelectorAll<HTMLElement>("ruby[data-word]")) {
    const word = ruby.dataset.word!;
    if (!seen.has(word)) seen.set(word, { word, reading: ruby.dataset.reading ?? "", fixed: ruby.hasAttribute("data-fixed") });
  }
  return [...seen.values()];
}
