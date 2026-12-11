/** 文の範囲（text 上の [start, end)） */
export interface Span {
  start: number;
  end: number;
}

const TERMINATORS = "。．！？!?…";
const CLOSERS = "」』）)】〉》〕］]\"'”’";

/**
 * 日本語（と英語）の文に分ける。読み上げとハイライトの単位になる。
 * - 「。」「！」「？」の後に続く閉じかっこまでを1文に含める（「〜です。」）
 * - 改行（<br> 由来）でも切る
 * - 句点のない長い文は maxLen ごとに「、」で切る（読み上げが途中で止まるのを避ける）
 */
export function splitSentences(text: string, maxLen = 150): Span[] {
  const spans: Span[] = [];
  let start = 0;

  const push = (s: number, e: number) => {
    while (s < e && /\s/.test(text[s]!)) s++;
    while (e > s && /\s/.test(text[e - 1]!)) e--;
    if (e > s) spans.push({ start: s, end: e });
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === "\n") {
      push(start, i);
      start = i + 1;
      continue;
    }
    const isEnglishPeriod =
      c === "." && /[A-Za-z)]/.test(text[i - 1] ?? "") && (i + 1 === text.length || /\s/.test(text[i + 1]!));
    if (TERMINATORS.includes(c) || isEnglishPeriod) {
      let j = i + 1;
      while (j < text.length && (TERMINATORS.includes(text[j]!) || CLOSERS.includes(text[j]!))) j++;
      push(start, j);
      start = j;
      i = j - 1;
    }
  }
  push(start, text.length);

  return spans.flatMap((s) => splitLong(text, s, maxLen));
}

function splitLong(text: string, span: Span, maxLen: number): Span[] {
  const out: Span[] = [];
  let { start } = span;
  while (span.end - start > maxLen) {
    const window = text.slice(start, start + maxLen);
    const comma = Math.max(window.lastIndexOf("、"), window.lastIndexOf("，"), window.lastIndexOf(", "));
    const cut = comma > maxLen / 3 ? start + comma + 1 : start + maxLen;
    out.push({ start, end: cut });
    start = cut;
    while (start < span.end && /\s/.test(text[start]!)) start++;
  }
  if (span.end > start) out.push({ start, end: span.end });
  return out;
}

/** 読み上げ用に整える（URL をそのまま読ませない） */
export function speakable(text: string): string {
  return text.replace(/https?:\/\/\S+/g, "（リンク）");
}

/** 日本語のおおよその読書時間（分）。1分 500 字で数える */
export function readingMinutes(chars: number, perMinute = 500): number {
  return Math.max(1, Math.ceil(chars / perMinute));
}
