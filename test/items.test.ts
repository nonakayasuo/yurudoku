import { describe, expect, test } from "bun:test";
import { collectItems, indexText } from "../src/lib/items";

function root(html: string): HTMLElement {
  const div = document.createElement("div");
  div.innerHTML = html;
  document.body.replaceChildren(div);
  return div;
}

describe("collectItems", () => {
  test("段落を文に分け、太字やリンクをまたいでも範囲が合う", () => {
    const r = root("<p>これは<b>太字</b>です。<a href='#'>リンク</a>もある。</p>");
    const items = collectItems(r);
    expect(items.map((i) => i.text)).toEqual(["これは太字です。", "リンクもある。"]);
    expect(items.map((i) => i.range.toString())).toEqual(["これは太字です。", "リンクもある。"]);
  });

  test("代替テキストのある画像は「画像：」として読み、ない画像は飛ばす", () => {
    const r = root("<p>前。</p><img src='a' alt='猫の写真'><img src='b' alt=''><img src='c' alt='画像（説明はありません）' data-missing-alt><p>後。</p>");
    expect(collectItems(r).map((i) => i.text)).toEqual(["前。", "画像：猫の写真", "後。"]);
  });

  test("入れ子のリストで親の文を落とさず、二重にも数えない", () => {
    const r = root("<ul><li>親の項目<ul><li>子の項目</li></ul></li></ul>");
    expect(collectItems(r).map((i) => i.text)).toEqual(["親の項目", "子の項目"]);
  });

  test("<br> は文の区切りになる", () => {
    const r = root("<p>一行目<br>二行目</p>");
    expect(collectItems(r).map((i) => i.text)).toEqual(["一行目", "二行目"]);
  });

  test("URL は読み上げ用の文では置き換えるが、ハイライトの範囲は元のまま", () => {
    const r = root("<p>ここ https://example.com を見て。</p>");
    const [item] = collectItems(r);
    expect(item!.text).toBe("ここ （リンク） を見て。");
    expect(item!.range.toString()).toBe("ここ https://example.com を見て。");
  });
});

test("段落・見出し・画像の切れ目に間を置き、同じ段落の文の間には置かない", () => {
  const r = root("<h2>見出し</h2><p>一文目。二文目。</p><p>次の段落。</p><img src='a' alt='図'><p>後。</p>");
  expect(collectItems(r).map((i) => [i.text, i.pause])).toEqual([
    ["見出し", 0],
    ["一文目。", 700],
    ["二文目。", 0],
    ["次の段落。", 350],
    ["画像：図", 450],
    ["後。", 450],
  ]);
});

test("indexText はルビの読みを含めない", () => {
  const r = root("<p><ruby>漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby>を読む</p>");
  expect(indexText(r.querySelector("p")!).text).toBe("漢字を読む");
});
