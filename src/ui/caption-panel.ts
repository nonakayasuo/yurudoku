import type { CaptionSource, SourceContent } from "../lib/caption-source";
import { loadFontFor } from "../lib/fonts";
import { applyRuby, RUBY_LEVELS } from "../lib/ruby";
import { collectWords, loadOverrides, loadRubyTokenizer, saveOverrides } from "../lib/ruby-overrides";
import { FONTS, loadSettings, saveSettings, THEMES, type FontId, type Settings, type ThemeId } from "../lib/settings";
import { CAPTION_STYLES } from "./caption-styles";
import { RUBY_EDITOR_STYLES, rubyEditor } from "./ruby-editor";

/** 手でスクロールしたあと、自動で追いかけるのを止めておく時間 */
const FOLLOW_PAUSE_MS = 8000;

/**
 * YouTube の字幕・Spotify の歌詞を出すパネル。何を出すかは source で差し替える。
 * 動画や曲を再生しながら使うので、記事のゆる読モードと違ってページを inert にしない（モーダルにしない）。
 */
export class CaptionPanel {
  private host?: HTMLElement;
  private shadow?: ShadowRoot;
  private root?: HTMLElement;
  private list?: HTMLElement;
  private now?: HTMLElement;
  private follow?: HTMLElement;
  private listBtn?: HTMLButtonElement;
  private status?: HTMLElement;
  private trackLabel?: HTMLLabelElement;
  private trackSelect?: HTMLSelectElement;
  private settings!: Settings;
  private content?: SourceContent;
  private lineEls: HTMLElement[] = [];
  private current = -1;
  private following = true;
  private followTimer = 0;
  private stopWatching?: () => void;
  /** ライブで、いま行を足している段落 */
  private livePara?: HTMLElement;
  private fixBtn?: HTMLButtonElement;
  private rubyEdit?: HTMLElement;
  private prevFocus: Element | null = null;
  private loadRun = 0;
  private media = matchMedia("(prefers-color-scheme: dark)");
  private contrastMedia = matchMedia("(prefers-contrast: more)");

  constructor(private source: CaptionSource) {}

  get isOpen(): boolean {
    return !!this.host;
  }

  async toggle(): Promise<void> {
    if (this.isOpen) this.close();
    else await this.open();
  }

