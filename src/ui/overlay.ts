import { extract, type Extracted } from "../lib/extract";
import { loadFontFor } from "../lib/fonts";
import { collectItems, type ReadItem } from "../lib/items";
import { loadProgress, progressKey, saveProgress } from "../lib/progress";
import { applyRuby, RUBY_LEVELS } from "../lib/ruby";
import { collectWords, loadOverrides, loadRubyTokenizer, saveOverrides } from "../lib/ruby-overrides";
import { RUBY_EDITOR_STYLES, rubyEditor } from "./ruby-editor";
import { readingMinutes } from "../lib/sentences";
import {
  FONTS,
  loadSettings,
  saveSettings,
  THEMES,
  VIEWS,
  type FontId,
  type Settings,
  type ThemeId,
  type ViewId,
} from "../lib/settings";
import { japaneseVoices, Speaker, ttsSupported, type SpeakerState } from "../lib/tts";
import { STYLES } from "./styles";

const HIGHLIGHT = "yurudoku-current";

/** 文字・声の設定を最初から開いておく画面の広さ（狭い画面では本文の場所を優先して閉じておく） */
const PANEL_OPEN_MIN = { width: 720, height: 560 };

/**
 * ページの上に重ねて出す「ゆる読モード」。
 * body の中に置き、body のほかの子要素を inert にして、読み上げソフトやキーボード操作がこちらだけに向くようにする
 * （body ごと inert にすると、axe などの検査ツールがこの画面の色のコントラストを計算できなくなる）。
 */
export class ReaderOverlay {
  private host?: HTMLElement;
  private shadow?: ShadowRoot;
  private dialog?: HTMLElement;
  private scroller?: HTMLElement;
  private article?: HTMLElement;
  private metaEl?: HTMLElement;
  private status?: HTMLElement;
  private playBtn?: HTMLButtonElement;
  private playLabel?: HTMLElement;
  private items: ReadItem[] = [];
  private extracted?: Extracted;
  /** ルビを付ける前の本文（ルビの段階を変えたら、ここから作り直す） */
  private original?: DocumentFragment;
  /** ルビの付け直しが重なったとき、古いほうを捨てるための番号 */
  private rubyRun = 0;
  private notice?: HTMLElement;
  private fixBtn?: HTMLButtonElement;
  private rubyEdit?: HTMLElement;
  /** いま読んでいる（次に読む）文の番号 */
  private cursor = 0;
  private focusView?: HTMLElement;
  private focusText?: HTMLElement;
  private focusCount?: HTMLElement;
  private speaker?: Speaker;
  private settings!: Settings;
  private totalMinutes = 1;
  private activeBlock?: Element;
  private prevFocus: Element | null = null;
  /** ゆる読が inert にした要素（閉じるときに戻す） */
  private inerted: HTMLElement[] = [];
  private observer?: MutationObserver;
  private prevOverflow = "";
  private saveTimer = 0;
  /** 閉じるときに外すイベントなど */
  private cleanups: (() => void)[] = [];
  private key = progressKey(location);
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
    this.key = progressKey(location);
    this.settings = await loadSettings();
    const extracted = extract(document, location);

    this.prevFocus = document.activeElement;
    this.prevOverflow = document.documentElement.style.overflow;

    const host = document.createElement("yurudoku-reader");
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLES + RUBY_EDITOR_STYLES;
    shadow.append(style);

    const dialog = el("div", { class: "yd", role: "dialog", "aria-modal": "true", "aria-label": "ゆる読モード", lang: "ja", tabindex: "-1" });
    if (!("highlights" in CSS) || typeof Highlight === "undefined") dialog.classList.add("no-highlight");
    shadow.append(dialog);

    this.host = host;
    this.shadow = shadow;
    this.dialog = dialog;

    document.body.append(host);
    this.makeOthersInert(host);
    document.documentElement.style.overflow = "hidden";
    document.addEventListener("keydown", this.onKeydown, true);
    this.media.addEventListener("change", this.applySettings);
    this.contrastMedia.addEventListener("change", this.applySettings);

