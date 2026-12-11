import { loadFontFor } from "../lib/fonts";
import { applyRuby, loadTokenizer, RUBY_LEVELS } from "../lib/ruby";
import { FONTS, loadSettings, saveSettings, THEMES, type FontId, type Settings, type ThemeId } from "../lib/settings";
import {
  cueIndexAt,
  formatTime,
  getCaptionInfo,
  groupParagraphs,
  cuesFrom,
  type CaptionInfo,
  type Cue,
} from "../lib/youtube";
import { YOUTUBE_STYLES } from "./youtube-styles";

/** 手でスクロールしたあと、自動で追いかけるのを止めておく時間 */
const FOLLOW_PAUSE_MS = 8000;

/**
 * YouTube の動画ページに出す字幕パネル。
 * 動画を見ながら使うので、記事のゆる読モードと違ってページを inert にしない（モーダルにしない）。
 */
export class YouTubePanel {
  private host?: HTMLElement;
  private shadow?: ShadowRoot;
  private root?: HTMLElement;
  private list?: HTMLElement;
  private now?: HTMLElement;
  private follow?: HTMLElement;
  private listBtn?: HTMLButtonElement;
  private status?: HTMLElement;
  private trackSelect?: HTMLSelectElement;
  private settings!: Settings;
  private info?: CaptionInfo;
  private cues: Cue[] = [];
  private cueEls: HTMLElement[] = [];
  private current = -1;
  private following = true;
  private followTimer = 0;
  private video?: HTMLVideoElement;
  private prevFocus: Element | null = null;
  private loadRun = 0;
  private media = matchMedia("(prefers-color-scheme: dark)");
  private contrastMedia = matchMedia("(prefers-contrast: more)");

  get isOpen(): boolean {
    return !!this.host;
  }

  async toggle(): Promise<void> {
    if (this.isOpen) this.close();
    else await this.open();
  }

  async open(): Promise<void> {
    if (this.isOpen) return;
    this.settings = await loadSettings();
    this.prevFocus = document.activeElement;

    const host = document.createElement("yurudoku-captions");
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = YOUTUBE_STYLES;
    const root = el("section", { class: "yp", role: "region", "aria-label": "ゆる読：字幕", lang: "ja" });
    shadow.append(style, root);
    this.host = host;
    this.shadow = shadow;
    this.root = root;

    const heading = el("h2", { tabindex: "-1" }, "ゆる読：字幕");
    const settingsBtn = iconButton("⚙", "設定", () => {
      const expanded = settingsBtn.getAttribute("aria-expanded") !== "true";
      settingsBtn.setAttribute("aria-expanded", String(expanded));
      panel.hidden = !expanded;
    });
    settingsBtn.setAttribute("aria-expanded", "false");
    settingsBtn.setAttribute("aria-controls", "yp-settings");
    const closeBtn = button("閉じる", () => this.close());
    closeBtn.setAttribute("aria-label", "字幕パネルを閉じる（Esc）");
    const head = el("div", { class: "head" });
    // 全画面では動画の一部が隠れるので、いまの字幕だけにたためるようにする
    const listBtn = button("全文", () => this.setCompact(listBtn.getAttribute("aria-expanded") === "true"));
    listBtn.setAttribute("aria-expanded", "true");
    listBtn.setAttribute("aria-controls", "yp-list");
    listBtn.setAttribute("aria-label", "字幕の全文を隠す");
    this.listBtn = listBtn;
    head.append(heading, listBtn, settingsBtn, closeBtn);

    const panel = el("div", { class: "panel", id: "yp-settings", role: "group", "aria-label": "字幕の設定", hidden: "" });
    this.trackSelect = el("select", {});
    this.trackSelect.addEventListener("change", () => void this.load(this.trackSelect!.value));
    const trackLabel = el("label", {});
    trackLabel.append("字幕", this.trackSelect);
    const s = this.settings;
    panel.append(
      trackLabel,
      select("文字", [14, 16, 18, 20, 22, 24, 28, 32].map((v) => [String(v), `${v}`]), String(s.fontSize), (v) =>
        this.update({ fontSize: Number(v) }),
      ),
      select("書体", Object.entries(FONTS).map(([id, f]) => [id, f.label]), s.font, (v) => this.update({ font: v as FontId })),
      select("背景", Object.entries(THEMES).map(([id, label]) => [id, label]), s.theme, (v) =>
        this.update({ theme: v as ThemeId }),
      ),
      select("ルビ", RUBY_LEVELS.map(([v, label]) => [String(v), label]), String(s.ruby), (v) =>
        this.update({ ruby: Number(v) }),
      ),
    );

    // いまの字幕は見た目だけ（読み上げソフトには動画の音声と字幕一覧がある。毎秒の読み上げは邪魔になる）
    this.now = el("div", { class: "now", "aria-hidden": "true" });
    this.follow = el("div", { class: "follow", hidden: "" });
    this.follow.append(button("いまの位置に戻る", () => this.resumeFollow()));
    this.list = el("div", { class: "list", id: "yp-list", role: "region", "aria-label": "字幕の全文" });
    this.list.addEventListener("wheel", this.pauseFollow, { passive: true });
    this.list.addEventListener("touchmove", this.pauseFollow, { passive: true });
    this.list.addEventListener("keydown", this.pauseFollow);
    this.list.addEventListener("click", this.onListClick);
    this.status = el("div", { class: "sr-only", role: "status", "aria-live": "polite" });

    root.append(head, panel, this.now, this.follow, this.list, this.status);
    (fullscreenHost() ?? document.body).append(host);
    host.toggleAttribute("data-fullscreen", !!fullscreenHost());
    host.addEventListener("keydown", this.onKeydown);
    document.addEventListener("yt-navigate-finish", this.onNavigate);
    document.addEventListener("fullscreenchange", this.onFullscreen);
    this.media.addEventListener("change", this.applySettings);
    this.contrastMedia.addEventListener("change", this.applySettings);
    this.applySettings();
    heading.focus();
    await this.load(null);
  }

