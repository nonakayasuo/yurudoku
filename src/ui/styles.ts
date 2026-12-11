/**
 * テーマの色。本文（fg）とリンク（link）は背景に対して WCAG AAA（7:1 以上）、
 * ハイライト中の文字（hlfg 対 hl）も 7:1 以上、枠線（border）は 3:1 以上にする（test/contrast.test.ts で確認）。
 */
export const THEME_COLORS = {
  light: { bg: "#ffffff", fg: "#1a1a1a", muted: "#4a4a4a", link: "#0645ad", hl: "#ffe58a", hlfg: "#000000", bar: "#f2f2f2", border: "#8a8a8a" },
  sepia: { bg: "#f6efe1", fg: "#2b2118", muted: "#4d3f30", link: "#6b3500", hl: "#f3cf6a", hlfg: "#000000", bar: "#ebe2cd", border: "#8f7d5d" },
  dark: { bg: "#121212", fg: "#e8e6e3", muted: "#c2beb8", link: "#9cc0ff", hl: "#5a4a00", hlfg: "#ffffff", bar: "#1f1f1f", border: "#777777" },
  contrast: { bg: "#000000", fg: "#ffffff", muted: "#ffffff", link: "#ffeb3b", hl: "#ffeb3b", hlfg: "#000000", bar: "#000000", border: "#ffffff" },
} as const;

export type ConcreteTheme = keyof typeof THEME_COLORS;

export const themeVars = (c: (typeof THEME_COLORS)[ConcreteTheme]) =>
  Object.entries(c).map(([k, v]) => `--${k}: ${v};`).join(" ");

