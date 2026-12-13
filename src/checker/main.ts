import { cleanHtml } from "./clean";
import { checkDraft, SEVERITY_LABEL, type Finding, type Severity, type Stats } from "./rules";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const draft = $<HTMLDivElement>("draft");
const statusEl = $("status");
const statsEl = $("stats");
const findingsEl = $("findings");
const resultHeading = $("result-heading");

// 見本の画像（外のサイトから読み込まないよう、ページの中に持つ）
const IMG = (fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="200"><rect width="480" height="200" fill="${fill}"/></svg>`)}`;

// 見本の原稿（架空）。よくある直したいところを入れてある
const SAMPLE = `
<h2>今週のおしらせ</h2>
<p>こんにちは。今週は、新しい講座のご案内と、先日のイベントの報告をお届けします。</p>
<p>━━━━━━━━━━━━</p>
<h4>講座のご案内</h4>
<p>来月から始まる講座は、文章を書くのが苦手な人でも、毎日少しずつ書く習慣をつけられるように、短い課題を毎朝メールでお送りし、書いたものに講師が一言ずつ感想を返すという形で進めますので、気軽に参加していただければと思います。</p>
<p>申し込みは<a href="https://example.com/apply">こちら</a>から。定員は㉚名です。</p>
<p><img src="${IMG("#c9d6e8")}" alt="IMG_2034.jpg"></p>
<p><img src="${IMG("#e8d6c9")}"></p>
<p>・日時：毎週火曜</p>
<p>・場所：オンライン</p>
<p>会場　　　　東京都内</p>
<p>詳細は https://example.com/events/2026/12/writing-course-details-and-faq をご覧ください。</p>
<p><span style="color:red">締め切りは今週金曜です。</span></p>
<p>国際標準化機構規格準拠品質管理体制構築支援事業概要説明会開催決定。</p>
<p>ＡＩを使った新しい企画も準備中です🎉✨😊🙌</p>
<p>最後まで読んでくださり、ありがとうございました。薔薇の季節にまたお会いしましょう。</p>
`;

draft.addEventListener("paste", (e) => {
  const data = e.clipboardData;
  if (!data) return;
  e.preventDefault();
  const html = data.getData("text/html");
  const frag = html ? cleanHtml(html) : textToFragment(data.getData("text/plain"));
  insertAtCursor(frag);
  run();
});

$("run").addEventListener("click", () => run(true));
$("sample").addEventListener("click", () => {
  draft.replaceChildren(cleanHtml(SAMPLE));
  run(true);
});
$("clear").addEventListener("click", () => {
  draft.replaceChildren();
  statsEl.hidden = true;
  findingsEl.replaceChildren();
  statusEl.textContent = "原稿を消しました。";
  draft.focus();
});

function run(moveFocus = false): void {
  clearSpot();
  if (!(draft.textContent ?? "").trim() && !draft.querySelector("img")) {
    statsEl.hidden = true;
    findingsEl.replaceChildren();
    statusEl.textContent = "原稿が空です。貼り付けてから「調べる」を押してください。";
    return;
  }
  const { findings, stats } = checkDraft(draft);
  renderStats(stats);
  renderFindings(findings);
  const count = (s: Severity) => findings.filter((f) => f.severity === s).length;
  statusEl.textContent = findings.length
    ? `${findings.length} 件見つかりました（${SEVERITY_LABEL.must} ${count("must")}・${SEVERITY_LABEL.should} ${count("should")}・${SEVERITY_LABEL.tip} ${count("tip")}）。`
    : "気になるところは見つかりませんでした。";
  if (moveFocus) resultHeading.focus();
}

function renderStats(s: Stats): void {
  const items: [string, string][] = [
    ["文字数", `${s.chars.toLocaleString()} 字`],
    ["読む時間", `約 ${s.minutes} 分`],
    ["文の数", `${s.sentences}`],
    ["1文の平均", `${s.avgSentence} 字`],
    ["いちばん長い文", `${s.longestSentence} 字`],
    ["漢字の割合", `${Math.round(s.kanjiRatio * 100)}%`],
    ["見出し", `${s.headings}`],
    ["画像", `${s.images}`],
  ];
  statsEl.replaceChildren(
    ...items.map(([k, v]) => {
      const div = document.createElement("div");
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      div.append(dt, dd);
      return div;
    }),
  );
  statsEl.hidden = false;
}

function renderFindings(findings: Finding[]): void {
  if (!findings.length) {
    const p = document.createElement("p");
    p.className = "ok";
    p.textContent = "このチェックで見つかるところはありませんでした。画像の説明が内容に合っているかなど、目で見て確かめることも大切です。";
    findingsEl.replaceChildren(p);
    return;
  }
  const groups: Severity[] = ["must", "should", "tip"];
  const frag = document.createDocumentFragment();
  for (const sev of groups) {
    const list = findings.filter((f) => f.severity === sev);
    if (!list.length) continue;
    const section = document.createElement("section");
    section.className = "group";
    const h3 = document.createElement("h3");
    h3.textContent = `${SEVERITY_LABEL[sev]}（${list.length} 件）`;
    const ul = document.createElement("ul");
    ul.className = "findings";
    for (const f of list) ul.append(findingItem(f));
    section.append(h3, ul);
    frag.append(section);
  }
  findingsEl.replaceChildren(frag);
}

function findingItem(f: Finding): HTMLLIElement {
  const li = document.createElement("li");
  li.className = `finding ${f.severity}`;
  const h4 = document.createElement("h4");
  const badge = document.createElement("span");
  badge.className = "badge";
  badge.textContent = SEVERITY_LABEL[f.severity];
  h4.append(badge, f.title);
  const p = document.createElement("p");
  p.textContent = f.detail;
  li.append(h4, p);
  if (f.excerpt) {
    const q = document.createElement("blockquote");
    q.textContent = f.excerpt;
    li.append(q);
  }
  if (f.target) {
    const target = f.target;
    const go = document.createElement("button");
    go.type = "button";
    go.textContent = "原稿で見る";
    go.setAttribute("aria-label", `原稿で見る：${f.title}`);
    go.addEventListener("click", () => showSpot(target));
    li.append(go);
  }
  return li;
}

/** 原稿の該当箇所に印を付けて見せ、そこを選んだ状態で原稿へフォーカスを移す（すぐ直せるように） */
function showSpot(target: Element): void {
  clearSpot();
  if (!target.isConnected) {
    statusEl.textContent = "原稿が変わったため、その場所が見つかりません。もう一度「調べる」を押してください。";
    return;
  }
  target.classList.add("spot");
  target.scrollIntoView({ block: "center" });
  const range = document.createRange();
  range.selectNodeContents(target);
  if (target.tagName === "IMG") range.selectNode(target);
  draft.focus({ preventScroll: true });
  const sel = getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

function clearSpot(): void {
  for (const el of draft.querySelectorAll(".spot")) {
    el.classList.remove("spot");
    if (!el.getAttribute("class")) el.removeAttribute("class");
  }
}

function textToFragment(text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const block of text.replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    const p = document.createElement("p");
    block.split("\n").forEach((line, i) => {
      if (i) p.append(document.createElement("br"));
      p.append(line);
    });
    frag.append(p);
  }
  return frag;
}

function insertAtCursor(frag: DocumentFragment): void {
  const sel = getSelection();
  if (sel && sel.rangeCount && draft.contains(sel.anchorNode)) {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(frag);
    range.collapse(false);
  } else {
    draft.append(frag);
  }
}

// 編集したら、前の結果の印は外す
draft.addEventListener("input", clearSpot);