    if (extracted) this.renderArticle(extracted);
    else this.renderEmpty();
    this.applySettings();
    this.loadFont();
    // 読み上げソフトが記事のタイトルから読み始めるように、見出しにフォーカスを置く
    (shadow.querySelector<HTMLElement>("article h1") ?? dialog).focus();
  }

  private makeOthersInert(host: HTMLElement): void {
    const apply = (node: Node) => {
      if (node === host || !(node instanceof HTMLElement) || node.inert) return;
      node.inert = true;
      this.inerted.push(node);
    };
    for (const child of Array.from(document.body.children)) apply(child);
    // 開いている間にページが要素を足しても（React の再描画など）操作できないようにする
    this.observer = new MutationObserver((records) => {
      for (const r of records) for (const n of Array.from(r.addedNodes)) apply(n);
    });
    this.observer.observe(document.body, { childList: true });
  }

  close(): void {
    if (!this.host) return;
    // stop() は読む位置を先頭に戻すので、先にしおりを保存する
    this.flushProgress();
    this.speaker?.stop();
    this.setHighlight(null);
    document.removeEventListener("keydown", this.onKeydown, true);
    this.media.removeEventListener("change", this.applySettings);
    this.contrastMedia.removeEventListener("change", this.applySettings);
    this.observer?.disconnect();
    for (const node of this.inerted.splice(0)) node.inert = false;
    for (const fn of this.cleanups.splice(0)) fn();
    this.host.remove();
    document.documentElement.style.overflow = this.prevOverflow;
    this.host = this.shadow = this.dialog = this.scroller = this.article = undefined;
    this.focusView = this.focusText = this.focusCount = this.notice = this.fixBtn = this.rubyEdit = undefined;
    this.extracted = this.original = undefined;
    this.rubyRun++;
    this.cursor = 0;
    this.speaker = undefined;
    this.items = [];
    if (this.prevFocus instanceof HTMLElement) this.prevFocus.focus();
  }

  // ---- 描画 ----

  private renderEmpty(): void {
    const box = el("div", { class: "empty" });
    box.append(
      el("p", {}, "このページでは本文を見つけられませんでした。"),
      el("p", {}, "記事のページを開いてから、もう一度お試しください。"),
    );
    const close = button("閉じる", () => this.close());
    box.append(close);
    this.dialog!.append(box);
  }

  private renderArticle(ex: Extracted): void {
    const dialog = this.dialog!;
    dialog.append(this.renderToolbar());

    const scroller = el("div", { class: "scroll" });
    const resume = el("div", { class: "resume", hidden: "" });
    // 記事の言語は元のページに合わせる（英語の Substack を英語として読ませるため。WCAG 3.1.2）
    const article = el("article", { class: "content", lang: document.documentElement.lang || "ja" });
    this.article = article;
    this.extracted = ex;
    this.original = ex.content.cloneNode(true) as DocumentFragment;
    this.fillArticle(false);

    scroller.append(resume, article, this.renderFocusView(article.lang));
    dialog.append(scroller);
    this.status = el("div", { class: "sr-only", role: "status", "aria-live": "polite" });
    dialog.append(this.status);

    this.scroller = scroller;

    const chars = (article.textContent ?? "").replace(/\s/g, "").length;
    this.totalMinutes = readingMinutes(chars);
    this.refreshItems();

    article.addEventListener("click", this.onArticleClick);
    scroller.addEventListener("scroll", this.onScroll, { passive: true });
    this.applyView();
    void this.offerResume(resume);
    if (this.settings.ruby >= 0) void this.applyRubySetting();
  }

  /** 記事の中身を（ルビのない元の本文から）作り直す */
  private fillArticle(rubyNote: boolean): void {
    const ex = this.extracted;
    const article = this.article;
    if (!ex || !article || !this.original) return;
    const active = this.shadow?.activeElement;
    const refocus = !!active && article.contains(active);

    article.replaceChildren(el("h1", { tabindex: "-1" }, ex.title));
    if (ex.lead) article.append(el("p", { class: "lead" }, ex.lead));
    if (ex.byline) article.append(el("p", { class: "byline" }, ex.byline));
    if (rubyNote) {
      article.append(
        el("p", { class: "ruby-note", "data-no-ruby": "" }, "ルビは自動で付けています。読みがまちがっていることがあります。"),
      );
    }
    article.append(this.original.cloneNode(true));
    const source = el("p", { class: "source", "data-no-ruby": "" });
    source.append(
      el("a", { href: location.href }, "元のページ"),
      "に表示されている内容だけを読んでいます。ゆる読を閉じるには Esc キー、または上の「閉じる」を押してください。",
    );
    article.append(source);
    if (refocus) article.querySelector<HTMLElement>("h1")?.focus();
  }

  /** 読み上げの単位を数え直す。読む位置と、読み上げ中かどうかは引き継ぐ */
  private refreshItems(): void {
    if (!this.article) return;
    const wasPlaying = this.speaker?.state === "playing";
    this.speaker?.stop();
    this.items = collectItems(this.article);
    this.speaker = new Speaker(this.items, { onItem: this.onItem, onState: this.onState });
    this.speaker.rate = this.settings.rate;
    this.speaker.voiceURI = this.settings.voice;
    this.cursor = Math.min(this.cursor, Math.max(0, this.items.length - 1));
    this.speaker.seek(this.cursor);
    if (wasPlaying) this.speaker.play(this.cursor);
    if (this.sentenceView) this.renderFocus();
  }

  private async applyRubySetting(): Promise<void> {
    const level = this.settings.ruby;
    const run = ++this.rubyRun;
    if (this.fixBtn) this.fixBtn.hidden = level < 0;
    if (level < 0) {
      this.closeRubyEditor(false);
      this.fillArticle(false);
      this.refreshItems();
      this.announce("");
      return;
    }
    this.announce("ルビを準備しています…");
    const tokenize = await loadRubyTokenizer().catch(() => null);
    if (run !== this.rubyRun || !this.article) return;
    if (!tokenize) {
      this.announce("ルビの辞書を読み込めませんでした");
      return;
    }
    this.fillArticle(true);
    applyRuby(this.article, tokenize, level);
    this.refreshItems();
    this.loadFont();
    this.announce("ルビを付けました");
  }

  /** 「読みを直す」欄を本文の上に開く */
  private async openRubyEditor(): Promise<void> {
    if (this.rubyEdit) {
      this.rubyEdit.querySelector<HTMLElement>("h2")?.focus();
      return;
    }
    if (!this.article || !this.scroller) return;
    const overrides = await loadOverrides();
    const wrap = el("div", { class: "content" });
    wrap.append(
      rubyEditor({
        words: collectWords(this.article),
        overrides,
        onSave: (next) => {
          void saveOverrides(next).then(async () => {
            this.closeRubyEditor(true);
            await this.applyRubySetting();
            this.announce("読みを保存して、ルビを付け直しました");
          });
        },
        onClose: () => this.closeRubyEditor(true),
      }),
    );
    this.rubyEdit = wrap;
    this.scroller.prepend(wrap);
    this.scroller.scrollTop = 0;
    wrap.querySelector<HTMLElement>("h2")?.focus();
  }

  private closeRubyEditor(refocus: boolean): void {
    this.rubyEdit?.remove();
    this.rubyEdit = undefined;
    if (refocus) this.fixBtn?.focus();
  }

  /** 準備の進み具合を、画面（設定の横）と読み上げソフトの両方に知らせる */
  private announce(message: string): void {
    if (this.notice) this.notice.textContent = message;
    if (this.status && message) this.status.textContent = message;
  }

  /** 1文ずつ表示。長い段落が苦手な人のために、いまの1文だけを大きく見せる */
  private renderFocusView(lang: string): HTMLElement {
    const view = el("section", { class: "focus", "aria-label": "1文ずつ表示", hidden: "" });
    this.focusCount = el("p", { class: "focus-count" });
    this.focusText = el("div", { class: "focus-text", lang, "aria-live": "polite" });
    const nav = el("div", { class: "focus-nav" });
    nav.append(
      iconButton("←", "前の文", () => this.setCursor(this.cursor - 1)),
      iconButton("→", "次の文", () => this.setCursor(this.cursor + 1), "after"),
    );
    const hint = el("p", { class: "focus-hint" }, "キーボードの ← → でも動かせます");
    view.append(this.focusCount, this.focusText, nav, hint);
    this.focusView = view;
    return view;
  }

  private get sentenceView(): boolean {
    return this.settings.view === "sentence";
  }

  private applyView(): void {
    if (!this.article || !this.focusView) return;
    this.article.hidden = this.sentenceView;
    this.focusView.hidden = !this.sentenceView;
    if (this.sentenceView) this.renderFocus();
    else if (this.items[this.cursor] && this.speaker?.state !== "idle") this.scrollIntoView(this.items[this.cursor]!);
    this.updateMeta();
  }

  private renderFocus(): void {
    if (!this.focusText || !this.focusCount) return;
    const item = this.items[this.cursor];
    const p = el("p", {});
    if (item) {
      p.append(item.range.cloneContents());
      for (const n of Array.from(p.querySelectorAll(".yd-active"))) n.classList.remove("yd-active");
    }
    this.focusText.replaceChildren(p);
    this.focusCount.textContent = this.items.length ? `${this.cursor + 1} / ${this.items.length}` : "";
  }

  /** 読む位置を移す（クリック・前後の文・続きから） */
  private setCursor(index: number): void {
    if (!this.items.length) return;
    this.cursor = Math.min(Math.max(0, index), this.items.length - 1);
    this.speaker?.seek(this.cursor);
    this.setHighlight(this.items[this.cursor]!);
    if (this.sentenceView) this.renderFocus();
    this.updateMeta();
    this.scheduleProgress();
  }

  private renderToolbar(): HTMLElement {
    const s = this.settings;
    const bar = el("div", { class: "bar", role: "group", "aria-label": "ゆる読の操作" });
    const row = el("div", { class: "row" });

    const closeBtn = button("閉じる", () => this.close());
    closeBtn.setAttribute("aria-label", "ゆる読モードを閉じる（Esc）");
    row.append(closeBtn);

    const panel = el("div", { class: "panel", id: "yd-settings", role: "group", "aria-label": "文字・声の設定" });

    // 読み上げ
    if (ttsSupported()) {
      this.playBtn = iconButton("▶", "読み上げ", () => this.togglePlay());
      this.playBtn.classList.add("primary");
      this.playLabel = this.playBtn.querySelector<HTMLElement>(".label")!;
      const stopBtn = iconButton("■", "止める", () => {
        this.speaker?.stop();
        this.setHighlight(null);
      });
      row.append(this.playBtn, stopBtn);

      const rate = select(
        "速さ",
        [0.7, 0.8, 0.9, 1, 1.2, 1.4, 1.6, 1.8, 2].map((v) => [String(v), `${v}倍`]),
        String(s.rate),
        (v) => this.update({ rate: Number(v) }),
      );
      const voiceSel = select("声", [["", "標準"]], s.voice, (v) => this.update({ voice: v }));
      const fillVoices = () => {
        const sel = voiceSel.querySelector("select")!;
        const voices = japaneseVoices();
        sel.replaceChildren(option("", "標準"), ...voices.map((v) => option(v.voiceURI, v.name)));
        sel.value = voices.some((v) => v.voiceURI === this.settings.voice) ? this.settings.voice : "";
      };
      fillVoices();
      speechSynthesis.addEventListener("voiceschanged", fillVoices);
      this.cleanups.push(() => speechSynthesis.removeEventListener("voiceschanged", fillVoices));
      panel.append(rate, voiceSel);
    } else {
      row.append(el("span", {}, "このブラウザは読み上げに対応していません"));
    }

    // 文字と背景
    panel.append(
      select("文字", [14, 16, 18, 20, 22, 24, 28, 32].map((v) => [String(v), `${v}`]), String(s.fontSize), (v) =>
        this.update({ fontSize: Number(v) }),
      ),
      select("行間", [1.6, 1.8, 2, 2.2, 2.5].map((v) => [String(v), `${v}`]), String(s.lineHeight), (v) =>
        this.update({ lineHeight: Number(v) }),
      ),
      select("字間", [["0", "なし"], ["0.05", "少し"], ["0.1", "広め"], ["0.15", "かなり"]], String(s.letterSpacing), (v) =>
        this.update({ letterSpacing: Number(v) }),
      ),
      select("行の長さ", [["24", "短い"], ["34", "ふつう"], ["44", "長い"]], String(s.width), (v) =>
        this.update({ width: Number(v) }),
      ),
      select("書体", Object.entries(FONTS).map(([id, f]) => [id, f.label]), s.font, (v) => this.update({ font: v as FontId })),
      select("背景", Object.entries(THEMES).map(([id, label]) => [id, label]), s.theme, (v) =>
        this.update({ theme: v as ThemeId }),
      ),
      select("表示", Object.entries(VIEWS).map(([id, label]) => [id, label]), s.view, (v) =>
        this.update({ view: v as ViewId }),
      ),
      select("ルビ", RUBY_LEVELS.map(([v, label]) => [String(v), label]), String(s.ruby), (v) =>
        this.update({ ruby: Number(v) }),
      ),
    );
    this.fixBtn = button("読みを直す", () => void this.openRubyEditor());
    this.fixBtn.hidden = s.ruby < 0;
    panel.append(this.fixBtn);
    // 状態は sr-only の role="status" で読み上げソフトに伝えるので、こちらは見た目だけ
    this.notice = el("span", { class: "notice", "aria-hidden": "true" });
    panel.append(this.notice);

    // 設定の開け閉め（狭い画面では本文の場所を空けるため最初は閉じる。WCAG 1.4.10）
    const open = innerWidth >= PANEL_OPEN_MIN.width && innerHeight >= PANEL_OPEN_MIN.height;
    const toggle = iconButton("⚙", "設定", () => {
      const expanded = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(expanded));
      panel.hidden = !expanded;
    });
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-controls", "yd-settings");
    panel.hidden = !open;
    row.append(toggle);

    this.metaEl = el("span", { class: "meta" });
    row.append(this.metaEl);
    bar.append(row, panel);
    return bar;
  }

  private async offerResume(resume: HTMLElement): Promise<void> {
    const saved = await loadProgress(this.key);
    if (!saved || saved.ratio < 0.03 || !this.scroller) return;
    const pct = Math.round(saved.ratio * 100);
    const go = button(`前回の続き（${pct}%）から読む`, () => {
      const sc = this.scroller!;
      sc.scrollTop = saved.ratio * (sc.scrollHeight - sc.clientHeight);
      this.setCursor(saved.item);
      resume.hidden = true;
    });
    const dismiss = button("はじめから", () => {
      resume.hidden = true;
    });
    resume.append(go, dismiss);
    resume.hidden = false;
  }

  // ---- 設定 ----

  private update(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    this.applySettings();
    if (patch.rate !== undefined) this.speaker?.setRate(patch.rate);
    if (patch.voice !== undefined) this.speaker?.setVoice(patch.voice);
    if (patch.view !== undefined) this.applyView();
    if (patch.font !== undefined) this.loadFont();
    if (patch.ruby !== undefined) void this.applyRubySetting();
    void saveSettings(this.settings);
  }

  /** 同梱の書体のうち、この画面で使う文字の分だけを読み込む */
  private loadFont(): void {
    if (this.dialog) void loadFontFor(this.settings.font, this.dialog.textContent ?? "");
  }

  private applySettings = (): void => {
    const d = this.dialog;
    if (!d) return;
    const s = this.settings;
    d.style.setProperty("--fs", `${s.fontSize}px`);
    d.style.setProperty("--lh", String(s.lineHeight));
    d.style.setProperty("--ls", `${s.letterSpacing}em`);
    d.style.setProperty("--w", `${s.width}em`);
    d.style.setProperty("--font", FONTS[s.font]?.stack ?? FONTS.ud.stack);
    const theme =
      s.theme !== "auto" ? s.theme : this.contrastMedia.matches ? "contrast" : this.media.matches ? "dark" : "light";
    d.dataset.theme = theme;
  };

  // ---- 読み上げ ----

  private togglePlay(): void {
    const sp = this.speaker;
    if (!sp) return;
    if (sp.state === "playing") sp.pause();
    else sp.play();
  }

  private onItem = (index: number): void => {
    const item = this.items[index];
    if (!item) return;
    this.cursor = index;
    this.setHighlight(item);
    if (this.sentenceView) this.renderFocus();
    else this.scrollIntoView(item);
    this.updateMeta();
    this.scheduleProgress();
  };

  private onState = (state: SpeakerState): void => {
    if (!this.playBtn || !this.playLabel) return;
    const playing = state === "playing";
    // 押すと何が起きるかをボタンの名前で示す（aria-pressed と名前の変化は併用しない）
    this.playLabel.textContent = playing ? "一時停止" : state === "paused" ? "続きを読む" : "読み上げ";
    this.playBtn.querySelector<HTMLElement>(".icon")!.dataset.icon = playing ? "❚❚" : "▶";
    this.playBtn.dataset.state = state;
    if (this.status) {
      this.status.textContent = playing ? "読み上げ中" : state === "paused" ? "一時停止しました" : "読み上げを終えました";
    }
    if (state === "idle") this.setHighlight(null);
  };

  /** 段落をクリックすると、そこから読む位置を移す */
  private onArticleClick = (e: Event): void => {
    const target = e.target as Element;
    if (target.closest("a")) return;
    const index = this.items.findIndex((i) => i.block === target || i.block.contains(target) || target.contains(i.block));
    if (index < 0) return;
    this.setCursor(index);
  };

  private setHighlight(item: ReadItem | null): void {
    const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    if (registry && typeof Highlight !== "undefined") {
      if (item && item.block.tagName !== "IMG") registry.set(HIGHLIGHT, new Highlight(item.range));
      else registry.delete(HIGHLIGHT);
    }
    this.activeBlock?.classList.remove("yd-active");
    this.activeBlock = item?.block;
    this.activeBlock?.classList.add("yd-active");
  }

  private scrollIntoView(item: ReadItem): void {
    const sc = this.scroller;
    if (!sc) return;
    const rect = item.range.getBoundingClientRect();
    const box = sc.getBoundingClientRect();
    // 画面の上下 1/4 より外に出たら、文が画面の3分の1あたりに来るように動かす
    if (rect.top < box.top + box.height * 0.15 || rect.bottom > box.bottom - box.height * 0.25) {
      sc.scrollTop += rect.top - box.top - box.height / 3;
    }
  }

  // ---- しおりと残り時間 ----

  private onScroll = (): void => {
    this.updateMeta();
    this.scheduleProgress();
  };

  private ratio(): number {
    if (this.sentenceView) return this.items.length > 1 ? this.cursor / (this.items.length - 1) : 1;
    const sc = this.scroller;
    if (!sc) return 0;
    const max = sc.scrollHeight - sc.clientHeight;
    return max > 0 ? Math.min(1, sc.scrollTop / max) : 1;
  }

  private updateMeta(): void {
    if (!this.metaEl) return;
    const left = Math.max(0, Math.ceil(this.totalMinutes * (1 - this.ratio())));
    this.metaEl.textContent = `約${this.totalMinutes}分・残り${left}分`;
  }

  private scheduleProgress(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.flushProgress(), 1000);
  }

  private flushProgress(): void {
    clearTimeout(this.saveTimer);
    if (!this.scroller) return;
    void saveProgress(this.key, { ratio: this.ratio(), item: this.cursor, at: Date.now() });
  }

  private onKeydown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      // 「読みを直す」欄の中では、その欄だけを閉じる
      if (this.rubyEdit && this.rubyEdit.contains(this.shadow?.activeElement ?? null)) this.closeRubyEditor(true);
      else this.close();
      return;
    }
    if (e.key === "Tab") this.trapFocus(e);
    // 1文ずつ表示では ← → で前後の文へ（選択肢を操作中は除く）
    if (this.sentenceView && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      if (this.shadow?.activeElement?.tagName === "SELECT") return;
      e.preventDefault();
      this.setCursor(this.cursor + (e.key === "ArrowRight" ? 1 : -1));
    }
  };

  /** Tab・Shift+Tab でダイアログの外に出ないようにする（WCAG 2.4.3） */
  private trapFocus(e: KeyboardEvent): void {
    const root = this.shadow;
    if (!root) return;
    const focusable = Array.from(
      root.querySelectorAll<HTMLElement>('button, select, a[href], [tabindex]:not([tabindex="-1"])'),
    ).filter((n) => !n.closest("[hidden]") && n.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    const current = root.activeElement;
    const inList = current instanceof HTMLElement && focusable.includes(current);
    if (e.shiftKey && (current === first || !inList)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (current === last || !inList)) {
      e.preventDefault();
      (inList ? first : focusable.find((n) => isAfter(n, current)) ?? first).focus();
    }
  }
}

