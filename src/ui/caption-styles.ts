import { THEME_COLORS, themeVars } from "./styles";

/** 字幕・歌詞パネル。動画や再生画面を隠さないよう、右側（狭い画面では下側）に置く */
export const CAPTION_STYLES = /* css */ `
:host {
  all: initial; position: fixed; z-index: 2147483646; display: block;
  top: 56px; right: 0; bottom: 0; width: min(440px, 100vw);
}
@media (max-width: 1000px) {
  :host { top: auto; left: 0; width: auto; height: 45vh; }
}
/* 全画面では上のバーがないので上まで使う */
:host([data-fullscreen]) { top: 0; }
/* 全文をたたんだときは、見出しといまの字幕の高さだけ */
:host([data-compact]) { bottom: auto; height: auto; }
@media (max-width: 1000px) {
  :host([data-compact]) { top: auto; bottom: 0; }
}
.list[hidden] { display: none; }
.editwrap { flex: none; max-height: 60%; overflow: auto; padding: .75rem .75rem 0; }
/* Spotify は上に検索バー、下に再生バーがあるので、そのあいだに置く */
:host([data-site="spotify"]) { top: 64px; bottom: 96px; }
@media (max-width: 1000px) {
  :host([data-site="spotify"]) { top: auto; bottom: 96px; height: 40vh; }
  :host([data-site="spotify"][data-compact]) { height: auto; }
}
:host([data-site="spotify"][data-fullscreen]) { top: 0; bottom: 0; }
.yp { max-height: 100%; }

.yp {
  --fs: 20px; --lh: 2; --ls: .05em; --font: sans-serif;
  ${themeVars(THEME_COLORS.light)}
  box-sizing: border-box; height: 100%; display: flex; flex-direction: column;
  background: var(--bg); color: var(--fg); font-family: var(--font);
  border-left: 1px solid var(--border); box-shadow: -4px 0 16px rgb(0 0 0 / .15);
}
.yp[data-theme="sepia"] { ${themeVars(THEME_COLORS.sepia)} }
.yp[data-theme="dark"] { ${themeVars(THEME_COLORS.dark)} }
.yp[data-theme="contrast"] { ${themeVars(THEME_COLORS.contrast)} }

.head, .panel, .follow {
  display: flex; flex-wrap: wrap; gap: .5rem; align-items: center;
  padding: .5rem .75rem; background: var(--bar); border-bottom: 1px solid var(--border);
  font: 14px/1.4 system-ui, -apple-system, "Hiragino Sans", sans-serif; letter-spacing: 0;
}
.panel[hidden], .follow[hidden], .panel label[hidden] { display: none; }
.head h2 { margin: 0 auto 0 0; font-size: 16px; }
.head h2:focus { outline: none; }
.head label, .panel label { display: inline-flex; gap: .25rem; align-items: center; }
button, select {
  font: inherit; color: var(--fg); background: var(--bg);
  border: 1px solid var(--border); border-radius: 6px; padding: .25rem .6rem; min-height: 36px; cursor: pointer;
}
button[aria-expanded="true"] { background: var(--fg); color: var(--bg); }
:focus-visible { outline: 3px solid var(--link); outline-offset: 2px; }
.icon { display: inline-block; }
.icon-before { margin-right: .35em; }
.icon::before { content: attr(data-icon); content: attr(data-icon) / ""; }
.muted { color: var(--muted); }

/* いまの字幕を大きく */
.now {
  min-height: 4.5em; padding: .75rem 1rem; border-bottom: 1px solid var(--border);
  font-size: calc(var(--fs) * 1.25); line-height: 1.7; letter-spacing: var(--ls);
  line-break: strict; overflow-wrap: anywhere;
}
.now.note { font-size: 15px; line-height: 1.7; letter-spacing: 0; }
.now:empty::before { content: attr(data-empty); color: var(--muted); font-size: .7em; }

.list {
  flex: 1; overflow: auto; padding: .75rem 1rem 3rem;
  font-size: var(--fs); line-height: var(--lh); letter-spacing: var(--ls); line-break: strict; overflow-wrap: anywhere;
}
.para { margin: 0 0 1em; }
.time {
  min-height: 28px; padding: 0 .4em; margin-right: .4em; font-size: 13px; letter-spacing: 0;
  font-variant-numeric: tabular-nums; vertical-align: .1em;
}
.cue { cursor: pointer; border-radius: 3px; }
.cue:hover { text-decoration: underline; text-underline-offset: .2em; }
.cue.current { background: var(--hl); color: var(--hlfg); }
rt { font-size: .5em; line-height: 1; letter-spacing: 0; user-select: none; }
.message { padding: 1rem; font-size: 16px; line-height: 1.8; }
.list > button.action { margin: 0 1rem 1rem; font-weight: bold; }
.list:focus { outline: none; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (forced-colors: active) {
  .cue.current { background: Highlight; color: HighlightText; forced-color-adjust: none; }
}
`;
