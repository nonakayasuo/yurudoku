"""
Chrome ウェブストア用の画像を作る：アイコン（src/icons）、小さいプロモーション タイル・スクリーンショット（store/）。

    bun run build && python3 scripts/store-assets.py

スクリーンショットは検査用の架空のページ（記事・字幕・歌詞も架空）で撮る。
"""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from a11y import ARTICLE_URL, SPOTIFY_URL, YOUTUBE_URL, new_page, open_reader  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "src" / "icons"
STORE = ROOT / "store"
FONT_CSS = (ROOT / "node_modules" / "@fontsource" / "biz-udpgothic" / "700.css").as_uri()

PAPER = "#FFF4D6"
INK = "#1F2A37"
MARK = "#FFC94A"


def icon_html(size: int) -> str:
    # 16px は余白なしで全面に、それ以外はストアの決まりどおり 1/8 の余白を空ける
    pad = 0 if size <= 16 else size // 8
    inner = size - pad * 2
    radius = max(3, inner // 5)
    return f"""<!DOCTYPE html><html><head><style>
      @import url("{FONT_CSS}");
      html, body {{ margin: 0; background: transparent; }}
      .box {{ position: absolute; left: {pad}px; top: {pad}px; width: {inner}px; height: {inner}px;
              border-radius: {radius}px; background: {PAPER}; overflow: hidden;
              box-shadow: inset 0 0 0 {max(1, inner // 48)}px rgb(31 42 55 / .25); }}
      .mark {{ position: absolute; left: 12%; right: 12%; top: 56%; height: 24%; background: {MARK}; border-radius: {max(1, inner // 24)}px; }}
      .ch {{ position: absolute; inset: 0; display: grid; place-items: center; color: {INK};
             font: 700 {round(inner * 0.78)}px/1 "BIZ UDPGothic"; padding-bottom: {round(inner * 0.04)}px; }}
    </style></head><body><div class="box"><div class="mark"></div><div class="ch">ゆ</div></div></body></html>"""


def tile_html() -> str:
    return f"""<!DOCTYPE html><html lang="ja"><head><style>
      @import url("{FONT_CSS}");
      html, body {{ margin: 0; width: 440px; height: 280px; background: {PAPER}; color: {INK};
                    font-family: "BIZ UDPGothic", sans-serif; }}
      .wrap {{ display: flex; gap: 24px; align-items: center; padding: 40px 36px; }}
      .icon {{ width: 112px; height: 112px; flex: none; }}
      h1 {{ margin: 0 0 12px; font-size: 44px; letter-spacing: .04em; }}
      p {{ margin: 0; font-size: 19px; line-height: 1.7; }}
      span {{ background: linear-gradient(transparent 55%, {MARK} 55%); }}
    </style></head><body><div class="wrap">
      <img class="icon" src="{(ICONS / 'icon-128.png').as_uri()}" alt="">
      <div><h1>ゆる読</h1><p><span>ニュースレター</span>も<br><span>動画の字幕</span>も<br><span>歌詞</span>も、ゆるく読める</p></div>
    </div></body></html>"""


# YouTube の架空ページを、スクリーンショットのときだけ動画ページらしく見せる
YOUTUBE_LOOK = """
  body { margin: 0; background: #0f0f0f; color: #f1f1f1; font-family: system-ui, sans-serif; }
  #masthead { visibility: hidden; height: 24px !important; }
  #movie_player { margin: 8px 24px; width: 760px !important; height: 428px !important; border-radius: 12px;
                  background: linear-gradient(135deg, #24324d, #6d5a8c 60%, #c08a6a) !important; }
  #movie_player > * { display: none !important; }
  h1 { margin: 16px 24px; font-size: 20px; }
"""


def render(page, html: str, path: Path, size: tuple[int, int]) -> None:
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False) as f:
        f.write(html)
    page.set_viewport_size({"width": size[0], "height": size[1]})
    page.goto(Path(f.name).as_uri())
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(300)
    page.screenshot(path=str(path), omit_background=True)
    print(f"  {path.relative_to(ROOT)}")


def shot(browser, name: str, url: str, settings: dict, wait: str, prepare=None, after=None) -> None:
    page = new_page(browser, 1280, 800)
    open_reader(page, url, settings=settings, prepare=prepare)
    page.wait_for_selector(wait, timeout=30000)
    page.wait_for_timeout(1200)
    if after:
        after(page)
    path = STORE / f"{name}.png"
    page.screenshot(path=str(path))
    print(f"  {path.relative_to(ROOT)}")
    page.close()


def main() -> int:
    ICONS.mkdir(parents=True, exist_ok=True)
    STORE.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        print("■ アイコン")
        for size in (16, 32, 48, 128):
            render(page, icon_html(size), ICONS / f"icon-{size}.png", (size, size))
        print("■ プロモーション タイル")
        render(page, tile_html(), STORE / "promo-small-440x280.png", (440, 280))
        page.close()

        print("■ スクリーンショット（1280×800）")
        shot(browser, "screenshot-1-reader", ARTICLE_URL, {"theme": "light"}, "yurudoku-reader >> article")
        shot(browser, "screenshot-2-ruby", ARTICLE_URL, {"theme": "sepia", "ruby": 3, "font": "kyokasho"},
             "yurudoku-reader >> rt")
        shot(browser, "screenshot-3-sentence", ARTICLE_URL, {"theme": "dark", "view": "sentence", "fontSize": 24},
             "yurudoku-reader >> .focus-text",
             after=lambda pg: [pg.keyboard.press("ArrowRight") for _ in range(3)])

        def youtube_look(pg):
            pg.add_style_tag(content=YOUTUBE_LOOK)

        def youtube_after(pg):
            pg.evaluate("() => { const v = document.querySelector('video'); v.currentTime = 7; v.dispatchEvent(new Event('timeupdate')); }")
            pg.wait_for_timeout(300)

        shot(browser, "screenshot-4-youtube", YOUTUBE_URL, {"theme": "light", "ruby": 3},
             "yurudoku-captions >> rt", prepare=youtube_look, after=youtube_after)

        def spotify_after(pg):
            pg.evaluate("() => window.__setActive(1)")
            pg.wait_for_timeout(600)

        shot(browser, "screenshot-5-spotify", SPOTIFY_URL, {"theme": "light", "ruby": 0, "fontSize": 22},
             "yurudoku-captions >> rt", after=spotify_after)
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
