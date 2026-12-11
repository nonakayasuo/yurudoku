import { describe, expect, test } from "bun:test";
import { readingMinutes, speakable, splitSentences } from "../src/lib/sentences";

const parts = (text: string, max?: number) => splitSentences(text, max).map((s) => text.slice(s.start, s.end));

describe("splitSentences", () => {
  test("句点・感嘆符・疑問符で切る", () => {
    expect(parts("今日は晴れ。明日は雨！本当に？")).toEqual(["今日は晴れ。", "明日は雨！", "本当に？"]);
  });

  test("閉じかっこまでを同じ文に含める", () => {
    expect(parts("彼は「行きます。」と言った。次の文。")).toEqual(["彼は「行きます。」", "と言った。", "次の文。"]);
    expect(parts("「本当ですか？」そうです。")).toEqual(["「本当ですか？」", "そうです。"]);
  });

  test("改行で切り、前後の空白を除く", () => {
    expect(parts("  一行目\n二行目。 ")).toEqual(["一行目", "二行目。"]);
  });

  test("英語のピリオドで切るが小数では切らない", () => {
    expect(parts("Version 3.5 is out. Try it")).toEqual(["Version 3.5 is out.", "Try it"]);
  });

  test("「！！」「……」のような連続はまとめる", () => {
    expect(parts("すごい！！やった……ね")).toEqual(["すごい！！", "やった……", "ね"]);
  });

  test("句点のない長い文は読点で分ける", () => {
    const text = `${"あ".repeat(60)}、${"い".repeat(60)}、${"う".repeat(60)}`;
    const out = parts(text, 100);
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((p) => p.length <= 100)).toBe(true);
    expect(out.join("")).toBe(text);
  });

  test("空文字列", () => {
    expect(splitSentences("")).toEqual([]);
  });
});

test("speakable は URL を読ませない", () => {
  expect(speakable("詳しくは https://example.com/a?b=c を見て")).toBe("詳しくは （リンク） を見て");
});

test("readingMinutes は最低1分", () => {
  expect(readingMinutes(0)).toBe(1);
  expect(readingMinutes(1200)).toBe(3);
});
