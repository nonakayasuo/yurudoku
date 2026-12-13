import { expect, test } from "bun:test";
import { cleanHtml } from "../src/checker/clean";
import { checkDraft } from "../src/checker/rules";

function draft(html: string): HTMLDivElement {
  const div = document.createElement("div");
  div.append(cleanHtml(html));
  return div;
}
const rules = (html: string) => checkDraft(draft(html)).findings.map((f) => f.rule);

test("画像の説明：なし・空・ファイル名", () => {
  expect(rules('<p><img src="https://a.test/x.jpg"></p>')).toContain("img-alt");
  expect(rules('<p><img src="https://a.test/x.jpg" alt=""></p>')).toContain("img-alt-empty");
  expect(rules('<p><img src="https://a.test/x.jpg" alt="IMG_2034.jpg"></p>')).toContain("img-alt-generic");
  expect(rules('<p><img src="https://a.test/x.jpg" alt="画像"></p>')).toContain("img-alt-generic");
  expect(rules('<p><img src="https://a.test/x.jpg" alt="桜の下で本を読む人"></p>')).toEqual([]);
});

test("リンク：「こちら」・文字なし・長い URL", () => {
  expect(rules('<p><a href="https://a.test">こちら</a></p>')).toContain("link-text");
  expect(rules('<p><a href="https://a.test"></a></p>')).toContain("link-empty");
  expect(rules('<p><a href="https://a.test/x">https://example.com/events/2026/12/writing-course</a></p>')).toContain("link-url");
  expect(rules('<p><a href="https://a.test">申し込みページ</a></p>')).toEqual([]);
});

test("見出し：空・レベルの飛び・長文なのに見出しなし", () => {
  expect(rules("<h2></h2>")).toContain("heading-empty");
  expect(rules("<h2>大</h2><h4>小</h4>")).toContain("heading-skip");
  expect(rules(`<p>${"あ".repeat(1600)}</p>`)).toContain("no-heading");
  expect(rules(`<h2>見出し</h2><p>${"あ".repeat(200)}。</p>`)).not.toContain("no-heading");
});

test("長い文・長い段落・漢字の多い文", () => {
  const long = "今日は".repeat(45) + "。";
  const r = checkDraft(draft(`<p>${long}</p>`)).findings;
  expect(r.find((f) => f.rule === "long-sentence")?.severity).toBe("should");
  expect(rules(`<p>${"短い文です。".repeat(60)}</p>`)).toContain("long-paragraph");
  expect(rules("<p>国際標準化機構規格準拠品質管理体制構築支援事業概要説明会開催決定。</p>")).toContain("kanji-dense");
  expect(rules("<p>短い文です。わかりやすい。</p>")).toEqual([]);
});

test("記号の区切り線・手書きの箇条書き・特殊な文字・空白でそろえる", () => {
  expect(rules("<p>━━━━━━</p>")).toContain("decorative");
  expect(rules("<p>・りんご</p><p>・みかん</p>")).toContain("manual-list");
  expect(rules("<p>・りんご</p>")).not.toContain("manual-list");
  expect(rules("<p>定員は㉚名です。</p>")).toContain("special-char");
  expect(rules("<p>会場　　　東京</p>")).toContain("layout-space");
});

test("全角の英字・絵文字の多い段落", () => {
  expect(rules("<p>ＡＩの話です。</p>")).toContain("fullwidth-alnum");
  expect(rules("<p>１２月の話です。</p>")).not.toContain("fullwidth-alnum");
  expect(rules("<p>楽しかった🎉🎉✨😊</p>")).toContain("emoji");
  expect(rules("<p>楽しかった🎉</p>")).not.toContain("emoji");
});

test("常用漢字外・見出しのない表・色だけの強調", () => {
  const f = checkDraft(draft("<p>薔薇が咲いた。</p>")).findings.find((x) => x.rule === "non-jouyou");
  expect(f?.detail).toContain("薔・薇");
  expect(rules("<table><tr><td>1</td></tr></table>")).toContain("table-header");
  expect(rules("<table><tr><th>名前</th></tr><tr><td>1</td></tr></table>")).not.toContain("table-header");
  expect(rules('<p><span style="color:red">大事</span></p>')).toContain("color-only");
});

test("cleanHtml：スクリプトや危ない URL は捨て、alt や href は残す", () => {
  const d = draft('<p onclick="x()">本文<script>alert(1)</script><a href="javascript:alert(1)">a</a><a href="https://a.test">b</a><img src="x" alt="説明"></p>');
  expect(d.innerHTML).toBe('<p>本文<a>a</a><a href="https://a.test">b</a><img alt="説明"></p>');
});

test("数字：文字数・文の数・漢字の割合", () => {
  const { stats } = checkDraft(draft("<h2>見出し</h2><p>今日は晴れ。明日は雨。</p>"));
  expect(stats.sentences).toBe(2);
  expect(stats.headings).toBe(1);
  expect(stats.chars).toBeGreaterThan(0);
  expect(stats.kanjiRatio).toBeGreaterThan(0);
});
