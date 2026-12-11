import { expect, test } from "bun:test";
import { activeIndex, groupLyrics, isSpotify, parseRgb } from "../src/lib/spotify";

test("groupLyrics は空行と♪で段落を分け、元の番号を覚える", () => {
  const r = groupLyrics(["一行目", "二行目", "", "三行目", "♪", "  四行目  ", "♪"]);
  expect(r.lines).toEqual(["一行目", "二行目", "三行目", "四行目"]);
  expect(r.orig).toEqual([0, 1, 3, 5]);
  expect(r.paras).toEqual([[0, 1], [2], [3]]);
});

test("groupLyrics は長い段落を 8 行で切る", () => {
  const r = groupLyrics(Array.from({ length: 10 }, (_, i) => `行${i}`));
  expect(r.paras.map((p) => p.length)).toEqual([8, 2]);
});

test("parseRgb", () => {
  expect(parseRgb("rgba(255, 255, 255, 1)")).toEqual([255, 255, 255]);
  expect(parseRgb(" rgb(145 214 255)")).toEqual([145, 214, 255]);
  expect(parseRgb("")).toBeNull();
});

const W = "rgb(255, 255, 255)";
const B = "rgb(145, 214, 255)";
test("activeIndex：歌い終えた行も同じ色なら、その色の最後の行", () => {
  expect(activeIndex([W, W, W, B, B], "rgba(255, 255, 255, 1)", "rgba(255, 255, 255, 1)")).toBe(2);
});
test("activeIndex：歌い終えた行の色が違えば、その色の最初の行", () => {
  expect(activeIndex([B, W, B, B], "rgba(255, 255, 255, 1)", "rgba(100, 100, 100, 1)")).toBe(1);
});
test("activeIndex：まだ始まっていなければ -1", () => {
  expect(activeIndex([B, B], "rgba(255, 255, 255, 1)", "rgba(255, 255, 255, 1)")).toBe(-1);
  expect(activeIndex([B, B], "", "")).toBe(-1);
});

test("isSpotify", () => {
  expect(isSpotify({ hostname: "open.spotify.com" })).toBe(true);
  expect(isSpotify({ hostname: "spotify.com" })).toBe(false);
});
