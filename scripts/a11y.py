#!/usr/bin/env python3
"""
ゆる読モードの画面が WCAG 2.2 AA を満たしているかを確かめる。

1. axe-core（axe DevTools と同じ検査エンジン）で、4つの背景・各状態（読み上げ中、続きから、本文なし、設定を閉じた状態）を検査する
2. axe では分からないものを自前で確かめる
   - 2.1.1 / 2.1.2 キーボードだけで全部操作でき、ダイアログの外にフォーカスが出ない
   - 2.4.7 / 2.4.11 フォーカスが見える
   - 2.4.3 閉じたあと、開く前の場所にフォーカスが戻る
   - 1.4.10 幅 320px・高さ 256px（1280×1024 を 400% に拡大した状態）でも横スクロールなしで読める
   - 1.4.12 文字の間隔を広げても切れない
   - 2.5.8 押せるものは 24×24px 以上

記事は test/fixtures の架空のページを theLetter の URL として見せる（ネットにはつながない）。

使い方:
  bun run build
  python3 scripts/a11y.py            # 違反があれば終了コード 1
  python3 scripts/a11y.py --out DIR  # スクリーンショットも保存
"""
import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ARTICLE_URL = "https://demo.theletter.jp/posts/a11y-fixture"
EMPTY_URL = "https://example.org/no-article"
# 同梱ファイル（書体・辞書）は dist から配る。拡張の外なので content.js にこの場所を教える
ASSET_BASE = "https://yurudoku-assets.test/"
MIME = {".woff2": "font/woff2", ".json": "application/json", ".gz": "application/octet-stream"}
WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

CONTENT = (ROOT / "dist" / "content.js").read_text()
AXE = (ROOT / "node_modules" / "axe-core" / "axe.min.js").read_text()
FIXTURES = {
    ARTICLE_URL: (ROOT / "test" / "fixtures" / "theletter-article.html").read_text(),
    EMPTY_URL: (ROOT / "test" / "fixtures" / "no-article.html").read_text(),
}

problems: list[str] = []


def fail(msg: str) -> None:
    problems.append(msg)
    print(f"  ✗ {msg}")


def ok(msg: str) -> None:
    print(f"  ✓ {msg}")


def new_page(browser, width=1100, height=850) -> Page:
    page = browser.new_page(viewport={"width": width, "height": height}, locale="ja-JP")
    def serve(route):
        url = route.request.url.split("?")[0]
        if url.startswith(ASSET_BASE):
            path = ROOT / "dist" / url[len(ASSET_BASE):]
            if not path.is_file():
                return route.fulfill(status=404, body="")
            return route.fulfill(status=200, body=path.read_bytes(),
                                 content_type=MIME.get(path.suffix, "application/octet-stream"))
        if url.endswith(".svg"):
            fill = "#ccd" if "blue" in url else "#dcc"
            svg = f"<svg xmlns='http://www.w3.org/2000/svg' width='600' height='160'><rect width='600' height='160' fill='{fill}'/></svg>"
            return route.fulfill(status=200, content_type="image/svg+xml", body=svg)
        route.fulfill(status=200, content_type="text/html; charset=utf-8",
                      body=FIXTURES.get(url, "<!DOCTYPE html><title>404</title>"))
    page.route("https://**/*", serve)
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page._yd_errors = errors  # type: ignore[attr-defined]
    return page


def open_reader(page: Page, url=ARTICLE_URL, settings: dict | None = None) -> None:
    page.goto(url)
    if settings is not None:
        page.evaluate("s => localStorage.setItem('yurudoku:settings', JSON.stringify(s))", settings)
    page.evaluate("b => { window.__YURUDOKU_ASSET_BASE__ = b }", ASSET_BASE)
    page.evaluate(CONTENT)
    page.wait_for_selector("yurudoku-reader")
    page.wait_for_timeout(300)


def run_axe(page: Page, label: str) -> None:
    page.evaluate(AXE)
    result = page.evaluate(
        """async (tags) => {
          const r = await axe.run({ include: [['yurudoku-reader']] }, { runOnly: { type: 'tag', values: [...tags, 'best-practice'] } });
          const pick = (v) => ({ id: v.id, impact: v.impact, tags: v.tags, help: v.help,
                                 nodes: v.nodes.slice(0, 5).map(n => ({ target: n.target, summary: n.failureSummary })) });
          return { violations: r.violations.map(pick), incomplete: r.incomplete.map(pick), passes: r.passes.length };
        }""",
        WCAG_TAGS,
    )
    wcag = [v for v in result["violations"] if any(t in WCAG_TAGS for t in v["tags"])]
    advice = [v for v in result["violations"] if v not in wcag]
    if wcag:
        for v in wcag:
            fail(f"[axe:{label}] {v['id']}（{v['impact']}）{v['help']} → {json.dumps(v['nodes'], ensure_ascii=False)}")
    else:
        ok(f"[axe:{label}] WCAG 違反なし（合格したルール {result['passes']} 件）")
    for v in advice:
        print(f"  △ [axe:{label}] 推奨: {v['id']} {v['help']} {json.dumps(v['nodes'][:2], ensure_ascii=False)}")
    for v in result["incomplete"]:
        print(f"  ? [axe:{label}] 要目視: {v['id']} {v['help']} {json.dumps([n['target'] for n in v['nodes']], ensure_ascii=False)}")


