import { normalizeReading, type Overrides, type WordReading } from "../lib/ruby-overrides";

/** 「読みを直す」の見た目。記事の画面と字幕パネルの両方の style に足す */
export const RUBY_EDITOR_STYLES = /* css */ `
.rubyedit {
  margin: 0 0 1.5rem; padding: 1rem; border: 2px solid var(--border); border-radius: 8px;
  background: var(--bg); color: var(--fg);
  font: 16px/1.7 system-ui, -apple-system, "Hiragino Sans", sans-serif; letter-spacing: 0;
}
.rubyedit h2 { margin: 0 0 .5rem; font-size: 18px; }
.rubyedit h2:focus { outline: none; }
.rubyedit p { margin: 0 0 .75rem; }
.rubyedit .words { max-height: 50vh; overflow: auto; margin-bottom: .75rem; }
.rubyedit table { border-collapse: collapse; width: 100%; }
.rubyedit th, .rubyedit td { border-bottom: 1px solid var(--border); padding: .35rem .5rem; text-align: left; vertical-align: middle; }
.rubyedit thead th { position: sticky; top: 0; background: var(--bar); }
.rubyedit tbody th { font-size: 20px; font-weight: normal; }
.rubyedit input[type="text"] {
  font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--border);
  border-radius: 6px; padding: .3rem .5rem; min-height: 36px; width: 12em; max-width: 100%; box-sizing: border-box;
}
.rubyedit input[aria-invalid="true"] { border: 2px solid currentColor; outline: 2px dashed var(--link); }
.rubyedit .tag { font-size: 13px; color: var(--muted); margin-left: .5em; }
.rubyedit fieldset { border: 1px solid var(--border); border-radius: 6px; margin: 0 0 .75rem; padding: .5rem .75rem; }
.rubyedit fieldset label { display: inline-flex; gap: .35rem; align-items: center; margin: 0 .75rem .35rem 0; }
.rubyedit .actions { display: flex; flex-wrap: wrap; gap: .5rem; }
.rubyedit .error { font-weight: bold; }
.rubyedit .error:empty { display: none; }
.rubyedit button {
  font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--border);
  border-radius: 6px; padding: .25rem .75rem; min-height: 36px; cursor: pointer;
}
.rubyedit :focus-visible { outline: 3px solid var(--link); outline-offset: 2px; }
.rubyedit [hidden], button[hidden] { display: none !important; }
`;

interface Options {
  words: WordReading[];
  overrides: Overrides;
  /** 保存した直し（語 → 読み）を返す */
  onSave(overrides: Overrides): void;
  onClose(): void;
}

let uid = 0;

/**
 * ルビの読みを直す欄。ルビを振った語の一覧と、読みの入力欄を出す。
 * 空にした語にはルビを付けない。一覧にない語（人名が分かれてしまうときなど）は「語を追加」から入れる。
 */
