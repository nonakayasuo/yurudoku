import { beforeAll, describe, expect, test } from "bun:test";
import { TokenizerBuilder } from "@patdx/kuromoji";
import NodeDictionaryLoader from "@patdx/kuromoji/node";
import { kanjiGrade, KANJI_BY_GRADE } from "../src/lib/kanji-grades";
import { alignReading, applyRuby, needsRuby, rubySegments, toHiragana, type Tokenize } from "../src/lib/ruby";

describe("kanjiGrade", () => {
  test("2020年度からの学年別漢字配当表（1026字）", () => {
    const counts = [1, 2, 3, 4, 5, 6].map((g) => [...KANJI_BY_GRADE[g]!].length);
    expect(counts).toEqual([80, 160, 200, 202, 193, 191]);
    expect([...KANJI_BY_GRADE[7]!].length).toBe(1110);
  });
  test("都道府県の漢字は4年生", () => {
    expect(["岡", "茨", "媛", "阜", "栃", "埼", "潟", "梨", "奈", "鹿"].map(kanjiGrade)).toEqual(Array(10).fill(4));
  });
  test("一・憂・鬱", () => {
    expect([kanjiGrade("一"), kanjiGrade("憂"), kanjiGrade("鬱"), kanjiGrade("凛")]).toEqual([1, 7, 7, 8]);
  });
});

test("toHiragana", () => {
  expect(toHiragana("カンジヲヨム")).toBe("かんじをよむ");
});

describe("alignReading", () => {
  test("送り仮名には振らない", () => {
    expect(alignReading("読む", "ヨム")).toEqual([{ text: "読", ruby: "よ" }, { text: "む" }]);
    expect(alignReading("引き出し", "ヒキダシ")).toEqual([
      { text: "引", ruby: "ひ" },
      { text: "き" },
      { text: "出", ruby: "だ" },
      { text: "し" },
    ]);
  });
  test("熟字訓は語全体に振る", () => {
    expect(alignReading("今日", "キョウ")).toEqual([{ text: "今日", ruby: "きょう" }]);
  });
  test("漢字がない語や読みのない語には振らない", () => {
    expect(alignReading("ニュース", "ニュース")).toEqual([{ text: "ニュース" }]);
    expect(alignReading("鬱", undefined)).toEqual([{ text: "鬱" }]);
  });
  test("読みが合わない混ぜ書きの語は振らない", () => {
    expect(alignReading("取り", "ゼンゼンチガウ")).toEqual([{ text: "取り" }]);
  });
});

describe("needsRuby", () => {
  test("段階より上の学年の漢字が1字でもあれば振る", () => {
    expect(needsRuby("学校", 0)).toBe(true);
    expect(needsRuby("学校", 1)).toBe(false); // 学(1) 校(1)
    expect(needsRuby("学習", 1)).toBe(true); // 習(3)
    expect(needsRuby("学習", 3)).toBe(false);
    expect(needsRuby("憂鬱", 6)).toBe(true);
    expect(needsRuby("憂鬱", 7)).toBe(false);
    expect(needsRuby("人々", 1)).toBe(false);
    expect(needsRuby("学校", -1)).toBe(false);
  });
});

test("rubySegments は振らない部分をつなげる", () => {
  const tokens = [
    { surface: "学校", reading: "ガッコウ" },
    { surface: "で", reading: "デ" },
    { surface: "練習", reading: "レンシュウ" },
  ];
  expect(rubySegments(tokens, 1)).toEqual([
    { text: "学校で" },
    { text: "練習", ruby: "れんしゅう", word: "練習", wordReading: "れんしゅう" },
  ]);
});

describe("applyRuby", () => {
  const fake: Tokenize = (text) =>
    text === "漢字を読む"
      ? [
          { surface: "漢字", reading: "カンジ" },
          { surface: "を", reading: "ヲ" },
          { surface: "読む", reading: "ヨム" },
        ]
      : [{ surface: text }];

  test("<ruby> を作り、<rt> と <rp> は読み上げソフトから隠す", () => {
    const div = document.createElement("div");
    div.innerHTML = "<p>漢字を読む</p><pre>漢字を読む</pre>";
    expect(applyRuby(div, fake, 0)).toBe(1);
    expect(div.innerHTML).toBe(
      '<p><ruby data-word="漢字" data-reading="かんじ">漢字<rp aria-hidden="true">（</rp><rt aria-hidden="true">かんじ</rt><rp aria-hidden="true">）</rp></ruby>を<ruby data-word="読む" data-reading="よむ">読<rp aria-hidden="true">（</rp><rt aria-hidden="true">よ</rt><rp aria-hidden="true">）</rp></ruby>む</p><pre>漢字を読む</pre>',
    );
  });

  test("すでにルビがある所と data-no-ruby の中は触らない", () => {
    const div = document.createElement("div");
    div.innerHTML = '<p><ruby>漢字<rt>かんじ</rt></ruby></p><p data-no-ruby>漢字を読む</p>';
    expect(applyRuby(div, fake, 0)).toBe(0);
  });
});

describe("実際の辞書（kuromoji + IPADIC）", () => {
  let tokenize: Tokenize;
  beforeAll(async () => {
    const t = await new TokenizerBuilder({
      loader: new NodeDictionaryLoader({ dic_path: "node_modules/@patdx/kuromoji/dict/" } as never),
    }).build();
    tokenize = (text) => t.tokenize(text).map((x) => ({ surface: x.surface_form, reading: x.reading }));
  });

  test("ふつうの文に読みを振れる", () => {
    const segs = rubySegments(tokenize("今日は図書館で本を借りました。"), 0);
    const ruby = segs.filter((s) => s.ruby).map((s) => `${s.text}(${s.ruby})`);
    expect(ruby).toEqual(["今日(きょう)", "図書館(としょかん)", "本(ほん)", "借(か)"]);
  });

  test("小学2年からの段階では1年の漢字（本）に振らない", () => {
    const segs = rubySegments(tokenize("今日は図書館で本を借りました。"), 1);
    expect(segs.filter((s) => s.ruby).map((s) => s.text)).toEqual(["今日", "図書館", "借"]);
  });
});
