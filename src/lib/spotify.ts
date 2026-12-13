import type { CaptionSource } from "./caption-source";

/**
 * Spotify（open.spotify.com）の歌詞。
 * 歌詞は Spotify の歌詞画面に出ている行を読むだけ（保存も送信もしない）。時刻はページに出ていないので、
 * いまの行は Spotify が付ける色（--lyrics-color-active）で見分け、再生位置の移動は元の行をクリックして頼む。
 */

const LINE = '[data-testid="lyrics-line"]';
const BUTTON = '[data-testid="lyrics-button"]';
/** 1段落の行数の上限 */
const MAX_STANZA = 8;

export function isSpotify(loc: Pick<Location, "hostname">): boolean {
  return loc.hostname === "open.spotify.com";
}

/** 空行や「♪」だけの行を段落の区切りにして、残りの行と元の番号を返す */
export function groupLyrics(texts: string[]): { lines: string[]; orig: number[]; paras: number[][] } {
  const lines: string[] = [];
  const orig: number[] = [];
  const paras: number[][] = [];
  let current: number[] = [];
  const flush = () => {
    if (current.length) paras.push(current);
    current = [];
  };
  texts.forEach((raw, i) => {
    const text = raw.replace(/\s+/g, " ").trim();
    if (!text || /^[♪♫♬\s]+$/.test(text)) {
      flush();
      return;
    }
    if (current.length >= MAX_STANZA) flush();
    current.push(lines.length);
    lines.push(text);
    orig.push(i);
  });
  flush();
  return { lines, orig, paras };
}

/** "rgba(255, 255, 255, 1)" や "rgb(255 255 255)" を [r,g,b] に */
export function parseRgb(color: string): [number, number, number] | null {
  const m = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

const same = (a: [number, number, number] | null, b: [number, number, number] | null) =>
  !!a && !!b && a.every((v, i) => Math.abs(v - b[i]!) <= 2);

/**
 * いまの行を色で見分ける。歌い終えた行（passed）といまの行（active）が同じ色のこともあるので、
 * active の色の行のうち最後のものを選ぶ。色が変わる途中で迷わないよう、ずれは少しだけ許す。
 */
export function activeIndex(colors: string[], active: string, passed: string): number {
  const a = parseRgb(active);
  if (!a) return -1;
  const passedSame = same(a, parseRgb(passed));
  let found = -1;
  for (let i = 0; i < colors.length; i++) {
    if (same(parseRgb(colors[i]!), a)) {
      found = i;
      if (!passedSame) break;
    }
  }
  return found;
}

/** 歌詞の上に Spotify が出す「この歌詞はまだ曲と同期されていません。」などの文（言語は Spotify の設定どおり） */
function unsyncedNotice(firstLine: HTMLElement): string | null {
  // 歌詞の行の少し上の階層に、行とは別の <p> として出ている
  let box: HTMLElement | null = firstLine.parentElement;
  for (let i = 0; i < 4 && box; i++, box = box.parentElement) {
    const p = Array.from(box.querySelectorAll("p")).find((e) => !e.closest(LINE) && e.textContent?.trim());
    if (p) {
      const text = p.textContent!.trim();
      return /[。.!！]$/.test(text) ? text : `${text}。`;
    }
  }
  return null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function spotifySource(): CaptionSource {
  let orig: number[] = [];
  let lines: string[] = [];
  let signature = "";
  let openedByUs = false;
  const domLines = () => Array.from(document.querySelectorAll<HTMLElement>(LINE));
  const sign = (els: HTMLElement[]) =>
    els.length ? `${els.length}|${els[0]!.textContent}|${els[els.length - 1]!.textContent}` : "";

  return {
    noun: "歌詞",
    site: "spotify",
    async load() {
      orig = [];
      lines = [];
      signature = "";
      let els = domLines();
      if (!els.length) {
        const button = document.querySelector<HTMLButtonElement>(BUTTON);
        if (!button) throw new Error("再生中の曲がありません。曲を選んでから、もう一度ゆる読を開いてください");
        if (button.disabled) return { lines: [], paras: [], tracks: [], track: null, empty: "この曲には歌詞がありません。" };
        // 歌詞画面を開く（閉じるときに元に戻す）
        if (button.getAttribute("aria-pressed") !== "true") {
          button.click();
          openedByUs = true;
        }
        for (let i = 0; i < 30 && !els.length; i++) {
          await wait(200);
          els = domLines();
        }
      }
      if (!els.length) return { lines: [], paras: [], tracks: [], track: null, empty: "この曲の歌詞を取得できませんでした。" };
      const grouped = groupLyrics(els.map((e) => e.textContent ?? ""));
      orig = grouped.orig;
      lines = grouped.lines;
      signature = sign(els);
      // 曲と同期されていない歌詞は、行がクリックできない（いまの行の色も動かない）
      const synced = els.some((e) => e.textContent?.trim() && getComputedStyle(e).cursor === "pointer");
      const unsynced = synced
        ? undefined
        : `${unsyncedNotice(els[0]!) ?? "この歌詞は Spotify で曲と同期されていません。"}そのため、いまの行は追いかけられません。`;
      return { lines: grouped.lines, paras: grouped.paras, tracks: [], track: null, unsynced };
    },
    current() {
      const els = domLines();
      if (!els.length || !orig.length) return -1;
      const vars = getComputedStyle(els[0]!);
      const active = vars.getPropertyValue("--lyrics-color-active");
      const passed = vars.getPropertyValue("--lyrics-color-passed");
      const index = activeIndex(
        els.map((e) => getComputedStyle(e).color),
        active,
        passed,
      );
      if (index < 0) return -1;
      // 「♪」などの飛ばした行にいるときは、その手前の行
      let mine = -1;
      for (let i = 0; i < orig.length && orig[i]! <= index; i++) mine = i;
      return mine;
    },
    watch({ tick, reload }) {
      // 時刻のイベントがないので、少しずつ確かめる。曲が変わって歌詞の行が入れ替わったら読み直す
      const timer = window.setInterval(() => {
        const s = sign(domLines());
        if (s && signature && s !== signature) {
          signature = s;
          reload();
        } else tick();
      }, 300);
      return () => clearInterval(timer);
    },
    seek(i) {
      const index = orig[i];
      if (index !== undefined) domLines()[index]?.click();
    },
    paraButton(i) {
      return { text: "ここから", label: `ここから再生（${lines[i] ?? ""}）` };
    },
    dispose() {
      const button = document.querySelector<HTMLButtonElement>(BUTTON);
      if (openedByUs && button?.getAttribute("aria-pressed") === "true") button.click();
      openedByUs = false;
    },
  };
}