export const STYLES = /* css */ `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483647; display: block; }

.yd {
  --fs: 20px; --lh: 2; --ls: .05em; --w: 34em; --font: sans-serif;
  ${themeVars(THEME_COLORS.light)}
  position: absolute; inset: 0; display: flex; flex-direction: column;
  background: var(--bg); color: var(--fg); font-family: var(--font);
  -webkit-font-smoothing: antialiased;
}
.yd[data-theme="sepia"] { ${themeVars(THEME_COLORS.sepia)} }
.yd[data-theme="dark"] { ${themeVars(THEME_COLORS.dark)} }
.yd[data-theme="contrast"] { ${themeVars(THEME_COLORS.contrast)} }

.bar {
  padding: .5rem 1rem; background: var(--bar); border-bottom: 1px solid var(--border);
  font: 14px/1.4 system-ui, -apple-system, "Hiragino Sans", sans-serif; letter-spacing: 0;
  /* 拡大したときに設定が画面を占領しないよう、ツールバー自体をスクロールできるようにする */
  max-height: 60vh; overflow-y: auto;
}
.row, .panel { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
.panel { margin-top: .5rem; padding-top: .5rem; border-top: 1px solid var(--border); }
.panel[hidden] { display: none; }
.icon { display: inline-block; }
.icon-before { margin-right: .35em; }
.icon-after { margin-left: .35em; }
.icon::before { content: attr(data-icon); content: attr(data-icon) / ""; }
.bar label { display: inline-flex; gap: .25rem; align-items: center; }
.bar select, .bar button {
  font: inherit; color: var(--fg); background: var(--bg);
  border: 1px solid var(--border); border-radius: 6px; padding: .25rem .6rem; min-height: 36px; cursor: pointer;
}
.bar button.primary { font-weight: 700; min-width: 7.5em; }
.bar button[data-state="playing"], .bar button[aria-expanded="true"] { background: var(--fg); color: var(--bg); }
.meta { color: var(--muted); margin-left: auto; }
:focus-visible { outline: 3px solid var(--link); outline-offset: 2px; }
/* プログラムでフォーカスを置くだけの要素（操作する部品ではない）には枠を出さない */
.yd:focus, .content h1:focus { outline: none; }

.scroll { flex: 1; overflow: auto; scroll-behavior: smooth; }
.content {
  box-sizing: content-box; max-width: var(--w); margin: 0 auto; padding: 2rem 1.25rem 8rem;
  font-size: var(--fs); line-height: var(--lh); letter-spacing: var(--ls);
  line-break: strict; overflow-wrap: anywhere; font-kerning: none;
}
.content h1 { font-size: 1.5em; line-height: 1.45; margin: 0 0 .5em; }
.content h2 { font-size: 1.25em; line-height: 1.5; margin: 2em 0 .75em; }
.content h3, .content h4 { font-size: 1.1em; line-height: 1.5; margin: 1.75em 0 .5em; }
.content p, .content ul, .content ol, .content blockquote, .content figure, .content table, .content pre { margin: 0 0 1.25em; }
.content blockquote { padding-left: 1em; border-left: 4px solid var(--border); color: var(--muted); }
.content img { display: block; max-width: 100%; height: auto; margin: 1em auto; border-radius: 4px; }
.content figure { margin-left: 0; margin-right: 0; }
.content figcaption { font-size: .85em; color: var(--muted); text-align: center; }
.content a { color: var(--link); text-underline-offset: .2em; }
.content hr { border: 0; border-top: 2px solid var(--border); width: 30%; margin: 2.5em auto; }
.content table { border-collapse: collapse; font-size: .9em; }
.content td, .content th { border: 1px solid var(--border); padding: .25em .5em; }
.content pre { white-space: pre-wrap; font-size: .85em; }
.lead { color: var(--muted); font-size: .95em; }
.content ruby, .focus-text ruby { ruby-position: over; }
.content rt, .focus-text rt { font-size: .5em; line-height: 1; letter-spacing: 0; user-select: none; }
.ruby-note { color: var(--muted); font-size: .75em; }
.notice { color: var(--muted); }
.byline { color: var(--muted); font-size: .8em; margin-bottom: 2em; }
.source { margin-top: 4em; padding-top: 1em; border-top: 1px solid var(--border); color: var(--muted); font-size: .75em; line-height: 1.8; }

.content p, .content li, .content h2, .content h3, .content blockquote { cursor: text; }

::highlight(yurudoku-current) { background-color: var(--hl); color: var(--hlfg); }
/* CSS Custom Highlight API がない環境と画像の代替表示 */
.yd.no-highlight .yd-active { background-color: var(--hl); color: var(--hlfg); }
img.yd-active { outline: 4px solid var(--hl); outline-offset: 4px; }

.resume {
  position: sticky; top: 0; z-index: 1; display: flex; gap: .5rem; justify-content: center; align-items: center;
  padding: .5rem; background: var(--bar); border-bottom: 1px solid var(--border);
  font: 14px/1.4 system-ui, -apple-system, "Hiragino Sans", sans-serif;
}
.resume button { font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--border); border-radius: 6px; padding: .25rem .75rem; min-height: 36px; cursor: pointer; }
.resume[hidden] { display: none; }

.focus {
  box-sizing: border-box; max-width: var(--w); min-height: 100%; margin: 0 auto; padding: 2rem 1.25rem;
  display: flex; flex-direction: column; justify-content: center; gap: 1.25rem;
}
.focus[hidden] { display: none; }
.focus-count, .focus-hint { margin: 0; text-align: center; color: var(--muted); font: 14px/1.5 system-ui, -apple-system, "Hiragino Sans", sans-serif; }
.focus-text { font-size: calc(var(--fs) * 1.4); line-height: var(--lh); letter-spacing: var(--ls); line-break: strict; overflow-wrap: anywhere; }
.focus-text p { margin: 0; }
.focus-text img { display: block; max-width: 100%; height: auto; margin: 0 auto; }
.focus-text a { color: var(--link); }
.focus-nav { display: flex; gap: .75rem; justify-content: center; }
.focus-nav button {
  font: 16px/1.4 system-ui, -apple-system, "Hiragino Sans", sans-serif; color: var(--fg); background: var(--bg);
  border: 1px solid var(--border); border-radius: 8px; padding: .5rem 1.25rem; min-height: 44px; cursor: pointer;
}

.empty { max-width: 32em; margin: 4rem auto; padding: 0 1.25rem; font-size: 18px; line-height: 1.9; }

.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (prefers-reduced-motion: reduce) { .scroll { scroll-behavior: auto; } }
@media (max-width: 640px) {
  .bar { padding: .5rem; }
  .bar button.primary { min-width: 0; }
  .meta { margin-left: 0; width: 100%; }
}
/* Windows のハイコントラスト（強制カラー）では OS の色に任せる */
@media (forced-colors: active) {
  ::highlight(yurudoku-current) { background-color: Highlight; color: HighlightText; }
  .yd.no-highlight .yd-active { background-color: Highlight; color: HighlightText; forced-color-adjust: none; }
  .bar button[data-state="playing"], .bar button[aria-expanded="true"] { border-width: 3px; }
}
`;
