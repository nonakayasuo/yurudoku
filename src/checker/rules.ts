import { kanjiGrade } from "../lib/kanji-grades";
import { readingMinutes, splitSentences } from "../lib/sentences";

/**
 * 書き手向けの公開前チェック。貼り付けた原稿（HTML）を調べ、読みにくいところ・読み上げで困るところを返す。
 * どれも「目安」。直すかどうかは書き手が決める。
 */

/** must：読めない人がいる／should：読みにくい人がいる／tip：よりよくするなら */
export type Severity = "must" | "should" | "tip";

export const SEVERITY_LABEL: Record<Severity, string> = {
  must: "直したい",
  should: "見直したい",
  tip: "参考",
};

export interface Finding {
  rule: string;
  severity: Severity;
  title: string;
  detail: string;
  /** 該当箇所の抜き出し */
  excerpt?: string;
  /** 原稿の中の場所 */
  target?: Element;
}

export interface Stats {
  chars: number;
  sentences: number;
  avgSentence: number;
  longestSentence: number;
  kanjiRatio: number;
  minutes: number;
  headings: number;
  images: number;
  links: number;
}

export const LIMITS = {
  /** 1文の長さ（字）。これを超えると「長め」 */
  sentence: 80,
  sentenceLong: 120,
  /** 1段落の長さ（字） */
  paragraph: 300,
  /** 見出しがほしくなる本文の長さ（字） */
  needsHeading: 1500,
  /** 1文の漢字の割合 */
  kanjiRatio: 0.5,
};

const BLOCKS = "p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th, figcaption, pre, div";
const GENERIC_LINK =
  /^(こちら|ここ|コチラ|これ|詳しくはこちら|詳細はこちら|こちらから|こちらをクリック|ここをクリック|リンク|link|here|click here|more|read more|続きを読む|続き|もっと見る)$/i;
const FILENAME_ALT = /(\.(jpe?g|png|gif|webp|heic|svg)$)|(^(img|image|dsc|pxl|screenshot|スクリーンショット)[\s_-]*\d)/i;
const GENERIC_ALT = /^(画像|写真|image|photo|picture|img|イメージ|サムネイル|thumbnail)$/i;
const DECORATIVE = /^[\s*＊・･\-－ー―─━=＝~〜～◆◇■□●○▼▽△▲☆★♪_＿※]{3,}$/u;
const SPECIAL = /[①-⑳㉑-㉟㊱-㊿㈱㈲㈹㍉㌔㌢㍍㌘㌧㌃㌶㍑㍗㌍㌦㌣㌫㍊㌻㎜㎝㎞㎎㎏㏄㎡Ⅰ-Ⅻⅰ-ⅻ№℡]/u;
const LAYOUT_SPACES = /\S(　{2,}| {3,})\S/u;
const KANJI = /\p{Script=Han}/u;
const FULLWIDTH_ALNUM = /[Ａ-Ｚａ-ｚ]{2,}|[Ａ-Ｚａ-ｚ０-９]*[Ａ-Ｚａ-ｚ][Ａ-Ｚａ-ｚ０-９]*/u;
const EMOJI = /\p{Extended_Pictographic}/gu;
const MANUAL_BULLET = /^\s*([・•●○◆◇■□▶►\-－*＊]|[0-9０-９]+[.．)）])\s*\S/u;