  async open(): Promise<void> {
    if (this.isOpen) return;
    const noun = this.source.noun;
    this.settings = await loadSettings();
    this.prevFocus = document.activeElement;

    const host = document.createElement("yurudoku-captions");
    host.dataset.site = this.source.site;
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CAPTION_STYLES + RUBY_EDITOR_STYLES;
    const root = el("section", { class: "yp", role: "region", "aria-label": `ゆる読：${noun}`, lang: "ja" });
    shadow.append(style, root);
    this.host = host;
    this.shadow = shadow;
    this.root = root;

    const heading = el("h2", { tabindex: "-1" }, `ゆる読：${noun}`);
    const settingsBtn = iconButton("⚙", "設定", () => {
      const expanded = settingsBtn.getAttribute("aria-expanded") !== "true";
      settingsBtn.setAttribute("aria-expanded", String(expanded));
      panel.hidden = !expanded;
    });
    settingsBtn.setAttribute("aria-expanded", "false");
    settingsBtn.setAttribute("aria-controls", "yp-settings");
    const closeBtn = button("閉じる", () => this.close());
    closeBtn.setAttribute("aria-label", `${noun}パネルを閉じる（Esc）`);
    // 全画面では動画の一部が隠れるので、いまの行だけにたためるようにする
    const listBtn = button("全文", () => this.setCompact(listBtn.getAttribute("aria-expanded") === "true"));
    listBtn.setAttribute("aria-expanded", "true");
    listBtn.setAttribute("aria-controls", "yp-list");
    listBtn.setAttribute("aria-label", `${noun}の全文を隠す`);
    this.listBtn = listBtn;
    const head = el("div", { class: "head" });
    head.append(heading, listBtn, settingsBtn, closeBtn);

    const panel = el("div", { class: "panel", id: "yp-settings", role: "group", "aria-label": `${noun}の設定`, hidden: "" });
    this.trackSelect = el("select", {});
    this.trackSelect.addEventListener("change", () => void this.load(this.trackSelect!.value));
    this.trackLabel = el("label", {});
    this.trackLabel.append(noun, this.trackSelect);
    this.trackLabel.hidden = true;
    const s = this.settings;
    panel.append(
      this.trackLabel,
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
    this.fixBtn = button("読みを直す", () => void this.openRubyEditor());
    this.fixBtn.hidden = s.ruby < 0;
    panel.append(this.fixBtn);

    // いまの行は見た目だけ（読み上げソフトには元の音声と全文がある。次々に読み上げると邪魔になる）
    this.now = el("div", { class: "now", "aria-hidden": "true", "data-empty": `（${noun}はまだありません）` });
    this.follow = el("div", { class: "follow", hidden: "" });
    this.follow.append(button("いまの位置に戻る", () => this.resumeFollow()));
    this.list = el("div", { class: "list", id: "yp-list", role: "region", "aria-label": `${noun}の全文` });
    this.list.addEventListener("wheel", this.pauseFollow, { passive: true });
    this.list.addEventListener("touchmove", this.pauseFollow, { passive: true });
    this.list.addEventListener("keydown", this.pauseFollow);
    this.list.addEventListener("click", this.onListClick);
    this.status = el("div", { class: "sr-only", role: "status", "aria-live": "polite" });

    root.append(head, panel, this.now, this.follow, this.list, this.status);
    (fullscreenHost() ?? document.body).append(host);
    host.toggleAttribute("data-fullscreen", !!fullscreenHost());
    host.addEventListener("keydown", this.onKeydown);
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
    this.stopWatching?.();
    this.stopWatching = undefined;
    this.source.dispose?.();
    document.removeEventListener("fullscreenchange", this.onFullscreen);
    this.media.removeEventListener("change", this.applySettings);
    this.contrastMedia.removeEventListener("change", this.applySettings);
    clearTimeout(this.followTimer);
    this.host.remove();
    this.fixBtn = this.rubyEdit = undefined;
    this.host = this.shadow = this.root = this.list = this.now = this.follow = this.status = undefined;
    this.content = undefined;
    this.lineEls = [];
    this.current = -1;
    if (this.prevFocus instanceof HTMLElement && this.prevFocus.isConnected) this.prevFocus.focus();
  }

  // ---- 読み込み ----

  private async load(track: string | null): Promise<void> {
    const run = ++this.loadRun;
    const noun = this.source.noun;
    this.stopWatching?.();
    this.stopWatching = undefined;
    this.message(`${noun}を読み込んでいます…`);
    let content: SourceContent;
    try {
      content = await this.source.load(track);
    } catch (e) {
      if (run !== this.loadRun) return;
      const reason = e instanceof Error ? e.message : String(e);
      console.warn(`ゆる読: ${noun}を読み込めませんでした`, e);
      this.message(`${noun}を読み込めませんでした。理由：${reason}`);
      return;
    }
    if (run !== this.loadRun || !this.list) return;
    this.content = content;
    this.fillTracks(content);
    if (content.live) {
      // ライブ：行はあとから届く。待っているあいだはその旨を出す
      this.message(content.waiting ?? `${noun}を待っています…`);
      this.livePara = undefined;
      this.stopWatching = this.source.watch({
        tick: this.sync,
        reload: () => void this.load(null),
        close: () => this.close(),
        append: this.appendLine,
        interim: this.showInterim,
      });
      return;
    }
    if (!content.lines.length) {
      this.message(content.empty ?? `${noun}がありません。`);
      const action = content.action;
      if (action && this.list) {
        const button = el("button", { type: "button", class: "action" }, action.text);
        button.addEventListener("click", async () => {
          button.disabled = true;
          await action.run();
          await this.load(this.trackSelect?.value || content.track);
          // ボタンが消えるので、フォーカスを全文の欄へ移す
          this.list?.setAttribute("tabindex", "-1");
          this.list?.focus();
        });
        this.list.append(button);
      }
      return;
    }
    await this.render();
    if (run !== this.loadRun) return;
    if (content.unsynced) {
      // 追いかけられないので、いまの行の欄にその理由を出し、全文だけを見せる
      if (this.now) {
        this.now.textContent = content.unsynced;
        this.now.classList.add("note");
        this.now.removeAttribute("aria-hidden");
      }
      this.announce(`${noun}を読み込みました（${content.lines.length} 行）。${content.unsynced}`);
      return;
    }
    this.now?.classList.remove("note");
    if (!this.host?.hasAttribute("data-compact")) this.now?.setAttribute("aria-hidden", "true");
    this.stopWatching = this.source.watch({
      tick: this.sync,
      reload: () => void this.load(null),
      close: () => this.close(),
      append: () => {},
      interim: () => {},
    });
    const name = content.tracks.find((t) => t.id === content.track)?.name ?? noun;
    this.announce(`${name}を読み込みました（${content.lines.length} 行）`);
  }

  private fillTracks(content: SourceContent): void {
    const sel = this.trackSelect;
    if (!sel || !this.trackLabel) return;
    sel.replaceChildren(...content.tracks.map((t) => el("option", { value: t.id }, t.name)));
    if (content.track) sel.value = content.track;
    sel.disabled = content.tracks.length < 2;
    this.trackLabel.hidden = !content.tracks.length;
  }

  private message(text: string): void {
    if (!this.list) return;
    this.list.replaceChildren(el("p", { class: "message" }, text));
    if (this.now) {
      this.now.textContent = "";
      this.now.classList.remove("note");
    }
    this.lineEls = [];
    this.announce(text);
  }

  /** 全文を段落にして描く。段落の頭に、そこから再生するボタンを置く */
  private async render(): Promise<void> {
    const list = this.list;
    const content = this.content;
    if (!list || !content) return;
    const frag = document.createDocumentFragment();
    this.lineEls = [];
    for (const para of content.paras) {
      const p = el("p", { class: "para" });
      const first = para[0]!;
      if (!content.unsynced) {
        const { text, label } = this.source.paraButton(first);
        const jump = button(text, () => this.seek(first));
        jump.classList.add("time");
        jump.setAttribute("aria-label", label);
        jump.setAttribute("data-no-ruby", "");
        p.append(jump);
      }
      para.forEach((i, n) => {
        if (n > 0 && this.source.site === "spotify") p.append(el("br", {}));
        else if (n > 0 && content.live) p.append(" ");
        const span = el("span", { class: "cue", "data-i": String(i) }, content.lines[i]!);
        this.lineEls[i] = span;
        p.append(span);
      });
      frag.append(p);
    }
    list.replaceChildren(frag);
    this.livePara = (list.lastElementChild as HTMLElement | null) ?? undefined;
    this.current = -1;
    if (this.settings.ruby >= 0) await this.addRuby();
    void loadFontFor(this.settings.font, list.textContent ?? "");
    this.sync();
  }

  /** ライブ：確定した行を全文の最後に足す */
  private appendLine = (text: string, newPara: boolean): void => {
    const list = this.list;
    const content = this.content;
    if (!list || !content) return;
    list.querySelector(":scope > .message")?.remove();
    const i = content.lines.length;
    content.lines.push(text);
    if (newPara || !this.livePara) {
      const p = el("p", { class: "para" });
      const { text: label, label: name } = this.source.paraButton(i);
      const jump = button(label, () => this.seek(i));
      jump.classList.add("time");
      jump.setAttribute("aria-label", name);
      jump.setAttribute("data-no-ruby", "");
      p.append(jump);
      list.append(p);
      this.livePara = p;
      content.paras.push([i]);
    } else {
      content.paras[content.paras.length - 1]!.push(i);
      // 自動字幕には句読点がないので、行のあいだに空白を入れて区切りを見せる
      this.livePara.append(" ");
    }
    const span = el("span", { class: "cue", "data-i": String(i) }, text);
    this.lineEls[i] = span;
    this.livePara.append(span);
    if (this.settings.ruby >= 0) {
      void loadRubyTokenizer()
        .then((tokenize) => tokenize && applyRuby(span, tokenize, this.settings.ruby))
        .catch(() => {});
    }
    void loadFontFor(this.settings.font, text);
    if (this.following) list.scrollTop = list.scrollHeight;
  };

  /** ライブ：いま画面に出ている字幕を大きく出す */
  private showInterim = (text: string): void => {
    if (this.now && this.now.textContent !== text) this.now.textContent = text;
  };

  private async addRuby(): Promise<void> {
    if (!this.list) return;
    this.announce("ルビを準備しています…");
    const tokenize = await loadRubyTokenizer().catch(() => null);
    if (!tokenize || !this.list) return;
    applyRuby(this.list, tokenize, this.settings.ruby);
    // ルビを付けたので、いまの行の表示も作り直す
    this.current = -1;
    this.sync();
  }

  // ---- 再生との同期 ----

  private sync = (): void => {
    if (!this.lineEls.length) return;
    const index = this.source.current();
    if (index === this.current) return;
    this.lineEls[this.current]?.classList.remove("current");
    this.current = index;
    const el = this.lineEls[index];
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

  private seek(index: number): void {
    this.source.seek(index);
    this.resumeFollow();
    // 再生位置が動いたら、すぐに表示も合わせる
    window.setTimeout(this.sync, 50);
  }

  private onListClick = (e: Event): void => {
    if (this.content?.unsynced) return;
    const cue = (e.target as Element).closest<HTMLElement>(".cue");
    const i = Number(cue?.dataset.i);
    if (cue && Number.isFinite(i) && this.content?.lines[i] !== undefined) this.seek(i);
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
    if (this.content?.live && this.list) {
      this.list.scrollTop = this.list.scrollHeight; // ライブはいちばん新しい行へ
      return;
    }
    const el = this.lineEls[this.current];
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
    const el = this.lineEls[this.current];
    if (el && this.following) this.scrollTo(el);
  };

  /** 全文をたたんで、いまの行だけにする（全画面で動画を広く見たいとき） */
  private setCompact(compact: boolean): void {
    if (!this.host || !this.list || !this.listBtn) return;
    const noun = this.source.noun;
    this.host.toggleAttribute("data-compact", compact);
    this.list.hidden = compact;
    if (this.follow && compact) this.follow.hidden = true;
    this.listBtn.setAttribute("aria-expanded", String(!compact));
    this.listBtn.setAttribute("aria-label", compact ? `${noun}の全文を表示` : `${noun}の全文を隠す`);
    // たたんでいるあいだは、いまの行が唯一の表示なので読み上げソフトにも伝える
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

  // ---- 設定 ----

  private update(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    void saveSettings(this.settings);
    this.applySettings();
    if (patch.font !== undefined && this.list) void loadFontFor(this.settings.font, this.list.textContent ?? "");
    if (patch.ruby !== undefined) {
      if (this.fixBtn) this.fixBtn.hidden = this.settings.ruby < 0;
      if (this.settings.ruby < 0) this.closeRubyEditor(false);
      if (this.content?.lines.length) void this.render();
    }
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

  /** 「読みを直す」欄を全文の上に開く */
  private async openRubyEditor(): Promise<void> {
    if (this.rubyEdit) {
      this.rubyEdit.querySelector<HTMLElement>("h2")?.focus();
      return;
    }
    if (!this.list || !this.root) return;
    const overrides = await loadOverrides();
    const wrap = el("div", { class: "editwrap" });
    wrap.append(
      rubyEditor({
        words: collectWords(this.list),
        overrides,
        onSave: (next) => {
          void saveOverrides(next).then(async () => {
            this.closeRubyEditor(true);
            if (this.content?.lines.length) await this.render();
            this.announce("読みを保存して、ルビを付け直しました");
          });
        },
        onClose: () => this.closeRubyEditor(true),
      }),
    );
    this.rubyEdit = wrap;
    this.list.before(wrap);
    wrap.querySelector<HTMLElement>("h2")?.focus();
  }

  private closeRubyEditor(refocus: boolean): void {
    this.rubyEdit?.remove();
    this.rubyEdit = undefined;
    if (refocus) this.fixBtn?.focus();
  }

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
