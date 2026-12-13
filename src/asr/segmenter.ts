/**
 * 流れてくる音声（16kHz・モノラル）を、話の切れ目で区切る。
 *
 * 30ms ごとの音の大きさ（RMS）を見て、話している区間のあとに 0.6 秒の無音が来たら、そこまでを1つの区切りにする。
 * BGM などで無音が来ないときは、8 秒たったところでいちばん静かな所で切る。
 * 小さすぎる音だけの区切りは出さない（無音を Whisper に渡すと「ご視聴ありがとうございました」のような文を作ってしまう）。
 */
export const SAMPLE_RATE = 16000;
const FRAME = 480; // 30ms

export interface SegmenterOptions {
  /** 区切りのあとの無音の長さ（秒） */
  silence?: number;
  /** 1つの区切りの最長（秒） */
  maxLength?: number;
  /** これより短い区切りは出さない（秒） */
  minLength?: number;
}

export interface Segment {
  audio: Float32Array;
  /** 取り込みを始めてからの、区切りの始まり（秒） */
  start: number;
}

export function rms(a: Float32Array, from = 0, to = a.length): number {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i]! * a[i]!;
  return Math.sqrt(s / Math.max(1, to - from));
}

export class Segmenter {
  private buf: number[] = [];
  private frames: number[] = []; // 区切りの中の、フレームごとの RMS
  private pending = new Float32Array(0); // フレームに満たない端数
  private offset = 0; // いまの区切りの始まり（サンプル数）
  private total = 0;
  private speech = 0; // 話しているフレームの数
  private quiet = 0; // 続いている無音のフレームの数
  private floor = 0.003; // 周りの雑音の大きさ（ゆっくり追いかける）
  private readonly silenceFrames: number;
  private readonly maxSamples: number;
  private readonly minSamples: number;

  constructor(opts: SegmenterOptions = {}) {
    this.silenceFrames = Math.round(((opts.silence ?? 0.6) * SAMPLE_RATE) / FRAME);
    this.maxSamples = Math.round((opts.maxLength ?? 8) * SAMPLE_RATE);
    this.minSamples = Math.round((opts.minLength ?? 0.4) * SAMPLE_RATE);
  }

  /** 音声を足す。区切りができたら返す */
  push(chunk: Float32Array): Segment[] {
    const out: Segment[] = [];
    let data = chunk;
    if (this.pending.length) {
      data = new Float32Array(this.pending.length + chunk.length);
      data.set(this.pending);
      data.set(chunk, this.pending.length);
    }
    let i = 0;
    for (; i + FRAME <= data.length; i += FRAME) {
      const frame = data.subarray(i, i + FRAME);
      const level = rms(frame);
      const talking = level > Math.max(0.01, this.floor * 3);
      if (!talking) this.floor = this.floor * 0.95 + level * 0.05;
      for (let k = 0; k < frame.length; k++) this.buf.push(frame[k]!);
      this.frames.push(level);
      this.total += FRAME;
      if (talking) {
        this.speech++;
        this.quiet = 0;
      } else {
        this.quiet++;
      }
      // 話し始める前の無音は、0.3 秒だけ残して捨てる
      if (!this.speech && this.frames.length > 10) {
        this.buf.splice(0, FRAME);
        this.frames.shift();
        this.offset += FRAME;
        continue;
      }
      if (this.speech && this.quiet >= this.silenceFrames) {
        out.push(...this.cut(this.buf.length));
      } else if (this.buf.length >= this.maxSamples) {
        out.push(...this.cut(this.quietestCut()));
      }
    }
    this.pending = data.slice(i);
    return out;
  }

  /** 残りを全部出す（止めたとき） */
  flush(): Segment[] {
    return this.speech ? this.cut(this.buf.length) : [];
  }

  /** 後ろ半分のうち、いちばん静かなフレームの終わりで切る */
  private quietestCut(): number {
    const n = this.frames.length;
    let best = n - 1;
    for (let f = Math.floor(n / 2); f < n; f++) if (this.frames[f]! < this.frames[best]!) best = f;
    return (best + 1) * FRAME;
  }

  private cut(samples: number): Segment[] {
    const audio = Float32Array.from(this.buf.slice(0, samples));
    const loud = this.frames.slice(0, samples / FRAME).filter((l) => l > Math.max(0.01, this.floor * 3)).length;
    const seg: Segment = { audio, start: this.offset / SAMPLE_RATE };
    this.buf.splice(0, samples);
    this.frames.splice(0, samples / FRAME);
    this.offset += samples;
    this.speech = this.frames.filter((l) => l > Math.max(0.01, this.floor * 3)).length;
    this.quiet = 0;
    // 話している部分がほとんどない区切りは出さない
    return audio.length >= this.minSamples && loud * FRAME >= this.minSamples / 2 ? [seg] : [];
  }
}

/** Whisper が無音や音楽のときに作りがちな文。これだけの結果は捨てる */
const HALLUCINATIONS = [
  /^(ご視聴|ご清聴)ありがとうございました[。!！]?$/,
  /^(チャンネル登録|高評価).*(お願いします|よろしく)[。!！]?$/,
  /^(おやすみなさい|お疲れ様でした)[。!！]?$/,
  /^(thank you( for watching)?|thanks for watching|you)[.!]?$/i,
  /^[\s.。、,!?！？♪〜…・-]*$/,
];

/** 認識した文を整える。捨てるべきものは空文字にする */
export function cleanTranscript(text: string, previous = ""): string {
  let t = text.replace(/\s+/g, " ").trim();
  // 同じ語句をくり返し続ける（Whisper の暴走）ものは、最初の1回だけにする
  t = t.replace(/(.{2,12}?)(\1){3,}/g, "$1");
  if (HALLUCINATIONS.some((re) => re.test(t))) return "";
  if (t === previous.trim()) return "";
  return t;
}