  close(): void {
    if (!this.host) return;
    this.loadRun++;
    this.detachVideo();
    document.removeEventListener("yt-navigate-finish", this.onNavigate);
    document.removeEventListener("fullscreenchange", this.onFullscreen);
    this.media.removeEventListener("change", this.applySettings);
    this.contrastMedia.removeEventListener("change", this.applySettings);
    clearTimeout(this.followTimer);
    this.host.remove();
    this.host = this.shadow = this.root = this.list = this.now = this.follow = this.status = undefined;
    this.cues = [];
    this.cueEls = [];
    this.current = -1;
    if (this.prevFocus instanceof HTMLElement && this.prevFocus.isConnected) this.prevFocus.focus();
  }

  // ---- 字幕の読み込み ----

  private async load(lang: string | null): Promise<void> {
    const run = ++this.loadRun;
    this.message("字幕を読み込んでいます…");
    let info: CaptionInfo;
    let cues: Cue[] = [];
    try {
      info = await getCaptionInfo(lang);
      if (run !== this.loadRun) return;
      this.info = info;
      this.fillTracks(info);
      if (!info.tracks.length && !info.error) {
        this.message("この動画には字幕がありません。");
        return;
      }
      cues = cuesFrom(info);
    } catch (e) {
      if (run !== this.loadRun) return;
      const reason = e instanceof Error ? e.message : String(e);
      console.warn("ゆる読: 字幕を読み込めませんでした", e);
      this.message(`字幕を読み込めませんでした。理由：${reason}`);
      return;
    }
    if (run !== this.loadRun || !this.list) return;
    if (!cues.length) {
      this.message("字幕を取得できませんでした。動画を再生してから、もう一度ゆる読を開いてください。");
      return;
    }
    this.cues = cues;
    await this.render();
    if (run !== this.loadRun) return;
    this.attachVideo();
    const track = info.tracks.find((t) => t.lang === info.lang);
    this.announce(`${track?.name ?? "字幕"}を読み込みました（${cues.length} 行）`);
  }

