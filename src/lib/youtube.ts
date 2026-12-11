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
}

export function isYouTubeWatch(loc: Pick<Location, "hostname" | "pathname">): boolean {
  return /(^|\.)youtube\.com$/.test(loc.hostname) && loc.pathname === "/watch";
}

/**
 * 動画ページの中（MAIN world）で動かし、字幕の一覧と、プレーヤーが字幕を取りにいった URL を返す。
 * chrome.scripting.executeScript の func として渡すので、この関数の外のものを参照しないこと。
 *
 * 字幕の土台の URL（captionTracks[].baseUrl）を直接取りにいっても、いまの YouTube は中身を返さない。
 * プレーヤー自身に字幕を読み込ませ、そのとき使った URL（必要な付加情報つき）をあとで読み直す。
 * 字幕を表示していなかった場合は、取り終えたら元に戻す。
 */
export async function captionInfoInPage(lang: string | null): Promise<CaptionInfo> {
  type Player = HTMLElement & {
    getPlayerResponse?: () => any;
    loadModule?: (m: string) => void;
    setOption?: (m: string, k: string, v: unknown) => void;
  };
  const player = document.querySelector<Player>("#movie_player");
  const response = player?.getPlayerResponse?.();
  const videoId: string | null = response?.videoDetails?.videoId ?? null;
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
      .filter((n) => n.includes("/api/timedtext") && new URL(n).searchParams.get("lang") === pick.lang)
      .at(-1) ?? null;

  let url = find();
  if (!url) {
    const button = document.querySelector(".ytp-subtitles-button");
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
  return { tracks, lang: pick.lang, url, videoId };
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

function tidy(raw: string): string {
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
    return (await runtime.sendMessage({ type: "yurudoku:yt-captions", lang })) as CaptionInfo;
  }
  return captionInfoInPage(lang);
}

export async function loadCues(info: CaptionInfo): Promise<Cue[]> {
  if (!info.url) return [];
  const url = new URL(info.url);
  url.searchParams.set("fmt", "json3");
  const res = await fetch(url, { credentials: "include" });
  const text = await res.text();
  if (!res.ok || !text) return [];
  return parseJson3(JSON.parse(text));
}