// ---- 小さな DOM ヘルパー ----

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
  text?: string,
): HTMLElementTagNameMap[K] {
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

/** 記号は読み上げソフトに読ませない（「黒い四角」などと読まれるため） */
function iconButton(icon: string, label: string, onClick: () => void, position: "before" | "after" = "before"): HTMLButtonElement {
  const b = el("button", { type: "button" });
  // 記号は CSS で描く（DOM の文字にしないので、読み上げソフトにも色の検査にも本文として扱われない）
  const iconEl = el("span", { class: `icon icon-${position}`, "aria-hidden": "true", "data-icon": icon });
  const labelEl = el("span", { class: "label" }, label);
  if (position === "after") b.append(labelEl, iconEl);
  else b.append(iconEl, labelEl);
  b.addEventListener("click", onClick);
  return b;
}

/** a が b より後ろにあるか（b がなければ true） */
function isAfter(a: Node, b: Element | null): boolean {
  return !b || !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
}

function option(value: string, label: string): HTMLOptionElement {
  const o = el("option", { value }, label);
  return o;
}

function select(label: string, options: string[][], value: string, onChange: (v: string) => void): HTMLLabelElement {
  const wrap = el("label", {});
  const sel = el("select", {});
  sel.append(...options.map(([v, l]) => option(v!, l!)));
  sel.value = value;
  sel.addEventListener("change", () => onChange(sel.value));
  wrap.append(label, sel);
  return wrap;
}
