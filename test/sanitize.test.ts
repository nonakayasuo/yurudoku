import { describe, expect, test } from "bun:test";
import { sanitize } from "../src/lib/sanitize";

function clean(html: string, opts: { remove?: string[] } = {}): string {
  const box = document.createElement("div");
  box.innerHTML = html;
  const frag = sanitize(box, document, { baseUrl: "https://example.com/posts/1", ...opts });
  const out = document.createElement("div");
  out.append(frag);
  return out.innerHTML;
}

describe("sanitize", () => {
  test("スクリプトとイベント属性を持ち込まない", () => {
    const html = clean('<p onclick="x()">本文<script>alert(1)</script></p><img src="a.jpg" onerror="x()" alt="図">');
    expect(html).toBe('<p>本文</p><img src="https://example.com/posts/a.jpg" alt="図">');
  });

  test("javascript: のリンクは外す", () => {
    expect(clean('<p><a href="javascript:alert(1)">押す</a></p>')).toBe("<p><a>押す</a></p>");
  });

  test("リンクは絶対URLにして新しいタブで開く", () => {
    expect(clean('<p><a href="/b">次</a></p>')).toBe(
      '<p><a href="https://example.com/b" target="_blank" rel="noopener noreferrer">次</a></p>',
    );
  });

  test("記号だけの区切り線は <hr> にする（theLetter の *** など）", () => {
    expect(clean('<div class="delimiter"><div>***</div></div><p>━━━━━━</p><p>＊＊＊</p>')).toBe("<hr><hr><hr>");
  });

  test("文字を含む行は区切り線にしない", () => {
    expect(clean("<p>*** 注意 ***</p>")).toBe("<p>*** 注意 ***</p>");
  });

  test("意味のない入れ物は外し、文字を直接持つ div は段落にする", () => {
    expect(clean('<div class="item"><p class="paragraph">一</p></div><div>二</div>')).toBe("<p>一</p><p>二</p>");
  });

  test("hidden・aria-hidden・指定したセレクタの要素は除く", () => {
    expect(clean('<p hidden>隠し</p><p aria-hidden="true">飾り</p><div class="ad"><p>広告</p></div><p>本文</p>', { remove: [".ad"] })).toBe(
      "<p>本文</p>",
    );
  });

  test("遅延読み込みの画像は data-src を使い、src のない画像は捨てる", () => {
    expect(clean('<img data-src="/l.jpg" alt=""><img alt="なし">')).toBe('<img src="https://example.com/l.jpg" alt="">');
  });

  test("alt のない画像には「説明はありません」と付け、alt=\"\"（飾り）はそのまま", () => {
    expect(clean('<img src="/a.jpg"><img src="/b.jpg" alt="">')).toBe(
      '<img src="https://example.com/a.jpg" alt="画像（説明はありません）" data-missing-alt=""><img src="https://example.com/b.jpg" alt="">',
    );
  });

  test("空になった要素は残さない", () => {
    expect(clean("<p> </p><p><span></span></p><p>a<br>b</p>")).toBe("<p>a<br>b</p>");
  });
});
