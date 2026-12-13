import type { CaptionSource } from "./caption-source";
import { formatTime, isYouTubeWatch, tidy } from "./youtube";

/**
 * ライブ配信の字幕。
 * ライブ中は字幕データをまとめて取れないので、プレーヤーに出ている字幕（.caption-visual-line）を読み、
 * 流れて消えた行を「確定した行」として全文に書き足していく。
 */

/** 1つ前に見えていた行 prev が、いま見えている行 cur として続いているか（自動字幕は語が足されたり直されたりする） */
export function continues(prev: string, cur: string): boolean {
  if (!prev || !cur) return false;
  if (cur.startsWith(prev) || prev.startsWith(cur)) return true;
  let n = 0;
  while (n < prev.length && n < cur.length && prev[n] === cur[n]) n++;
  return n >= Math.min(prev.length, cur.length) * 0.6;
}

/** 見えている行の移り変わりから、流れて消えた（確定した）行を取り出す */
export class LiveCaptionTracker {
  private visible: string[] = [];

  /** いま見えている行を渡すと、確定した行を返す */
  update(cur: string[]): string[] {
    const lines = cur.map(tidy).filter(Boolean);
    const prev = this.visible;
    this.visible = lines;
    if (!lines.length) return prev; // 字幕が消えた：見えていた行はすべて確定
    // いまの1行目に続いている行より前の行は、流れて消えた
    const k = prev.findIndex((p) => continues(p, lines[0]!));
    return k < 0 ? prev : prev.slice(0, k);
  }

  /** 見えている行もすべて確定させる */
  flush(): string[] {
    const rest = this.visible;
    this.visible = [];
    return rest;
  }
}

/** 段落を分ける：前の行から間が空いたら、または行が増えたら */
const PARA_GAP_MS = 4000;
const PARA_LINES = 5;

const video = () => document.querySelector<HTMLVideoElement>("#movie_player video, video");
const ccButton = () => document.querySelector<HTMLElement>(".ytp-subtitles-button");

/**
 * いまプレーヤーに出ている字幕の行。
 * 字幕をオンにした直後は、上に「英語 をクリックして設定」のような案内の窓（.ytp-caption-window-top、
 * lang は画面の言語）が出るので、それは読まない。
 */
export function visibleLines(doc: Document = document): string[] {
  const uiLang = (doc.documentElement.lang || "").slice(0, 2).toLowerCase();
  const windows = Array.from(doc.querySelectorAll<HTMLElement>(".ytp-caption-window-container .caption-window"));
  const captions = windows.filter((w) => {
    if (!w.classList.contains("ytp-caption-window-top")) return true;
    const lang = (w.getAttribute("lang") || "").slice(0, 2).toLowerCase();
    return windows.length === 1 && !!lang && lang !== uiLang;
  });
  const source = windows.length ? captions : [doc.querySelector(".ytp-caption-window-container")].filter(Boolean);
  return source.flatMap((w) => {
    const lines = w!.querySelectorAll(".caption-visual-line");
    const parts = lines.length ? lines : w!.querySelectorAll(".ytp-caption-segment");
    return Array.from(parts, (l) => l.textContent ?? "");
  });
}

export function liveSource(): CaptionSource {
  /** 確定した行が出はじめた時刻（秒）。ライブで巻き戻せるときに使う */
  let times: number[] = [];
  let turnedOn = false;

  return {
    noun: "字幕",
    site: "youtube",
    async load() {
      times = [];
      const button = ccButton();
      const noCaptions = { lines: [], paras: [], tracks: [], track: null, empty: "このライブ配信には字幕がありません。" };
      if (!button || button.getAttribute("aria-disabled") === "true" || button.hidden) return noCaptions;
      // プレーヤーの字幕を表示しないと読めないので、オフなら入れる（閉じるときに戻す）。
      // ボタンの名前（「字幕を利用できません」など）はあてにならないので、押して入ったかで確かめる
      if (button.getAttribute("aria-pressed") !== "true") {
        button.click();
        for (let i = 0; i < 10 && button.getAttribute("aria-pressed") !== "true"; i++) {
          await new Promise((r) => setTimeout(r, 100));
        }
        if (button.getAttribute("aria-pressed") !== "true") return noCaptions;
        turnedOn = true;
      }
      return {
        lines: [],
        paras: [],
        tracks: [],
        track: null,
        live: true,
        waiting: "ライブ配信の字幕を待っています。話した内容が、流れたそばからここに足されていきます。",
      };
    },
    current: () => -1,
    watch({ append, interim, reload, close }) {
      const tracker = new LiveCaptionTracker();
      let lastAt = 0;
      let inPara = 0;
      let started = 0; // いま見えている字幕が出はじめた時刻
      const commit = (lines: string[]) => {
        for (const text of lines) {
          const now = Date.now();
          const newPara = !inPara || now - lastAt > PARA_GAP_MS || inPara >= PARA_LINES;
          inPara = newPara ? 1 : inPara + 1;
          lastAt = now;
          times.push(started || video()?.currentTime || 0);
          append(text, newPara);
        }
      };
      let frame = 0;
      const read = () => {
        frame = 0;
        const cur = visibleLines();
        const done = tracker.update(cur);
        if (done.length) {
          commit(done);
          started = 0;
        }
        if (cur.length && !started) started = video()?.currentTime ?? 0;
        interim(cur.map(tidy).filter(Boolean).join(" "));
      };
      const observer = new MutationObserver(() => {
        if (!frame) frame = requestAnimationFrame(read);
      });
      const player = document.querySelector("#movie_player") ?? document.body;
      observer.observe(player, { childList: true, subtree: true, characterData: true });
      const onNavigate = () => (isYouTubeWatch(location) ? reload() : close());
      document.addEventListener("yt-navigate-finish", onNavigate);
      read();
      return () => {
        observer.disconnect();
        if (frame) cancelAnimationFrame(frame);
        document.removeEventListener("yt-navigate-finish", onNavigate);
      };
    },
    seek(i) {
      const v = video();
      const t = times[i];
      if (v && t !== undefined) v.currentTime = t;
    },
    paraButton(i) {
      const t = formatTime((times[i] ?? 0) * 1000);
      return { text: t, label: `${t} から再生` };
    },
    dispose() {
      const button = ccButton();
      if (turnedOn && button?.getAttribute("aria-pressed") === "true") button.click();
      turnedOn = false;
    },
  };
}
