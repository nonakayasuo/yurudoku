import { audioSource, parseAudioTrack } from "./audio-captions";
import type { CaptionSource, SourceContent } from "./caption-source";
import { liveSource } from "./youtube-live";

/** 字幕の1行（時刻はミリ秒） */
export interface Cue {
  start: number;
  end: number;
  text: string;
}

export interface CaptionTrack {
  lang: string;
  /** "asr" は自動生成 */
  kind: "asr" | "manual";
  name: string;
}

export interface CaptionInfo {
  tracks: CaptionTrack[];
  /** 選んだ字幕の言語 */
  lang: string | null;
  /** プレーヤーが字幕を取りにいった URL（取れなければ null） */
  url: string | null;
  videoId: string | null;
  /** 字幕データ（json3 形式の文字列）。ページの中で取る */
  body?: string;
  /** 取れなかったときの理由（画面に出す） */
  error?: string;
  /** ライブ配信中 */
  live?: boolean;
}

/** 動画ページか。ライブ配信は /live/動画ID や /@チャンネル/live の形でも開く */
export function isYouTubeWatch(loc: Pick<Location, "hostname" | "pathname">): boolean {
  return (
    /(^|\.)youtube\.com$/.test(loc.hostname) &&
    (loc.pathname === "/watch" ||
      /^\/(live|shorts)\/[\w-]+$/.test(loc.pathname) ||
      /^\/[^/]+(\/[^/]+)?\/live$/.test(loc.pathname))
  );
}

/**
 * 動画ページの中（MAIN world）で動かし、字幕の一覧と、プレーヤーが字幕を取りにいった URL を返す。
 * chrome.scripting.executeScript の func として渡すので、この関数の外のものを参照しないこと。
 *
 * 字幕の土台の URL（captionTracks[].baseUrl）を直接取りにいっても、いまの YouTube は中身を返さない。
 * プレーヤー自身に字幕を読み込ませ、そのとき使った URL（必要な付加情報つき）をあとで読み直す。
 * 字幕を表示していなかった場合は、取り終えたら元に戻す。
 * 字幕データもページの中で取る（拡張の側から取りにいくと、うまくいかないことがある）。
 */
export async function captionInfoInPage(lang: string | null): Promise<CaptionInfo> {
  type Player = HTMLElement & {
    getPlayerResponse?: () => any;
    loadModule?: (m: string) => void;
    setOption?: (m: string, k: string, v: unknown) => void;
  };
  // ショート（/shorts/動画ID）は別のプレーヤー（#shorts-player）で再生している
  const player = document.querySelector<Player>(location.pathname.startsWith("/shorts/") ? "#shorts-player" : "#movie_player");
  const response = player?.getPlayerResponse?.();
  const videoId: string | null = response?.videoDetails?.videoId ?? null;
  // ライブ配信中は字幕データをまとめて取れない（プレーヤーに出る字幕を読む）
  if (response?.videoDetails?.isLive) return { tracks: [], lang: null, url: null, videoId, live: true };
  const list: any[] = response?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const tracks: CaptionTrack[] = list.map((t) => ({
    lang: t.languageCode,
    kind: t.kind === "asr" ? "asr" : "manual",
    name: t.name?.simpleText ?? (t.name?.runs ?? []).map((r: any) => r.text).join("") ?? t.languageCode,
  }));
  if (!player || !tracks.length) return { tracks, lang: null, url: null, videoId };

  const pick =
    (lang && tracks.find((t) => t.lang === lang)) ||
    tracks.find((t) => t.lang.startsWith("ja") && t.kind === "manual") ||
    tracks.find((t) => t.lang.startsWith("ja")) ||
    tracks[0]!;

  const find = () =>
    performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .filter((n) => {
        if (!n.includes("/api/timedtext")) return false;
        const q = new URL(n).searchParams;
        // 前に見ていた動画の字幕を拾わないよう、動画も確かめる
        return q.get("lang") === pick.lang && (!videoId || q.get("v") === videoId);
      })
      .at(-1) ?? null;

  let url = find();
  if (!url) {
    const button = player.querySelector(".ytp-subtitles-button") ?? document.querySelector(".ytp-subtitles-button");
    const wasOn = button?.getAttribute("aria-pressed") === "true";
    // 記録が上限で落ちないように広げる（既定は 250 件）
    performance.setResourceTimingBufferSize?.(5000);
    player.loadModule?.("captions");
    player.setOption?.("captions", "track", { languageCode: pick.lang, ...(pick.kind === "asr" ? { kind: "asr" } : {}) });
    for (let i = 0; i < 40 && !url; i++) {
      await new Promise((r) => setTimeout(r, 250));
      url = find();
    }
    if (!wasOn && button?.getAttribute("aria-pressed") === "true") (button as HTMLElement).click();
  }
  if (!url) return { tracks, lang: pick.lang, url, videoId, error: "プレーヤーが字幕を読み込みませんでした" };
  try {
    const u = new URL(url, location.href);
    u.searchParams.set("fmt", "json3");
    const res = await fetch(u.href, { credentials: "include" });
    const body = await res.text();
    if (!res.ok) return { tracks, lang: pick.lang, url, videoId, error: `字幕データの取得に失敗しました（${res.status}）` };
    return { tracks, lang: pick.lang, url, videoId, body };
  } catch (e) {
    return { tracks, lang: pick.lang, url, videoId, error: `字幕データの取得に失敗しました（${String(e)}）` };
  }
}