def check_keyboard(page: Page) -> None:
    page.goto(ARTICLE_URL)
    page.evaluate("() => { const a = document.querySelector('header a'); a.focus(); }")
    page.evaluate(CONTENT)
    page.wait_for_selector("yurudoku-reader")
    page.wait_for_timeout(300)

    seen: list[str] = []
    for _ in range(60):
        page.keyboard.press("Tab")
        info = page.evaluate(
            """() => {
              const host = document.querySelector('yurudoku-reader');
              const outside = document.activeElement !== host;
              const el = host.shadowRoot.activeElement;
              if (!el) return { outside, label: null };
              const cs = getComputedStyle(el);
              const r = el.getBoundingClientRect();
              const visible = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2;
              const name = el.getAttribute('aria-label') || el.closest('label')?.textContent?.trim().slice(0, 12) || el.textContent.trim().slice(0, 20);
              return { outside, label: `${el.tagName.toLowerCase()}:${name}`, visible, w: r.width, h: r.height, inline: cs.display === 'inline' };
            }"""
        )
        if info["outside"]:
            fail(f"[keyboard] Tab でダイアログの外にフォーカスが出た（{len(seen)} 回目のあと）")
            break
        label = info["label"]
        if label is None:
            continue
        if not info["visible"]:
            fail(f"[keyboard] フォーカスが見えない: {label}")
        if not info["inline"] and (info["w"] < 24 or info["h"] < 24):
            fail(f"[target-size] 24×24px 未満: {label} ({info['w']:.0f}×{info['h']:.0f})")
        if seen and label == seen[0] and len(seen) > 3:
            break
        seen.append(label)
    controls = [s for s in seen if not s.startswith("a:")]
    ok(f"[keyboard] Tab で回れた部品 {len(controls)} 個（リンクを除く）: {', '.join(controls)}")

    # Shift+Tab でも外に出ない
    page.evaluate("() => document.querySelector('yurudoku-reader').shadowRoot.querySelector('button').focus()")
    page.keyboard.press("Shift+Tab")
    outside = page.evaluate("() => document.activeElement !== document.querySelector('yurudoku-reader')")
    if outside:
        fail("[keyboard] 最初のボタンで Shift+Tab するとダイアログの外に出る")
    else:
        ok("[keyboard] Shift+Tab でもダイアログの中にとどまる")

    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    back = page.evaluate("() => document.activeElement?.textContent")
    if page.evaluate("() => !!document.querySelector('yurudoku-reader')"):
        fail("[keyboard] Esc で閉じない")
    elif back != "見本ニュースレター":
        fail(f"[focus] 閉じたあとフォーカスが元に戻らない（今: {back!r}）")
    else:
        ok("[keyboard] Esc で閉じ、開く前のリンクにフォーカスが戻る")


def check_reflow(browser, out: Path | None) -> None:
    page = new_page(browser, 320, 256)
    open_reader(page)
    m = page.evaluate(
        """() => {
          const r = document.querySelector('yurudoku-reader').shadowRoot;
          const sc = r.querySelector('.scroll'), bar = r.querySelector('.bar'), art = r.querySelector('article');
          return { scrollH: sc.clientHeight, barH: bar.getBoundingClientRect().height,
                   overflowX: Math.max(sc.scrollWidth - sc.clientWidth, bar.scrollWidth - bar.clientWidth, art.scrollWidth - art.clientWidth) };
        }"""
    )
    if out:
        page.screenshot(path=str(out / "reflow-320x256.png"))
    if m["overflowX"] > 1:
        fail(f"[reflow] 幅 320px で横にはみ出す（{m['overflowX']}px）")
    if m["scrollH"] < 120:
        fail(f"[reflow] 高さ 256px でツールバー（{m['barH']:.0f}px）が場所を取りすぎ、本文の表示が {m['scrollH']}px しかない")
    if m["overflowX"] <= 1 and m["scrollH"] >= 120:
        ok(f"[reflow] 320×256 で横スクロールなし、本文の表示 {m['scrollH']}px（ツールバー {m['barH']:.0f}px）")
    page.close()


