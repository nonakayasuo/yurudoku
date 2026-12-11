#!/usr/bin/env python3
"""
実際の記事ページで「ゆる読モード」が開くかを確かめる（サイトの HTML が変わって本文が取れなくなっていないか）。

拡張としてではなく、dist/content.js をページに直接流し込んで動かす（chrome.storage の代わりに localStorage を使う）。

使い方:
  bun run build
  python3 scripts/smoke.py URL [URL ...] [--out DIR]
"""
import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent

PROBE = """
() => {
  const host = document.querySelector('yurudoku-reader');
  if (!host) return { open: false };
  const root = host.shadowRoot;
  const article = root.querySelector('article.content');
  const ps = article ? article.querySelectorAll('p,li,h2,h3').length : 0;
  return {
    open: true,
    title: article?.querySelector('h1')?.textContent ?? null,
    blocks: ps,
    images: article ? article.querySelectorAll('img').length : 0,
    imagesWithoutAlt: article ? article.querySelectorAll('img:not([alt])').length : 0,
    hr: article ? article.querySelectorAll('hr').length : 0,
    chars: (article?.textContent ?? '').replace(/\\s/g, '').length,
    meta: root.querySelector('.meta')?.textContent ?? null,
    othersInert: [...document.body.children].filter(e => e !== host).every(e => e.inert),
    head: (article?.textContent ?? '').replace(/\\s+/g, ' ').slice(0, 120),
  };
}
"""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("urls", nargs="+")
    ap.add_argument("--out", default=str(ROOT / "test-results"))
    args = ap.parse_args()

    script = (ROOT / "dist" / "content.js").read_text()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    failed = 0

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1100, "height": 900}, locale="ja-JP")
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for i, url in enumerate(args.urls):
            errors.clear()
            page.goto(url, wait_until="networkidle", timeout=60000)
            page.evaluate(script)  # CDP 経由なのでページの CSP に左右されない
            page.wait_for_timeout(500)
            result = page.evaluate(PROBE)
            shot = out / f"smoke-{i}.png"
            page.screenshot(path=str(shot))
            # もう一度流し込むと閉じる
            page.evaluate(script)
            page.wait_for_timeout(200)
            closed = page.evaluate("() => !document.querySelector('yurudoku-reader') && ![...document.body.children].some(e => e.inert)")
            ok = result.get("open") and result.get("blocks", 0) > 0 and closed and not errors
            failed += 0 if ok else 1
            print(json.dumps({"url": url, "ok": bool(ok), "closed": closed, "errors": errors, **result, "screenshot": str(shot)}, ensure_ascii=False, indent=2))
        browser.close()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