/** 字幕データ（json3 形式）を字幕の行に分ける */
export function parseJson3(data: unknown): Cue[] {
  const events = (data as { events?: any[] })?.events ?? [];
  const cues: Cue[] = [];
  for (const ev of events) {
    if (!Array.isArray(ev.segs)) continue;
    const raw = ev.segs.map((s: { utf8?: string }) => s.utf8 ?? "").join("");
    const text = tidy(raw);
    if (!text) continue;
    const start = Number(ev.tStartMs ?? 0);
    cues.push({ start, end: start + Number(ev.dDurationMs ?? 0), text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

const CJK = "\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef";

export function tidy(raw: string): string {
  return raw
    .replace(/\s*\n+\s*/g, " ")
    .replace(new RegExp(`([${CJK}]) (?=[${CJK}])`, "g"), "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** 字幕の行を段落にまとめる（間が空いたところ、文が終わって長くなったところで切る） */
export function groupParagraphs(cues: Cue[], { gap = 1500, soft = 80, hard = 180 } = {}): number[][] {
  const paras: number[][] = [];
  let current: number[] = [];
  let length = 0;
  cues.forEach((cue, i) => {
    const prev = cues[i - 1];
    const endsSentence = !!prev && /[。．！？!?.]$/.test(prev.text);
    const breakHere =
      current.length > 0 &&
      ((prev && cue.start - prev.end > gap) || (length >= soft && endsSentence) || length >= hard);
    if (breakHere) {
      paras.push(current);
      current = [];
      length = 0;
    }
    current.push(i);
    length += cue.text.length;
  });
  if (current.length) paras.push(current);
  return paras;
}

/** その時刻に話している行（始まりがその時刻以前の最後の行）。まだ始まっていなければ -1 */
export function cueIndexAt(cues: Cue[], ms: number): number {
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid]!.start <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export function formatTime(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** 字幕を取りにいく。拡張では background 経由で動画ページの中の関数を動かし、拡張の外（検査）ではその場で動かす */
export async function getCaptionInfo(lang: string | null): Promise<CaptionInfo> {
  const runtime = (globalThis as { chrome?: typeof chrome }).chrome?.runtime;
  if (runtime?.id && typeof runtime.sendMessage === "function") {
    let info: CaptionInfo | undefined;
    try {
      info = (await runtime.sendMessage({ type: "yurudoku:yt-captions", lang })) as CaptionInfo | undefined;
    } catch (e) {
      throw new Error(`拡張機能の裏側と通信できません。chrome://extensions でゆる読を再読み込みしてください（${String(e)}）`);
    }
    if (!info) throw new Error("拡張機能の裏側から返事がありません。chrome://extensions でゆる読を再読み込みしてください");
    return info;
  }
  return captionInfoInPage(lang);
}

/** 取ってきた字幕データを行に分ける。中身が壊れていたら理由つきで投げる */
export function cuesFrom(info: CaptionInfo): Cue[] {
  if (info.error) throw new Error(info.error);
  if (!info.body) return [];
  try {
    return parseJson3(JSON.parse(info.body));
  } catch {
    throw new Error(`字幕データの形式が想定と違います（先頭：${info.body.slice(0, 40)}）`);
  }
}

/**
 * YouTube の動画ページの字幕。ライブ配信中なら、プレーヤーに出る字幕を読む形（youtube-live）に、
 * 字幕のない動画なら、音声から字幕を作る形（audio-captions）に切り替える。
 */
export function youtubeSource(): CaptionSource {
  const vod = vodSource();
  const live = liveSource();
  const audio = audioSource({ site: "youtube", media: video });
  let mode: CaptionSource = vod;
  return {
    noun: "字幕",
    site: "youtube",
    async load(track) {
      // 音声から作っている途中で言語・精度を変えたときは、字幕を調べ直さない
      if (mode === audio && parseAudioTrack(track)) return audio.load(track);
      const info = await getCaptionInfo(track);
      const next = info.live ? live : !info.tracks.length && !info.error ? audio : vod;
      if (next !== mode || mode === audio) mode.dispose?.();
      mode = next;
      return mode === live ? live.load(track) : mode === audio ? audio.load(parseAudioTrack(track) ? track : null) : vodContent(info);
    },
    current: () => mode.current(),
    watch: (events) => mode.watch(events),
    seek: (i) => mode.seek(i),
    paraButton: (i) => mode.paraButton(i),
    dispose: () => mode.dispose?.(),
  };
}

let cues: Cue[] = [];
/** いま再生している動画（ショートは #shorts-player の中） */
export const video = (): HTMLVideoElement | null =>
  document.querySelector<HTMLVideoElement>(
    location.pathname.startsWith("/shorts/") ? "#shorts-player video" : "#movie_player video",
  ) ?? document.querySelector<HTMLVideoElement>("video");

function vodContent(info: CaptionInfo): SourceContent {
  const tracks = info.tracks.map((t) => ({ id: t.lang, name: t.name }));
  const base = { tracks, track: info.lang, lines: [] as string[], paras: [] as number[][] };
  cues = [];
  if (!info.tracks.length && !info.error) return { ...base, empty: "この動画には字幕がありません。" };
  cues = cuesFrom(info);
  if (!cues.length) return { ...base, empty: "字幕を取得できませんでした。動画を再生してから、もう一度ゆる読を開いてください。" };
  return { ...base, lines: cues.map((c) => c.text), paras: groupParagraphs(cues) };
}

/** ふつうの動画：字幕データをまとめて取り、再生位置で追いかける */
function vodSource(): CaptionSource {
  return {
    noun: "字幕",
    site: "youtube",
    async load(track) {
      return vodContent(await getCaptionInfo(track));
    },
    current: () => cueIndexAt(cues, (video()?.currentTime ?? 0) * 1000),
    watch({ tick, reload, close }) {
      const v = video();
      v?.addEventListener("timeupdate", tick);
      v?.addEventListener("seeked", tick);
      const onNavigate = () => (isYouTubeWatch(location) ? reload() : close());
      document.addEventListener("yt-navigate-finish", onNavigate);
      // ショートはスワイプで次の動画に移っても yt-navigate-finish が来ないことがあるので、URL も見張る
      let href = location.href;
      const timer = window.setInterval(() => {
        if (location.href === href) return;
        href = location.href;
        onNavigate();
      }, 700);
      return () => {
        v?.removeEventListener("timeupdate", tick);
        v?.removeEventListener("seeked", tick);
        document.removeEventListener("yt-navigate-finish", onNavigate);
        clearInterval(timer);
      };
    },
    seek(i) {
      const v = video();
      const cue = cues[i];
      if (v && cue) v.currentTime = cue.start / 1000;
    },
    paraButton(i) {
      const t = formatTime(cues[i]?.start ?? 0);
      return { text: t, label: `${t} から再生` };
    },
  };
}
