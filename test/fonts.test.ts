import { expect, test } from "bun:test";
import { codePoints, hitsRange } from "../src/lib/fonts";

test("codePoints は重複を除いて昇順に並べる（サロゲートペアも1文字）", () => {
  expect(codePoints("あいあ𠮷A")).toEqual([0x41, 0x3042, 0x3044, 0x20bb7]);
});

test("hitsRange は範囲に入る文字があるかを二分探索で調べる", () => {
  const cps = codePoints("あいう");
  expect(hitsRange(cps, [0x3040, 0x3043])).toBe(true);
  expect(hitsRange(cps, [0x3045, 0x3045])).toBe(false);
  expect(hitsRange(cps, [0x4e00, 0x9fff])).toBe(false);
  expect(hitsRange([], [0, 10])).toBe(false);
});
