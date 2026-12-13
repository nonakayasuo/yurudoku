import { expect, test } from "bun:test";
import { continues, LiveCaptionTracker, visibleLines } from "../src/lib/youtube-live";

test("continues：語が足された・少し直された行は続いているとみなす", () => {
  expect(continues("今日は", "今日はライブで")).toBe(true);
  expect(continues("今日はライブで字幕の", "今日はライブで")).toBe(true);
  expect(continues("今日はライブで字幕のテスト", "今日はライブで字幕をテスト")).toBe(true);
  expect(continues("今日は", "明日は")).toBe(false);
  expect(continues("", "明日は")).toBe(false);
});

test("LiveCaptionTracker：流れて消えた行だけを確定させる", () => {
  const t = new LiveCaptionTracker();
  expect(t.update(["今日は"])).toEqual([]);
  expect(t.update(["今日はライブで"])).toEqual([]);
  expect(t.update(["今日はライブで字幕の", "テストを"])).toEqual([]);
  // 1行目が流れて消えた
  expect(t.update(["テストをしています", "見てください"])).toEqual(["今日はライブで字幕の"]);
  // 字幕が消えた → 見えていた行はすべて確定
  expect(t.update([])).toEqual(["テストをしています", "見てください"]);
  // まったく別の字幕に変わった → 前の行は確定
  expect(t.update(["こんにちは"])).toEqual([]);
  expect(t.update(["さようなら"])).toEqual(["こんにちは"]);
  expect(t.flush()).toEqual(["さようなら"]);
});

test("LiveCaptionTracker：日本語の間の空白や改行を整える", () => {
  const t = new LiveCaptionTracker();
  t.update(["字幕 の\nテスト"]);
  expect(t.update([])).toEqual(["字幕のテスト"]);
});

test("visibleLines：字幕をオンにした直後の案内の窓は読まない", () => {
  document.documentElement.lang = "ja-JP";
  document.body.innerHTML = `
    <div class="ytp-caption-window-container">
      <div class="caption-window ytp-caption-window-top" lang="ja"><span class="captions-text">
        <span class="caption-visual-line"><span class="ytp-caption-segment">英語</span></span>
        <span class="caption-visual-line"><span class="ytp-caption-segment"> をクリックして設定</span></span></span></div>
      <div class="caption-window" lang="en"><span class="captions-text">
        <span class="caption-visual-line"><span class="ytp-caption-segment">to do that. - And the real</span></span>
        <span class="caption-visual-line"><span class="ytp-caption-segment">housewives</span></span></span></div>
    </div>`;
  expect(visibleLines()).toEqual(["to do that. - And the real", "housewives"]);
  document.body.innerHTML = "";
});