export function rubyEditor({ words, overrides, onSave, onClose }: Options): HTMLElement {
  const id = `yd-rubyedit-${++uid}`;
  const section = el("section", { class: "rubyedit", "aria-labelledby": `${id}-h` });
  const heading = el("h2", { id: `${id}-h`, tabindex: "-1" }, "読みを直す");
  const hint = el(
    "p",
    {},
    "自動で付けた読みがまちがっていたら、直して「保存」を押してください。読みを空にすると、その語にはルビを付けません。直した読みは、ほかのページや字幕でも使います。",
  );
  const error = el("p", { class: "error", role: "alert", id: `${id}-err` });

  // 一覧：この画面でルビを振った語＋前に直した語
  const rows = new Map<string, { input: HTMLInputElement; auto: string; reset?: HTMLButtonElement }>();
  const tbody = el("tbody", {});
  const addRow = (word: string, reading: string, fixed: boolean, first = false) => {
    if (rows.has(word)) {
      const row = rows.get(word)!;
      row.input.value = reading;
      row.input.focus();
      return;
    }
    const tr = el("tr", {});
    const input = el("input", { type: "text", lang: "ja", autocomplete: "off", spellcheck: "false" }) as HTMLInputElement;
    input.value = reading;
    input.setAttribute("aria-label", `「${word}」の読み`);
    const td = el("td", {});
    td.append(input);
    let reset: HTMLButtonElement | undefined;
    if (fixed) {
      td.append(el("span", { class: "tag" }, "直した読み"));
      reset = button("自動に戻す", () => {
        rows.delete(word);
        tr.remove();
        removed.add(word);
        heading.focus();
      });
      reset.setAttribute("aria-label", `「${word}」を自動の読みに戻す`);
      td.append(" ", reset);
    }
    tr.append(el("th", { scope: "row", lang: "ja" }, word), td);
    if (first) tbody.prepend(tr);
    else tbody.append(tr);
    rows.set(word, { input, auto: fixed ? "\u0000" : reading, reset });
  };
  const removed = new Set<string>();
  for (const w of words) addRow(w.word, overrides[w.word] ?? w.reading, w.word in overrides);
  for (const [word, reading] of Object.entries(overrides)) if (!rows.has(word)) addRow(word, reading, true);

  const table = el("table", {});
  table.append(el("caption", { class: "sr-only" }, "ルビを振った語と読み"));
  const thead = el("thead", {});
  const htr = el("tr", {});
  htr.append(el("th", { scope: "col" }, "語"), el("th", { scope: "col" }, "読み"));
  thead.append(htr);
  table.append(thead, tbody);
  const list = el("div", { class: "words", tabindex: "0", role: "region", "aria-label": "語の一覧" });
  list.append(table);
  const empty = el("p", {}, "この画面には、ルビを振った語がまだありません。下の「語を追加」から入れられます。");
  empty.hidden = rows.size > 0;

  // 語を追加
  const fs = el("fieldset", {});
  fs.append(el("legend", {}, "語を追加"));
  const newWord = el("input", { type: "text", lang: "ja", autocomplete: "off" }) as HTMLInputElement;
  const newReading = el("input", { type: "text", lang: "ja", autocomplete: "off" }) as HTMLInputElement;
  const l1 = el("label", {});
  l1.append("語", newWord);
  const l2 = el("label", {});
  l2.append("読み", newReading);
  const add = button("追加", () => {
    const word = newWord.value.trim();
    const reading = normalizeReading(newReading.value);
    if (!word) return showError("追加する語を入れてください。", newWord);
    if (reading === null) return showError("読みは、ひらがなかカタカナで入れてください。", newReading);
    clearError();
    removed.delete(word);
    addRow(word, reading, false, true);
    rows.get(word)!.auto = "\u0000"; // 追加した語は必ず保存する
    empty.hidden = true;
    newWord.value = newReading.value = "";
    newWord.focus();
  });
  fs.append(l1, l2, add);

  const save = button("保存してルビを付け直す", () => {
    const next: Overrides = { ...overrides };
    for (const word of removed) delete next[word];
    for (const [word, row] of rows) {
      const reading = normalizeReading(row.input.value);
      if (reading === null) return showError(`「${word}」の読みは、ひらがなかカタカナで入れてください。`, row.input);
      if (row.auto === "\u0000" || reading !== row.auto) next[word] = reading;
    }
    clearError();
    onSave(next);
  });
  const cancel = button("やめる", onClose);
  const actions = el("div", { class: "actions" });
  actions.append(save, cancel);

  section.append(heading, hint, empty, list, fs, error, actions);
  section.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  });

  function showError(message: string, input: HTMLInputElement): void {
    for (const r of rows.values()) r.input.removeAttribute("aria-invalid");
    newWord.removeAttribute("aria-invalid");
    newReading.removeAttribute("aria-invalid");
    error.textContent = message;
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", error.id);
    input.focus();
  }
  function clearError(): void {
    error.textContent = "";
    for (const r of rows.values()) r.input.removeAttribute("aria-invalid");
    newWord.removeAttribute("aria-invalid");
    newReading.removeAttribute("aria-invalid");
  }
  return section;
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
