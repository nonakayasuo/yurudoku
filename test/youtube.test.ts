import { describe, expect, test } from "bun:test";
import { cueIndexAt, cuesFrom, formatTime, groupParagraphs, isYouTubeWatch, parseJson3 } from "../src/lib/youtube";

// json3 形式の構造だけをまねた架空の字幕
const JSON3 = {
  wireMagic: "pb3",
  events: [
    { tStartMs: 0, dDurationMs: 100000, id: 1, wpWinPosId: 1, wsWinStyleId: 1 },
    { tStartMs: 500, dDurationMs: 2000, wWinId: 1, segs: [{ utf8: "こんにちは" }, { utf8: "、", tOffsetMs: 600 }] },
    { tStartMs: 2500, dDurationMs: 10, wWinId: 1, aAppend: 1, segs: [{ utf8: "\n" }] },
    { tStartMs: 2600, dDurationMs: 2000, wWinId: 1, segs: [{ utf8: "今日は\n字幕の" }, { utf8: " 話です。" }] },
    { tStartMs: 9000, dDurationMs: 1500, segs: [{ utf8: "[音楽]" }] },
    { tStartMs: 11000, dDurationMs: 2000, segs: [{ utf8: "Hello\nworld" }] },
  ],
};

describe("parseJson3", () => {
  test("行に分け、改行だけの行や窓の定義は飛ばす", () => {
    expect(parseJson3(JSON3)).toEqual([
      { start: 500, end: 2500, text: "こんにちは、" },
      { start: 2600, end: 4600, text: "今日は字幕の話です。" },
      { start: 9000, end: 10500, text: "[音楽]" },
      { start: 11000, end: 13000, text: "Hello world" },
    ]);
  });
  test("壊れたデータでも落ちない", () => {
    expect(parseJson3(null)).toEqual([]);
    expect(parseJson3({ events: [{ segs: "x" }] })).toEqual([]);
  });
});

test("groupParagraphs は間が空いたところで段落を分ける", () => {
  const cues = parseJson3(JSON3);
  expect(groupParagraphs(cues)).toEqual([[0, 1], [2, 3]]);
});

test("groupParagraphs は文が終わって長くなったところでも分ける", () => {
  const cues = Array.from({ length: 6 }, (_, i) => ({ start: i * 1000, end: i * 1000 + 900, text: "あ".repeat(29) + "。" }));
  expect(groupParagraphs(cues, { soft: 80 })).toEqual([[0, 1, 2], [3, 4, 5]]);
});

test("cueIndexAt は始まりがその時刻以前の最後の行", () => {
  const cues = parseJson3(JSON3);
  expect([0, 500, 2599, 2600, 9500, 999999].map((t) => cueIndexAt(cues, t))).toEqual([-1, 0, 0, 1, 2, 3]);
});

test("formatTime", () => {
  expect([0, 61_000, 3_725_000].map(formatTime)).toEqual(["0:00", "1:01", "1:02:05"]);
});

test("isYouTubeWatch", () => {
  expect(isYouTubeWatch({ hostname: "www.youtube.com", pathname: "/watch" })).toBe(true);
  expect(isYouTubeWatch({ hostname: "m.youtube.com", pathname: "/watch" })).toBe(true);
  expect(isYouTubeWatch({ hostname: "www.youtube.com", pathname: "/" })).toBe(false);
  expect(isYouTubeWatch({ hostname: "notyoutube.com", pathname: "/watch" })).toBe(false);
  // ライブ配信の URL
  expect(isYouTubeWatch({ hostname: "www.youtube.com", pathname: "/live/NxwUqBvgkyA" })).toBe(true);
  expect(isYouTubeWatch({ hostname: "www.youtube.com", pathname: "/@ABCNews/live" })).toBe(true);
  expect(isYouTubeWatch({ hostname: "www.youtube.com", pathname: "/weathernews/live" })).toBe(true);
  expect(isYouTubeWatch({ hostname: "www.youtube.com", pathname: "/channel/UC123/live" })).toBe(true);
  expect(isYouTubeWatch({ hostname: "www.youtube.com", pathname: "/@ABCNews/videos" })).toBe(false);
  // ショート
  expect(isYouTubeWatch({ hostname: "www.youtube.com", pathname: "/shorts/rQhIms30364" })).toBe(true);
  expect(isYouTubeWatch({ hostname: "www.youtube.com", pathname: "/shorts/" })).toBe(false);
});

test("cuesFrom は理由つきで失敗を伝える", () => {
  const base = { tracks: [], lang: "ja", url: "u", videoId: "v" };
  expect(cuesFrom({ ...base, body: JSON.stringify(JSON3) })).toHaveLength(4);
  expect(cuesFrom({ ...base, body: "" })).toEqual([]);
  expect(() => cuesFrom({ ...base, error: "だめ" })).toThrow("だめ");
  expect(() => cuesFrom({ ...base, body: "<html>" })).toThrow("形式が想定と違います");
});
