import { expect, test } from "bun:test";
import { cleanTranscript, SAMPLE_RATE, Segmenter } from "../src/asr/segmenter";
import { isShortVideoSite, parseAudioTrack } from "../src/lib/audio-captions";

/** 話している音（大きめの正弦波）と無音をつないだ音声 */
function audio(parts: [kind: "talk" | "quiet", seconds: number][]): Float32Array {
  const out: number[] = [];
  for (const [kind, sec] of parts) {
    for (let i = 0; i < sec * SAMPLE_RATE; i++) out.push(kind === "talk" ? 0.2 * Math.sin(i / 5) : 0.0005 * Math.sin(i));
  }
  return Float32Array.from(out);
}
function run(a: Float32Array, step = 1600) {
  const s = new Segmenter();
  const segs = [];
  for (let i = 0; i < a.length; i += step) segs.push(...s.push(a.subarray(i, i + step)));
  segs.push(...s.flush());
  return segs.map((x) => ({ start: +x.start.toFixed(2), len: +(x.audio.length / SAMPLE_RATE).toFixed(2) }));
}

test("無音で区切る", () => {
  const segs = run(audio([["quiet", 1], ["talk", 2], ["quiet", 1], ["talk", 3], ["quiet", 1]]));
  expect(segs.length).toBe(2);
  // 話し始めの少し前（0.3 秒）から
  expect(segs[0]!.start).toBeGreaterThan(0.6);
  expect(segs[0]!.start).toBeLessThan(1);
  expect(segs[1]!.start).toBeGreaterThan(3);
});

test("無音がなければ 8 秒で切る", () => {
  const segs = run(audio([["talk", 20]]));
  expect(segs.length).toBeGreaterThanOrEqual(3);
  for (const s of segs) expect(s.len).toBeLessThanOrEqual(8.01);
});

test("無音だけなら何も出さない・端数の長さでも崩れない", () => {
  expect(run(audio([["quiet", 5]]))).toEqual([]);
  expect(run(audio([["quiet", 0.5], ["talk", 1.5], ["quiet", 1]]), 1234).length).toBe(1);
});

test("認識結果の整え：決まり文句・くり返し・同じ文", () => {
  expect(cleanTranscript("ご視聴ありがとうございました")).toBe("");
  expect(cleanTranscript("Thank you for watching.")).toBe("");
  expect(cleanTranscript("♪")).toBe("");
  expect(cleanTranscript("はいはいはいはいはいはい")).toBe("はい");
  expect(cleanTranscript("今日は晴れです。", "今日は晴れです。")).toBe("");
  expect(cleanTranscript("  今日は  晴れです。 ")).toBe("今日は 晴れです。");
});

test("言語と精度の組み合わせ・対象のサイト", () => {
  expect(parseAudioTrack("japanese:small")).toEqual({ language: "japanese", model: "small" });
  expect(parseAudioTrack("ja")).toBeNull();
  expect(parseAudioTrack(null)).toBeNull();
  expect(isShortVideoSite({ hostname: "www.tiktok.com" })).toBe(true);
  expect(isShortVideoSite({ hostname: "www.instagram.com" })).toBe(true);
  expect(isShortVideoSite({ hostname: "nottiktok.com" })).toBe(false);
});