export function checkDraft(root: Element): { findings: Finding[]; stats: Stats } {
  const findings: Finding[] = [];
  const add = (f: Finding) => findings.push(f);
  const text = textOf(root);

  // ---- 画像 ----
  const images = Array.from(root.querySelectorAll("img"));
  for (const img of images) {
    const alt = img.getAttribute("alt");
    if (alt === null) {
      add({
        rule: "img-alt",
        severity: "must",
        title: "画像に説明（代替テキスト）がありません",
        detail: "目の見えない人や画像が表示されない人には、何の画像かが伝わりません。編集画面の「代替テキスト」「説明」に、画像が伝えたいことを1〜2文で書いてください。",
        target: img,
      });
    } else if (!alt.trim()) {
      add({
        rule: "img-alt-empty",
        severity: "should",
        title: "画像の説明が空です",
        detail: "飾りの画像なら空のままでかまいません。内容のある画像（図・グラフ・写真）なら、説明を書いてください。",
        target: img,
      });
    } else if (FILENAME_ALT.test(alt.trim()) || GENERIC_ALT.test(alt.trim())) {
      add({
        rule: "img-alt-generic",
        severity: "should",
        title: "画像の説明がファイル名や「画像」だけです",
        detail: "読み上げでは「画像」「IMG_1234」のように読まれ、内容が伝わりません。画像が伝えたいことを書いてください。",
        excerpt: alt,
        target: img,
      });
    }
  }

  // ---- リンク ----
  const links = Array.from(root.querySelectorAll("a"));
  for (const a of links) {
    const label = (a.textContent ?? "").trim() || (a.querySelector("img")?.getAttribute("alt") ?? "").trim();
    if (!label) {
      add({
        rule: "link-empty",
        severity: "must",
        title: "文字のないリンクがあります",
        detail: "読み上げでは行き先がわかりません。リンクに、行き先がわかる文字を付けてください。",
        target: a,
      });
    } else if (GENERIC_LINK.test(label)) {
      add({
        rule: "link-text",
        severity: "should",
        title: "「こちら」のようなリンクがあります",
        detail: "リンクだけを順に読み上げる人には、どこへ行くのかがわかりません。「申し込みページ」「〇〇の記事」のように、行き先がわかる言葉をリンクにしてください。",
        excerpt: label,
        target: a,
      });
    } else if (/^https?:\/\/\S{30,}$/.test(label)) {
      add({
        rule: "link-url",
        severity: "tip",
        title: "長い URL がそのままリンクになっています",
        detail: "読み上げでは URL が1文字ずつ読まれ、とても長くなります。行き先の名前をリンクにすると聞きやすくなります。",
        excerpt: label,
        target: a,
      });
    }
  }

  // ---- 見出し ----
  const headings = Array.from(root.querySelectorAll("h1, h2, h3, h4, h5, h6"));
  let prevLevel = 0;
  for (const h of headings) {
    const level = Number(h.tagName[1]);
    if (!(h.textContent ?? "").trim()) {
      add({ rule: "heading-empty", severity: "must", title: "空の見出しがあります", detail: "読み上げで見出しへ飛んだときに何も読まれません。見出しを消すか、文字を入れてください。", target: h });
    } else if (prevLevel && level > prevLevel + 1) {
      add({
        rule: "heading-skip",
        severity: "tip",
        title: `見出しのレベルが飛んでいます（h${prevLevel} の次が h${level}）`,
        detail: "見出しは大見出し→中見出し→小見出しの順に使うと、読み上げで構成がつかみやすくなります。",
        excerpt: h.textContent ?? "",
        target: h,
      });
    }
    prevLevel = level;
  }
  const chars = text.replace(/\s/g, "").length;
  if (!headings.length && chars >= LIMITS.needsHeading) {
    add({
      rule: "no-heading",
      severity: "should",
      title: `見出しがありません（本文 ${chars.toLocaleString()} 字）`,
      detail: "長い文章は、見出しで区切ると読み進めやすくなります。読み上げソフトを使う人は、見出しを使って読みたいところへ飛べます。",
    });
  }

  // ---- 段落ごと ----
  const blocks = leafBlocks(root);
  let manualBullets: Element[] = [];
  const flushBullets = () => {
    if (manualBullets.length >= 2) {
      add({
        rule: "manual-list",
        severity: "tip",
        title: "記号で始まる行が続いています（手書きの箇条書き）",
        detail: "編集画面の「箇条書き」「番号付きリスト」を使うと、読み上げで「リスト、3項目」のように伝わり、項目の数や区切りがわかりやすくなります。",
        excerpt: (manualBullets[0]!.textContent ?? "").trim().slice(0, 40),
        target: manualBullets[0],
      });
    }
    manualBullets = [];
  };
  const nonJouyou = new Map<string, Element>();
  for (const block of blocks) {
    const t = (block.textContent ?? "").trim();
    if (!t) continue;
    const isHeading = /^H[1-6]$/.test(block.tagName);

    if (DECORATIVE.test(t)) {
      add({
        rule: "decorative",
        severity: "should",
        title: "記号を並べた区切り線があります",
        detail: "読み上げでは「ハイフン ハイフン ハイフン…」のように記号が1つずつ読まれることがあります。編集画面の「区切り線」を使ってください。",
        excerpt: t.slice(0, 30),
        target: block,
      });
      flushBullets();
      continue;
    }
    if (block.tagName !== "LI" && MANUAL_BULLET.test(t)) manualBullets.push(block);
    else flushBullets();

    if (!isHeading && block.tagName !== "PRE" && t.replace(/\s/g, "").length > LIMITS.paragraph) {
      add({
        rule: "long-paragraph",
        severity: "tip",
        title: `長い段落があります（${t.replace(/\s/g, "").length} 字）`,
        detail: "スマートフォンでは画面いっぱいの文字の塊になり、読む場所を見失いやすくなります。話の切れ目で段落を分けてみてください。",
        excerpt: t.slice(0, 40) + "…",
        target: block,
      });
    }

    if (!isHeading && block.tagName !== "PRE") {
      for (const span of splitSentences(t, Infinity)) {
        const s = t.slice(span.start, span.end).trim();
        const len = s.replace(/\s/g, "").length;
        if (len > LIMITS.sentence) {
          const long = len > LIMITS.sentenceLong;
          add({
            rule: "long-sentence",
            severity: long ? "should" : "tip",
            title: `${long ? "長い" : "長めの"}文があります（${len} 字）`,
            detail: `1文が長いと、読み終わるまで意味をつかみにくくなります。${LIMITS.sentence} 字くらいまでを目安に、「。」で区切れないか見てみてください。`,
            excerpt: s.length > 60 ? s.slice(0, 60) + "…" : s,
            target: block,
          });
        }
        const letters = Array.from(s.replace(/[\s\p{P}\p{S}0-9０-９a-zA-Z]/gu, ""));
        const kanji = letters.filter((c) => KANJI.test(c)).length;
        if (letters.length >= 20 && kanji / letters.length > LIMITS.kanjiRatio) {
          add({
            rule: "kanji-dense",
            severity: "tip",
            title: `漢字の多い文があります（漢字 ${Math.round((kanji / letters.length) * 100)}%）`,
            detail: "漢字が続くと読みにくく感じる人がいます。ひらがなにできる言葉（「出来る」→「できる」など）や、言い換えを考えてみてください。",
            excerpt: s.length > 60 ? s.slice(0, 60) + "…" : s,
            target: block,
          });
        }
      }
    }

    for (const ch of t) {
      if (KANJI.test(ch) && kanjiGrade(ch) > 7 && !nonJouyou.has(ch)) nonJouyou.set(ch, block);
    }
    const special = t.match(SPECIAL);
    if (special) {
      add({
        rule: "special-char",
        severity: "tip",
        title: `読み上げで読まれ方が変わる文字があります（${special[0]}）`,
        detail: "丸数字・単位記号・ローマ数字などは、読み上げソフトや端末によって読まれ方が違ったり、読まれなかったりします。「1.」「(株)」「ミリ」のように書くと確実です。",
        excerpt: around(t, special.index ?? 0),
        target: block,
      });
    }
    const wide = t.match(FULLWIDTH_ALNUM);
    if (wide) {
      add({
        rule: "fullwidth-alnum",
        severity: "tip",
        title: `全角の英字があります（${wide[0]}）`,
        detail: "読み上げソフトによっては、全角の英字を1文字ずつ読んだり、単語として読めなかったりします。半角で書くと確実です。",
        excerpt: around(t, wide.index ?? 0),
        target: block,
      });
    }
    const emoji = t.match(EMOJI);
    if (emoji && emoji.length >= 4) {
      add({
        rule: "emoji",
        severity: "tip",
        title: `絵文字の多い段落があります（${emoji.length} 個）`,
        detail: "読み上げでは絵文字が1つずつ「にっこり笑った顔」のように読まれ、本文が聞き取りにくくなります。気持ちを伝える絵文字は、ここぞというところに絞ってみてください。",
        excerpt: t.slice(0, 40),
        target: block,
      });
    }
    const spaces = t.match(LAYOUT_SPACES);
    if (spaces) {
      add({
        rule: "layout-space",
        severity: "tip",
        title: "空白で位置をそろえているところがあります",
        detail: "空白で文字の位置をそろえると、文字を大きくしたときやスマートフォンで崩れます。表や箇条書きを使ってください。",
        excerpt: around(t, spaces.index ?? 0),
        target: block,
      });
    }
  }
  flushBullets();
  if (nonJouyou.size) {
    const list = [...nonJouyou.keys()];
    add({
      rule: "non-jouyou",
      severity: "tip",
      title: `常用漢字ではない漢字が ${list.length} 字あります`,
      detail: `読めない人もいます。ルビ（ふりがな）を付けるか、かなで書くことも考えてみてください：${list.slice(0, 30).join("・")}${list.length > 30 ? "…" : ""}`,
      target: nonJouyou.get(list[0]!),
    });
  }

  // ---- 表 ----
  for (const table of root.querySelectorAll("table")) {
    if (!table.querySelector("th")) {
      add({
        rule: "table-header",
        severity: "should",
        title: "見出しのない表があります",
        detail: "読み上げでは、どのセルが何の値かがわからなくなります。1行目（または1列目）を見出しのセルにしてください。",
        target: table,
      });
    }
  }

  // ---- 色だけの強調 ----
  const colored = root.querySelector("[data-color]");
  if (colored) {
    add({
      rule: "color-only",
      severity: "tip",
      title: "文字の色を変えているところがあります",
      detail: "色の見分けにくい人や、読み上げを使う人には、色だけの強調は伝わりません。大事なところは太字や言葉でも伝えてください。",
      excerpt: (colored.textContent ?? "").trim().slice(0, 40),
      target: colored,
    });
  }

  // ---- 数字 ----
  const sentences = blocks.flatMap((b) =>
    /^H[1-6]$|^PRE$/.test(b.tagName)
      ? []
      : splitSentences((b.textContent ?? "").trim(), Infinity).map((sp) => sp.end - sp.start),
  );
  const letters = Array.from(text.replace(/[\s\p{P}\p{S}0-9０-９a-zA-Z]/gu, ""));
  const stats: Stats = {
    chars,
    sentences: sentences.length,
    avgSentence: sentences.length ? Math.round(sentences.reduce((a, b) => a + b, 0) / sentences.length) : 0,
    longestSentence: sentences.length ? Math.max(...sentences) : 0,
    kanjiRatio: letters.length ? letters.filter((c) => KANJI.test(c)).length / letters.length : 0,
    minutes: readingMinutes(chars),
    headings: headings.length,
    images: images.length,
    links: links.length,
  };
  const order: Severity[] = ["must", "should", "tip"];
  findings.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
  return { findings, stats };
}

/** 中に段落を持たない段落（いちばん内側のまとまり）だけを、出てくる順に */
function leafBlocks(root: Element): Element[] {
  const all = Array.from(root.querySelectorAll(BLOCKS));
  const leaves = all.filter((b) => !b.querySelector(BLOCKS));
  // ブロックに入っていない地の文（<br> で区切っただけの原稿など）
  if (!leaves.length && (root.textContent ?? "").trim()) return [root];
  return leaves;
}

function textOf(root: Element): string {
  return Array.from(leafBlocks(root), (b) => b.textContent ?? "").join("\n");
}

function around(t: string, i: number): string {
  const start = Math.max(0, i - 15);
  return (start ? "…" : "") + t.slice(start, i + 15) + (i + 15 < t.length ? "…" : "");
}
