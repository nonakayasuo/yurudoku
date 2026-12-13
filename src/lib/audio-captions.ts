import type { CaptionSource, SourceContent } from "./caption-source";
import { formatTime } from "./youtube";

/**
 * 字幕のない動画の音声から、字幕を作る（タブの音声を取り込み、パソコンの中の Whisper で文字にする）。
 * 取り込みと音声認識は拡張の裏側（offscreen document）で動き、文字になった行だけがここに届く。
 */

export type AsrModel = "small" | "base";
export type AsrLanguage = "japanese" | "english";

/** 字幕の選択欄に出す、言語とモデルの組み合わせ */
export const AUDIO_TRACKS: { id: string; name: string }[] = [
  { id: "japanese:small", name: "日本語・高い精度（約 300MB）" },
  { id: "japanese:base", name: "日本語・軽い（約 80MB）" },
  { id: "english:small", name: "英語・高い精度（約 300MB）" },
  { id: "english:base", name: "英語・軽い（約 80MB）" },
];

export function parseAudioTrack(id: string | null): { language: AsrLanguage; model: AsrModel } | null {
  const m = /^(japanese|english):(small|base)$/.exec(id ?? "");
  return m ? { language: m[1] as AsrLanguage, model: m[2] as AsrModel } : null;
}

/** 音声認識の裏側から届く知らせ */
export type AsrEvent =
  | { kind: "progress"; ratio: number; loadedMB: number; totalMB: number }
  | { kind: "ready"; device: string }
  | { kind: "text"; text: string; ago: number }
  | { kind: "error"; message: string }
  | { kind: "stopped" };

const STORE_KEY = "asr";
interface AsrPrefs {
  /** 前に使った組み合わせ */
  track?: string;
  /** 取り込みに同意したモデル */
  agreed?: AsrModel[];
}

async function loadPrefs(): Promise<AsrPrefs> {
  try {
    return ((await chrome.storage.local.get(STORE_KEY))[STORE_KEY] as AsrPrefs | undefined) ?? {};
  } catch {
    return {};
  }
}
async function savePrefs(p: AsrPrefs): Promise<void> {
  await chrome.storage.local.set({ [STORE_KEY]: p });
}

async function hasGpu(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  try {
    return !!(gpu && (await gpu.requestAdapter()));
  } catch {
    return false;
  }
}

/** 段落を分ける：前の行から間が空いたら、または行が増えたら */
const PARA_GAP_MS = 5000;
const PARA_LINES = 4;

export interface AudioCaptionOptions {
  /** パネルの置き場所を変えるための名前 */
  site: string;
  /** いま再生している動画・音声 */
  media?: () => HTMLMediaElement | null;
  /** 何の音声から作るか（説明の文に使う） */
  what?: string;
}

/** いま再生している動画・音声（なければ最初のもの） */
export function playingMedia(): HTMLMediaElement | null {
  const all = Array.from(document.querySelectorAll<HTMLMediaElement>("video, audio"));
  return all.find((m) => !m.paused && !m.ended) ?? all[0] ?? null;
}

/** 字幕を持たないショート動画のサイト。音声から字幕を作る */
export function isShortVideoSite(loc: Pick<Location, "hostname">): boolean {
  return /(^|\.)(tiktok\.com|instagram\.com)$/.test(loc.hostname);
}

export function audioSource(opts: AudioCaptionOptions): CaptionSource {
  const media = opts.media ?? playingMedia;
  let times: number[] = [];
  /** 取り込みのあいだ開いておく接続。閉じると（パネルを閉じた・ページを離れた）裏側も止まる */
  let port: chrome.runtime.Port | null = null;

  const stop = () => {
    port?.disconnect();
    port = null;
  };

  return {
    noun: "字幕",
    site: opts.site,
    async load(track) {
      stop();
      times = [];
      const prefs = await loadPrefs();
      const pick =
        parseAudioTrack(track) ??
        parseAudioTrack(prefs.track ?? null) ??
        ({ language: "japanese", model: (await hasGpu()) ? "small" : "base" } as const);
      const id = `${pick.language}:${pick.model}`;
      const base: SourceContent = { lines: [], paras: [], tracks: AUDIO_TRACKS, track: id };
      const size = AUDIO_TRACKS.find((t) => t.id === id)!.name.replace(/^.*（(.*)）$/, "$1");
      if (!prefs.agreed?.includes(pick.model)) {
        return {
          ...base,
          empty:
            `${opts.what ?? "この動画"}には字幕がないので、音声から字幕を作れます。` +
            `音声はこのパソコンの中で文字にし、どこにも送りません。` +
            `はじめに一度だけ、音声認識のモデル（${size}）を Hugging Face から取り込みます。` +
            `精度や言語は上の「字幕」の欄で変えられます。`,
          action: {
            text: "モデルを取り込んで始める",
            run: async () => {
              await savePrefs({ ...prefs, track: id, agreed: [...(prefs.agreed ?? []), pick.model] });
            },
          },
        };
      }
      await savePrefs({ ...prefs, track: id });
      port = chrome.runtime.connect({ name: "yurudoku-asr" });
      const res = (await chrome.runtime.sendMessage({ type: "yurudoku:asr-start", ...pick })) as
        | { ok: true }
        | { ok: false; error: string }
        | undefined;
      if (!res?.ok) {
        stop();
        throw new Error(res?.error ?? "音声の取り込みを始められませんでした");
      }
      return {
        ...base,
        live: true,
        waiting:
          "音声認識を準備しています。話した内容が、少し遅れてここに足されていきます。" +
          "音声はこのパソコンの中で文字にしています。",
      };
    },
    current: () => -1,
    watch({ append, interim }) {
      let lastAt = 0;
      let inPara = 0;
      let href = location.href;
      const onMessage = (msg: { type?: string; event?: AsrEvent }) => {
        if (msg?.type !== "yurudoku:asr" || !msg.event) return;
        const e = msg.event;
        if (e.kind === "progress") {
          interim(`モデルを取り込んでいます：${Math.round(e.ratio * 100)}%（${Math.round(e.loadedMB)} / ${Math.round(e.totalMB)}MB）`);
        } else if (e.kind === "ready") {
          interim("聞き取っています…");
        } else if (e.kind === "text") {
          const now = Date.now();
          // ショートなどで別の動画に移ったら、段落を分ける
          const moved = location.href !== href;
          href = location.href;
          const newPara = moved || !inPara || now - lastAt > PARA_GAP_MS || inPara >= PARA_LINES;
          inPara = newPara ? 1 : inPara + 1;
          lastAt = now;
          const v = media();
          times.push(Math.max(0, (v?.currentTime ?? 0) - e.ago * (v?.playbackRate ?? 1)));
          append(e.text, newPara);
          interim("聞き取っています…");
        } else if (e.kind === "error") {
          interim(`音声から字幕を作れませんでした。理由：${e.message}`);
        } else if (e.kind === "stopped") {
          interim("音声の取り込みが止まりました（ほかのタブで始めたときなど）。");
        }
      };
      chrome.runtime.onMessage.addListener(onMessage);
      return () => chrome.runtime.onMessage.removeListener(onMessage);
    },
    seek(i) {
      const v = media();
      const t = times[i];
      if (v && t !== undefined) v.currentTime = t;
    },
    paraButton(i) {
      const t = formatTime((times[i] ?? 0) * 1000);
      return { text: t, label: `${t} から再生` };
    },
    dispose() {
      stop();
    },
  };
}