  private fillTracks(info: CaptionInfo): void {
    const sel = this.trackSelect;
    if (!sel) return;
    sel.replaceChildren(
      ...info.tracks.map((t) => {
        const o = el("option", { value: t.lang }, t.name);
        return o;
      }),
    );
    if (info.lang) sel.value = info.lang;
    sel.disabled = info.tracks.length < 2;
  }

  private message(text: string): void {
    if (!this.list) return;
    this.list.replaceChildren(el("p", { class: "message" }, text));
    if (this.now) this.now.textContent = "";
    this.cueEls = [];
    this.announce(text);
  }

  /** 字幕の全文を段落にして描く。段落の頭に、そこから再生するボタンを置く */
  private async render(): Promise<void> {
    const list = this.list;
    if (!list) return;
    const frag = document.createDocumentFragment();
    this.cueEls = [];
    for (const para of groupParagraphs(this.cues)) {
      const p = el("p", { class: "para" });
      const first = this.cues[para[0]!]!;
      const time = button(formatTime(first.start), () => this.seek(first.start));
      time.classList.add("time");
      time.setAttribute("aria-label", `${formatTime(first.start)} から再生`);
      time.setAttribute("data-no-ruby", "");
      p.append(time);
      for (const i of para) {
        const span = el("span", { class: "cue", "data-i": String(i) }, this.cues[i]!.text);
        this.cueEls[i] = span;
        p.append(span);
      }
      frag.append(p);
    }
    list.replaceChildren(frag);
    this.current = -1;
    if (this.settings.ruby >= 0) await this.addRuby();
    void loadFontFor(this.settings.font, list.textContent ?? "");
    this.sync();
  }

  private async addRuby(): Promise<void> {
    if (!this.list) return;
    this.announce("ルビを準備しています…");
    const tokenize = await loadTokenizer().catch(() => null);
    if (!tokenize || !this.list) return;
    applyRuby(this.list, tokenize, this.settings.ruby);
    // ルビを付けたので、いまの字幕の表示も作り直す
    this.current = -1;
    this.sync();
  }

  // ---- 動画との同期 ----

  private attachVideo(): void {
    this.detachVideo();
    const video = document.querySelector<HTMLVideoElement>("#movie_player video, video");
    if (!video) return;
    this.video = video;
    video.addEventListener("timeupdate", this.sync);
    video.addEventListener("seeked", this.sync);
    this.sync();
  }

  private detachVideo(): void {
    this.video?.removeEventListener("timeupdate", this.sync);
    this.video?.removeEventListener("seeked", this.sync);
    this.video = undefined;
  }

  private sync = (): void => {
    const t = (this.video?.currentTime ?? 0) * 1000;
    const index = cueIndexAt(this.cues, t);
    if (index === this.current) return;
    this.cueEls[this.current]?.classList.remove("current");
    this.current = index;
    const el = this.cueEls[index];
    el?.classList.add("current");
    if (this.now) this.now.replaceChildren(...(el ? Array.from(el.cloneNode(true).childNodes) : []));
    if (el && this.following) this.scrollTo(el);
  };

  private scrollTo(target: HTMLElement): void {
    const list = this.list;
    if (!list) return;
    const box = list.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    if (r.top < box.top + box.height * 0.2 || r.bottom > box.bottom - box.height * 0.3) {
      list.scrollTop += r.top - box.top - box.height / 3;
    }
  }

  private seek(ms: number): void {
    if (!this.video) return;
    this.video.currentTime = ms / 1000;
    this.resumeFollow();
  }

  private onListClick = (e: Event): void => {
    const cue = (e.target as Element).closest<HTMLElement>(".cue");
    const i = Number(cue?.dataset.i);
    if (cue && Number.isFinite(i) && this.cues[i]) this.seek(this.cues[i]!.start);
  };

  private pauseFollow = (): void => {
    this.following = false;
    if (this.follow) this.follow.hidden = false;
    clearTimeout(this.followTimer);
    this.followTimer = window.setTimeout(() => this.resumeFollow(), FOLLOW_PAUSE_MS);
  };

  private resumeFollow(): void {
    clearTimeout(this.followTimer);
    this.following = true;
    if (this.follow) this.follow.hidden = true;
    const el = this.cueEls[this.current];
    if (el) this.scrollTo(el);
  }

