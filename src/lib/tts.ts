export type SpeakerState = "idle" | "playing" | "paused";

export interface SpeakerOptions {
  /** 読み始めた文の番号 */
  onItem: (index: number) => void;
  onState: (state: SpeakerState) => void;
}

export function ttsSupported(): boolean {
  return typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";
}

export function japaneseVoices(): SpeechSynthesisVoice[] {
  if (!ttsSupported()) return [];
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("ja"));
}

/**
 * 1文ずつ読み上げる。
 * 長い文章を一度に渡すと Chrome で途中で止まることがあるので、文ごとに発話を分ける。
 * 一時停止は speechSynthesis.pause() が環境によって不安定なため、止めて同じ文から読み直す方式にする。
 */
export class Speaker {
  index = 0;
  state: SpeakerState = "idle";
  rate = 1;
  voiceURI = "";
  /** 止めたあとに古い発話の onend が来ても無視するための番号 */
  private token = 0;

  constructor(
    private texts: string[],
    private opts: SpeakerOptions,
  ) {}

  play(from = this.index): void {
    if (!this.texts.length) return;
    this.index = Math.min(Math.max(0, from), this.texts.length - 1);
    this.cancel();
    this.setState("playing");
    this.speakCurrent();
  }

  pause(): void {
    if (this.state !== "playing") return;
    this.cancel();
    this.setState("paused");
  }

  stop(): void {
    this.cancel();
    this.index = 0;
    this.setState("idle");
  }

  /** 文の位置を移す。読み上げ中ならそこから読み直す */
  seek(index: number): void {
    if (this.state === "playing") this.play(index);
    else this.index = Math.min(Math.max(0, index), Math.max(0, this.texts.length - 1));
  }

  setRate(rate: number): void {
    this.rate = rate;
    if (this.state === "playing") this.play(this.index);
  }

  setVoice(voiceURI: string): void {
    this.voiceURI = voiceURI;
    if (this.state === "playing") this.play(this.index);
  }

  private speakCurrent(): void {
    const token = this.token;
    const text = this.texts[this.index];
    if (text === undefined) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "ja-JP";
    u.rate = this.rate;
    const voice = speechSynthesis.getVoices().find((v) => v.voiceURI === this.voiceURI);
    if (voice) u.voice = voice;
    const next = () => {
      if (token !== this.token || this.state !== "playing") return;
      if (this.index + 1 < this.texts.length) {
        this.index++;
        this.speakCurrent();
      } else {
        this.index = 0;
        this.setState("idle");
      }
    };
    u.onend = next;
    u.onerror = (e) => {
      // cancel() による中断はエラー扱いしない
      if (e.error === "interrupted" || e.error === "canceled") return;
      next();
    };
    this.opts.onItem(this.index);
    speechSynthesis.speak(u);
  }

  private cancel(): void {
    this.token++;
    if (ttsSupported()) speechSynthesis.cancel();
  }

  private setState(state: SpeakerState): void {
    this.state = state;
    this.opts.onState(state);
  }
}
