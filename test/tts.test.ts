import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Speaker } from "../src/lib/tts";

// speechSynthesis の代わり。speak された文を記録し、end() で読み終わったことにする
class FakeSynth {
  spoken: { text: string; at: number; u: SpeechSynthesisUtterance }[] = [];
  speak(u: SpeechSynthesisUtterance) {
    this.spoken.push({ text: u.text, at: Date.now(), u });
  }
  cancel() {}
  getVoices() {
    return [];
  }
  end() {
    const last = this.spoken.at(-1)!;
    last.u.onend?.(new Event("end") as SpeechSynthesisEvent);
  }
}

let synth: FakeSynth;
const saved = { s: globalThis.speechSynthesis, u: globalThis.SpeechSynthesisUtterance };

beforeEach(() => {
  synth = new FakeSynth();
  (globalThis as any).speechSynthesis = synth;
  (globalThis as any).SpeechSynthesisUtterance = class {
    lang = "";
    rate = 1;
    voice = null;
    onend: ((e: Event) => void) | null = null;
    onerror: ((e: Event) => void) | null = null;
    constructor(public text: string) {}
  };
});
afterEach(() => {
  (globalThis as any).speechSynthesis = saved.s;
  (globalThis as any).SpeechSynthesisUtterance = saved.u;
});

describe("Speaker", () => {
  test("1文ずつ読み、間のある文は待ってから読む", async () => {
    const seen: number[] = [];
    const sp = new Speaker(
      [{ text: "一" }, { text: "二", pause: 50 }, { text: "三" }],
      { onItem: (i) => seen.push(i), onState: () => {} },
    );
    sp.play();
    expect(synth.spoken.map((s) => s.text)).toEqual(["一"]);
    synth.end();
    expect(synth.spoken.length).toBe(1); // まだ間の途中
    await Bun.sleep(80);
    expect(synth.spoken.map((s) => s.text)).toEqual(["一", "二"]);
    synth.end();
    expect(synth.spoken.map((s) => s.text)).toEqual(["一", "二", "三"]);
    expect(seen).toEqual([0, 1, 2]);
  });

  test("間の途中で一時停止したら、次の文を読まない", async () => {
    const sp = new Speaker([{ text: "一" }, { text: "二", pause: 30 }], { onItem: () => {}, onState: () => {} });
    sp.play();
    synth.end();
    sp.pause();
    await Bun.sleep(60);
    expect(synth.spoken.map((s) => s.text)).toEqual(["一"]);
    expect(sp.state).toBe("paused");
  });

  test("最後まで読んだら idle に戻り、位置は先頭", () => {
    const states: string[] = [];
    const sp = new Speaker([{ text: "一" }], { onItem: () => {}, onState: (s) => states.push(s) });
    sp.play();
    synth.end();
    expect(states).toEqual(["playing", "idle"]);
    expect(sp.index).toBe(0);
  });
});
