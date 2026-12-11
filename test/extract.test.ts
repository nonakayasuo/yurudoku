import { describe, expect, test } from "bun:test";
import { extract } from "../src/lib/extract";

function page(html: string, url: string) {
  const doc = document.implementation.createHTMLDocument("t");
  doc.documentElement.innerHTML = html;
  const u = new URL(url);
  return { doc, loc: { hostname: u.hostname, pathname: u.pathname, href: u.href } };
}

function bodyHtml(frag: DocumentFragment): string {
  const div = document.createElement("div");
  div.append(frag);
  return div.innerHTML;
}

// 構造だけ実際のサイトに合わせた架空の記事（本文は作文）
describe("extract", () => {
  test("theLetter", () => {
    const { doc, loc } = page(
      `<head><title>t</title></head><body><main>
        <h1 class="text-xl">ゆるく読む話</h1><div class="mt-2 text-gray-500">リード文です。</div>
        <div class="web-post"><div class="jsonld-non-paywall">
          <div class="item"><p class="paragraph">一段落目。</p></div>
          <div class="item"><div class="delimiter"><div class="text-center">***</div></div></div>
          <div class="item item__header"><h2 class="text-2xl">見出し</h2></div>
          <div class="item"><img src="https://cdn.example/x.jpg" alt=""></div>
        </div></div>
      </main></body>`,
      "https://someone.theletter.jp/posts/123",
    );
    const ex = extract(doc, loc)!;
    expect(ex.source).toBe("theletter");
    expect(ex.title).toBe("ゆるく読む話");
    expect(ex.lead).toBe("リード文です。");
    expect(bodyHtml(ex.content)).toBe('<p>一段落目。</p><hr><h2>見出し</h2><img src="https://cdn.example/x.jpg" alt="">');
  });

  test("Substack（独自ドメインでも本文の構造で見分ける）", () => {
    const { doc, loc } = page(
      `<body><article><h1 class="post-title">Title</h1><h3 class="subtitle">Sub</h3>
        <div class="available-content"><div class="body markup">
          <p>Hello.</p>
          <div class="subscription-widget-wrap"><p>Subscribe now</p></div>
          <div class="captioned-image-container"><figure><a class="image-link" href="https://cdn/x.png"><picture><source srcset="x"><img src="https://cdn/x.png" alt="A chart"></picture></a><figcaption>Caption</figcaption></figure></div>
        </div></div></article></body>`,
      "https://news.example.com/p/hello",
    );
    const ex = extract(doc, loc)!;
    expect(ex.source).toBe("substack");
    expect(ex.title).toBe("Title");
    expect(ex.lead).toBe("Sub");
    const html = bodyHtml(ex.content);
    expect(html).not.toContain("Subscribe");
    expect(html).toContain('<img src="https://cdn/x.png" alt="A chart">');
    expect(html).toContain("<figcaption>Caption</figcaption>");
  });

  test("note", () => {
    const { doc, loc } = page(
      `<body><h1>noteの記事</h1><div data-name="body" id="note-body"><h3 name="a" id="a">はじめに</h3><p name="b" id="b">本文。</p></div></body>`,
      "https://note.com/someone/n/n123",
    );
    const ex = extract(doc, loc)!;
    expect(ex.source).toBe("note");
    expect(ex.title).toBe("noteの記事");
    expect(bodyHtml(ex.content)).toBe("<h3>はじめに</h3><p>本文。</p>");
  });

  test("対応していないサイトは Readability で推定する", () => {
    const para = "<p>" + "これは十分に長い本文の段落です。".repeat(20) + "</p>";
    const { doc, loc } = page(
      `<head><title>ブログ</title></head><body><nav>メニュー</nav><article><h1>ブログの記事</h1>${para}${para}</article></body>`,
      "https://blog.example.org/2026/12/post",
    );
    const ex = extract(doc, loc)!;
    expect(ex.source).toBe("readability");
    expect(bodyHtml(ex.content)).toContain("これは十分に長い本文の段落です。");
    expect(bodyHtml(ex.content)).not.toContain("メニュー");
  });

  test("記事と呼べない短いページは null", () => {
    const { doc, loc } = page(`<body><nav><a href="/">トップ</a></nav><p>短い文。</p></body>`, "https://example.org/x");
    expect(extract(doc, loc)).toBeNull();
  });
});