  /**
   * 全画面では、全画面になった要素の外は見えない。パネルをその中へ移し、戻ったら body へ戻す。
   * 移すとフォーカスが外れるので、パネルの中にあったら同じ部品へ戻す。
   */
  private onFullscreen = (): void => {
    const host = this.host;
    if (!host) return;
    const target = fullscreenHost() ?? document.body;
    host.toggleAttribute("data-fullscreen", target !== document.body);
    if (host.parentNode === target) return;
    const focused = this.shadow?.activeElement;
    const scroll = this.list?.scrollTop ?? 0;
    target.append(host);
    if (this.list) this.list.scrollTop = scroll;
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    const el = this.cueEls[this.current];
    if (el && this.following) this.scrollTo(el);
  };

  /** 全文をたたんで、いまの字幕だけにする（全画面で動画を広く見たいとき） */
  private setCompact(compact: boolean): void {
    if (!this.host || !this.list || !this.listBtn) return;
    this.host.toggleAttribute("data-compact", compact);
    this.list.hidden = compact;
    if (this.follow && compact) this.follow.hidden = true;
    this.listBtn.setAttribute("aria-expanded", String(!compact));
    this.listBtn.setAttribute("aria-label", compact ? "字幕の全文を表示" : "字幕の全文を隠す");
    // たたんでいるあいだは、いまの字幕が唯一の表示なので読み上げソフトにも伝える
    this.now?.setAttribute("aria-hidden", String(!compact));
    if (this.now) {
      if (compact) {
        this.now.setAttribute("aria-live", "polite");
        this.now.setAttribute("role", "status");
      } else {
        this.now.removeAttribute("aria-live");
        this.now.removeAttribute("role");
      }
    }
    if (!compact) this.resumeFollow();
  }

  /** 別の動画に移ったら、その動画の字幕を読み直す */
  private onNavigate = (): void => {
    if (location.pathname === "/watch") void this.load(null);
    else this.close();
  };

  // ---- 設定 ----

  private update(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    void saveSettings(this.settings);
    this.applySettings();
    if (patch.font !== undefined && this.list) void loadFontFor(this.settings.font, this.list.textContent ?? "");
    if (patch.ruby !== undefined && this.cues.length) void this.render();
  }

  private applySettings = (): void => {
    const r = this.root;
    if (!r) return;
    const s = this.settings;
    r.style.setProperty("--fs", `${s.fontSize}px`);
    r.style.setProperty("--lh", String(s.lineHeight));
    r.style.setProperty("--ls", `${s.letterSpacing}em`);
    r.style.setProperty("--font", FONTS[s.font]?.stack ?? FONTS.ud.stack);
    r.dataset.theme =
      s.theme !== "auto" ? s.theme : this.contrastMedia.matches ? "contrast" : this.media.matches ? "dark" : "light";
  };

  private announce(text: string): void {
    if (this.status) this.status.textContent = text;
  }

  /** Esc はパネルの中にフォーカスがあるときだけ（動画の全画面解除などと取り合わない） */
  private onKeydown = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    this.close();
  };
}

/** 全画面になっている要素（パネルを入れられるもの）。video そのものが全画面なら中に入れられないので null */
function fullscreenHost(): Element | null {
  const fs = document.fullscreenElement;
  return fs && !(fs instanceof HTMLMediaElement) ? fs : null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string>, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", { type: "button" }, label);
  b.addEventListener("click", onClick);
  return b;
}

function iconButton(icon: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", { type: "button" });
  b.append(el("span", { class: "icon icon-before", "aria-hidden": "true", "data-icon": icon }), el("span", {}, label));
  b.addEventListener("click", onClick);
  return b;
}

function select(label: string, options: string[][], value: string, onChange: (v: string) => void): HTMLLabelElement {
  const wrap = el("label", {});
  const sel = el("select", {});
  sel.append(...options.map(([v, l]) => el("option", { value: v! }, l!)));
  sel.value = value;
  sel.addEventListener("change", () => onChange(sel.value));
  wrap.append(label, sel);
  return wrap;
}