def check_text_spacing(browser) -> None:
    page = new_page(browser)
    open_reader(page)
    clipped = page.evaluate(
        """() => {
          const r = document.querySelector('yurudoku-reader').shadowRoot;
          const s = document.createElement('style');
          s.textContent = '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }';
          r.append(s);
          const bad = [];
          for (const el of r.querySelectorAll('button, label, .meta, .resume, h1, p')) {
            if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) bad.push(el.textContent.trim().slice(0, 20));
          }
          return bad;
        }"""
    )
    if clipped:
        fail(f"[text-spacing] 文字の間隔を広げると切れる: {clipped}")
    else:
        ok("[text-spacing] 行間 1.5・字間 0.12em・語間 0.16em・段落後 2em でも切れない")
    page.close()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", help="スクリーンショットの保存先")
    args = ap.parse_args()
    out = Path(args.out) if args.out else None
    if out:
        out.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch()

        print("■ axe-core")
        for theme in ["light", "sepia", "dark", "contrast"]:
            page = new_page(browser)
            open_reader(page, settings={"theme": theme})
            run_axe(page, theme)
            if out:
                page.screenshot(path=str(out / f"theme-{theme}.png"))
            page.close()

        page = new_page(browser)
        open_reader(page)
        root = "yurudoku-reader"
        toggle = page.locator(f"{root} button[aria-controls]")
        if toggle.count():
            toggle.first.click()
            run_axe(page, "設定を閉じた状態")
            toggle.first.click()
        page.locator(f"{root} button.primary").click()
        page.wait_for_timeout(300)
        run_axe(page, "読み上げ中")
        page.locator(f"{root} .scroll").evaluate("el => el.scrollTop = el.scrollHeight")
        page.wait_for_timeout(300)
        page.keyboard.press("Escape")
        page.wait_for_timeout(1200)
        page.evaluate(CONTENT)
        page.wait_for_timeout(500)
        if page.locator(f"{root} .resume:not([hidden])").count():
            run_axe(page, "続きから")
        else:
            fail("[resume] 開き直しても「前回の続き」が出ない")
        errors = page._yd_errors  # type: ignore[attr-defined]
        page.close()

        page = new_page(browser)
        open_reader(page, settings={"view": "sentence"})
        run_axe(page, "1文ずつ")
        count = lambda: page.locator(f"{root} .focus-count").text_content()
        before = count()
        page.keyboard.press("ArrowRight")
        page.keyboard.press("ArrowRight")
        after = count()
        if out:
            page.screenshot(path=str(out / "sentence-view.png"))
        if before == "1 / " + before.split(" / ")[1] and after.startswith("3 / "):
            ok(f"[1文ずつ] → キーで次の文へ進む（{before} → {after}）")
        else:
            fail(f"[1文ずつ] → キーで進まない（{before} → {after}）")
        page.close()

        page = new_page(browser)
        open_reader(page, settings={"ruby": 0})
        try:
            page.wait_for_selector("yurudoku-reader >> article ruby", timeout=20000)
            n = page.locator("yurudoku-reader >> article ruby").count()
            focus_ok = page.evaluate("() => document.querySelector('yurudoku-reader').shadowRoot.activeElement?.tagName === 'H1'")
            ok(f"[ルビ] {n} か所に振った") if n else fail("[ルビ] 1つも振られていない")
            ok("[ルビ] 振り直したあともフォーカスは記事のタイトル") if focus_ok else fail("[ルビ] 振り直しでフォーカスが外れた")
            run_axe(page, "ルビ")
            if out:
                page.screenshot(path=str(out / "ruby.png"))
        except Exception as e:  # noqa: BLE001
            fail(f"[ルビ] 振られない: {e}")
        page.close()

        page = new_page(browser)
        open_reader(page, EMPTY_URL)
        run_axe(page, "本文なし")
        page.close()

        print("■ 同梱の書体")
        for font_id, family in [("ud", "Yurudoku BIZ UDPGothic"), ("kyokasho", "Yurudoku Klee One")]:
            page = new_page(browser)
            open_reader(page, settings={"font": font_id})
            page.wait_for_timeout(1500)
            info = page.evaluate(
                """(family) => {
                  const faces = [...document.fonts].filter(f => f.family.replace(/"/g, '') === family);
                  const h1 = document.querySelector('yurudoku-reader').shadowRoot.querySelector('article h1');
                  return { faces: faces.length, loaded: faces.filter(f => f.status === 'loaded').length,
                           usable: document.fonts.check(`20px "${family}"`, h1.textContent) };
                }""",
                family,
            )
            if out:
                page.screenshot(path=str(out / f"font-{font_id}.png"))
            if info["loaded"] and info["usable"]:
                ok(f"[書体:{font_id}] {family} を {info['loaded']} 個の分割ファイルから読み込んだ")
            else:
                fail(f"[書体:{font_id}] {family} が使えない {info}")
            page.close()

        print("■ キーボード・フォーカス・押せる大きさ")
        page = new_page(browser)
        check_keyboard(page)
        page.close()

        print("■ 拡大・文字の間隔")
        check_reflow(browser, out)
        check_text_spacing(browser)

        if errors:
            fail(f"[js] ページでエラー: {errors}")
        browser.close()

    print()
    if problems:
        print(f"問題 {len(problems)} 件")
        return 1
    print("すべて合格")
    return 0


if __name__ == "__main__":
    sys.exit(main())
