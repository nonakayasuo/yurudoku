import { expect, test } from "bun:test";
import { applyRuby, type Tokenize } from "../src/lib/ruby";
import { collectWords, normalizeReading, withOverrides } from "../src/lib/ruby-overrides";

// 辞書の代わりの簡単な形態素解析（1語ずつ決め打ち）
const DICT: Record<string, string> = { 飯田: "イイダ", 一: "イチ", 史: "シ", が: "", 書い: "カイ", た: "", 本: "ホン" };
const fake: Tokenize = (text) => {
  const out = [];
  let rest = text;
  while (rest) {
    const word = Object.keys(DICT).sort((a, b) => b.length - a.length).find((w) => rest.startsWith(w)) ?? rest[0]!;
    out.push({ surface: word, reading: DICT[word] || undefined });
    rest = rest.slice(word.length);
  }
  return out;
};

test("normalizeReading：カタカナはひらがなに、使えない文字は null", () => {
  expect(normalizeReading("カズフミ")).toBe("かずふみ");
  expect(normalizeReading(" いい だ ")).toBe("いいだ");
  expect(normalizeReading("")).toBe("");
  expect(normalizeReading("abc")).toBeNull();
  expect(normalizeReading("漢字")).toBeNull();
});

test("withOverrides：直した語を先に切り出し、その読みを使う", () => {
  const t = withOverrides(fake, { 一史: "かずふみ" });
  expect(t("飯田一史が書いた本")).toEqual([
    { surface: "飯田", reading: "イイダ" },
    { surface: "一史", reading: "かずふみ", fixed: true },
    { surface: "が", reading: undefined },
    { surface: "書い", reading: "カイ" },
    { surface: "た", reading: undefined },
    { surface: "本", reading: "ホン" },
  ]);
});

test("withOverrides：空の読みはルビを付けない", () => {
  const t = withOverrides(fake, { 本: "" });
  expect(t("本")).toEqual([{ surface: "本", reading: undefined, fixed: true }]);
});

test("applyRuby と collectWords：語ごとの読みを覚え、直した語には印を付ける", () => {
  const p = document.createElement("p");
  p.textContent = "飯田一史が書いた本";
  applyRuby(p, withOverrides(fake, { 一史: "かずふみ" }), 0);
  expect(p.querySelectorAll("ruby")).toHaveLength(4);
  expect(collectWords(p)).toEqual([
    { word: "飯田", reading: "いいだ", fixed: false },
    { word: "一史", reading: "かずふみ", fixed: true },
    { word: "書い", reading: "かい", fixed: false },
    { word: "本", reading: "ほん", fixed: false },
  ]);
});

test("直した読みが送り仮名と合わないときは、語全体に振る", () => {
  const p = document.createElement("p");
  p.textContent = "書い";
  applyRuby(p, withOverrides(fake, { 書い: "てすと" }), 0);
  expect(p.querySelector("ruby")?.firstChild?.textContent).toBe("書い");
  expect(p.querySelector("rt")?.textContent).toBe("てすと");
});
