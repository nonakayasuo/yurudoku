#!/usr/bin/env python3
"""
ゆる読を読み込んだ Chromium を立ち上げる（開発・お試し用）。

正式版の Chrome（137 以降）はコマンドラインから拡張を読み込めないので、Playwright の Chromium を使う。
プロフィールは .dev-profile/ に残るので、設定やしおりは次に起動したときも続いている。

使い方:
  bun run dev                 # ビルドして、見本の記事を開く
  python3 scripts/dev.py URL  # 開くページを指定する

ゆる読を開く: ツールバーのパズルのアイコン → ゆる読、または Alt+Shift+Y（Mac は Option+Shift+Y）
src を直したら: bun run build のあと chrome://extensions でゆる読の再読み込みボタンを押す
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
PROFILE = ROOT / ".dev-profile"
DEFAULT_URLS = [
    "https://news.theletter.jp/posts/4d9ab640-d012-11f0-8382-8ba46af9224f",
    "https://on.substack.com/p/how-writers-and-podcasters-use-substack",
]


def main() -> None:
    if not (DIST / "manifest.json").exists():
        sys.exit("dist/ がありません。先に bun run build を実行してください")
    urls = sys.argv[1:] or DEFAULT_URLS
    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            str(PROFILE),
            headless=False,
            no_viewport=True,
            locale="ja-JP",
            args=[f"--disable-extensions-except={DIST}", f"--load-extension={DIST}"],
            ignore_default_args=["--mute-audio"],  # 読み上げの声を聞けるようにする
        )
        page = context.pages[0] if context.pages else context.new_page()
        page.goto(urls[0])
        for url in urls[1:]:
            context.new_page().goto(url)
        page.bring_to_front()
        print("起動しました。ウィンドウを閉じると終了します。", flush=True)
        context.wait_for_event("close", timeout=0)


if __name__ == "__main__":
    main()
