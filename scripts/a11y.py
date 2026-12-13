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
YOUTUBE_URL = "https://www.youtube.com/watch?v=fixture"
SPOTIFY_URL = "https://open.spotify.com/track/fixture"
CHECKER_BASE = "https://checker.yurudoku.test/"
# 同梱ファイル（書体・辞書）は dist から配る。拡張の外なので content.js にこの場所を教える
ASSET_BASE = "https://yurudoku-assets.test/"
MIME = {".woff2": "font/woff2", ".json": "application/json", ".gz": "application/octet-stream", ".html": "text/html; charset=utf-8",
        ".css": "text/css", ".js": "text/javascript", ".png": "image/png"}
WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

CONTENT = (ROOT / "dist" / "content.js").read_text()
AXE = (ROOT / "node_modules" / "axe-core" / "axe.min.js").read_text()
FIXTURES = {
    ARTICLE_URL: (ROOT / "test" / "fixtures" / "theletter-article.html").read_text(),
    EMPTY_URL: (ROOT / "test" / "fixtures" / "no-article.html").read_text(),
    "https://www.youtube.com/watch": (ROOT / "test" / "fixtures" / "youtube-watch.html").read_text(),
    SPOTIFY_URL: (ROOT / "test" / "fixtures" / "spotify-lyrics.html").read_text(),
    "https://www.tiktok.com/@fixture/video/1": (ROOT / "test" / "fixtures" / "short-video.html").read_text(),
}

# 架空の字幕（json3 形式）。10秒ごとに区切りのある 30 行
FAKE_LINES = ["今日は字幕を読みやすくする話をします。", "文字の大きさや背景の色を変えられます。", "漢字には読みを振ることもできます。"]
FAKE_JSON3 = json.dumps({"events": [
    {"tStartMs": i * 3000 + (i // 3) * 2000, "dDurationMs": 2500, "segs": [{"utf8": FAKE_LINES[i % 3]}]}
    for i in range(30)
]}, ensure_ascii=False)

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
        if url.startswith(CHECKER_BASE):
            path = ROOT / "dist-web" / (url[len(CHECKER_BASE):] or "index.html")
            if not path.is_file():
                return route.fulfill(status=404, body="")
            return route.fulfill(status=200, body=path.read_bytes(),
                                 content_type=MIME.get(path.suffix, "application/octet-stream"))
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
        if "/api/timedtext" in url:
            # いまの YouTube と同じく、付加情報（pot）のない URL には中身を返さない
            full = route.request.url
            body = FAKE_JSON3 if ("pot=" in full and "fmt=json3" in full) else ""
            return route.fulfill(status=200, content_type="application/json", body=body)
        route.fulfill(status=200, content_type="text/html; charset=utf-8",
                      body=FIXTURES.get(url, "<!DOCTYPE html><title>404</title>"))
    page.route("https://**/*", serve)
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page._yd_errors = errors  # type: ignore[attr-defined]
    return page


def open_reader(page: Page, url=ARTICLE_URL, settings: dict | None = None, prepare=None) -> None:
    page.goto(url)
    if prepare:
        prepare(page)
    if settings is not None:
        page.evaluate("s => localStorage.setItem('yurudoku:settings', JSON.stringify(s))", settings)
    page.evaluate("b => { window.__YURUDOKU_ASSET_BASE__ = b }", ASSET_BASE)
    page.evaluate(CONTENT)
    page.wait_for_selector("yurudoku-reader, yurudoku-captions")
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


def check_ruby_editor(browser, out: Path | None) -> None:
    host = "yurudoku-reader"
    sr = "document.querySelector('yurudoku-reader').shadowRoot"
    page = new_page(browser, 1100, 850)
    open_reader(page, settings={"ruby": 0})
    page.wait_for_selector(f"{host} >> rt", timeout=30000)
    page.locator(f"{host} >> button:has-text('読みを直す')").click()
    page.wait_for_selector(f"{host} >> .rubyedit")
    st = page.evaluate(f"""() => {{ const r = {sr};
      return {{ focus: r.activeElement?.textContent, rows: r.querySelectorAll('.rubyedit tbody tr').length,
                first: r.querySelector('.rubyedit tbody th')?.textContent }}; }}""")
    ok(f"[ルビ] 「読みを直す」で {st['rows']} 語の一覧が開き、見出しにフォーカス") if st["rows"] > 0 and st["focus"] == "読みを直す" else fail(f"[ルビ] 開き方がおかしい {st}")
    run_axe(page, "読みを直す")
    # まちがった入力 → エラーを伝える
    first_input = page.locator(f"{host} >> .rubyedit tbody input").first
    first_input.fill("abc")
    page.locator(f"{host} >> button:has-text('保存してルビを付け直す')").click()
    err = page.evaluate(f"""() => {{ const r = {sr}; const i = r.querySelector('.rubyedit tbody input');
      return [r.querySelector('.rubyedit .error').textContent, i.getAttribute('aria-invalid'), r.activeElement === i]; }}""")
    ok(f"[ルビ] ひらがな以外はエラー（{err[0]}）、入力欄にフォーカス") if err[1] == "true" and err[2] and "ひらがな" in err[0] else fail(f"[ルビ] エラーの伝え方がおかしい {err}")
    if out:
        page.screenshot(path=str(out / "ruby-editor.png"))
    # 直して保存 → その読みでルビが付き直る
    word = st["first"]
    first_input.fill("テスト")
    page.locator(f"{host} >> button:has-text('保存してルビを付け直す')").click()
    page.wait_for_function(f"() => !{sr}.querySelector('.rubyedit') && {sr}.querySelector('ruby[data-fixed]')", timeout=30000)
    res = page.evaluate(f"""(w) => {{ const r = {sr}; const ruby = r.querySelector('article ruby[data-fixed]');
      return {{ word: ruby?.dataset.word, rt: [...r.querySelectorAll('article ruby[data-fixed] rt')].map(e => e.textContent).join(''),
                focus: r.activeElement?.textContent, saved: localStorage.getItem('yurudoku:rubyOverrides') }}; }}""", word)
    good = res["word"] == word and res["rt"].startswith("てすと") and res["focus"] == "読みを直す"
    ok(f"[ルビ] 「{word}」を「てすと」に直して保存、ルビが付き直り、ボタンにフォーカスが戻る") if good else fail(f"[ルビ] 保存がおかしい {res}")
    # もう一度開くと「直した読み」。Esc は欄だけを閉じる
    page.locator(f"{host} >> button:has-text('読みを直す')").click()
    page.wait_for_selector(f"{host} >> .rubyedit .tag")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    st2 = page.evaluate(f"() => [!!{sr}.querySelector('.rubyedit'), !!document.querySelector('yurudoku-reader')]")
    ok("[ルビ] Esc は「読みを直す」欄だけを閉じる") if st2 == [False, True] else fail(f"[ルビ] Esc の動きがおかしい {st2}")
    page.close()


def axe_page(page, label: str) -> None:
    """ページ全体を axe で調べる（書き手向けチェックのような、ふつうの Web ページ用）"""
    page.evaluate(AXE)
    v = page.evaluate(
        # 原稿の枠の中身は、書き手が貼った調べる対象なので除く（枠そのものは調べる）
        """async (tags) => (await axe.run({ include: [['html']], exclude: [['#draft *']] }, { runOnly: { type: 'tag', values: tags } })).violations
             .map(v => v.id + ' ' + v.nodes.slice(0, 3).map(n => n.target).join(','))""",
        WCAG_TAGS,
    )
    ok(f"[axe:{label}] WCAG 違反なし") if not v else fail(f"[axe:{label}] {v}")


def check_checker(browser, out: Path | None) -> None:
    for scheme in ["light", "dark"]:
        page = new_page(browser, 1280, 900)
        page.emulate_media(color_scheme=scheme)
        page.goto(CHECKER_BASE)
        axe_page(page, f"チェック:{scheme}:空")
        page.get_by_role("button", name="見本の原稿を入れる").click()
        page.wait_for_timeout(300)
        st = page.evaluate("""() => ({ status: document.getElementById('status').textContent,
            focus: document.activeElement?.id, items: document.querySelectorAll('.finding').length,
            rules: [...document.querySelectorAll('.finding h4')].map(h => h.textContent) })""")
        if scheme == "light":
            good = st["items"] >= 10 and st["focus"] == "result-heading"
            ok(f"[チェック] 見本の原稿で {st['items']} 件（{st['status']}）、結果の見出しへフォーカス") if good else fail(f"[チェック] 結果がおかしい {st}")
        axe_page(page, f"チェック:{scheme}:結果")
        if scheme == "light":
            if out:
                page.screenshot(path=str(out / "checker.png"), full_page=True)
            # 「原稿で見る」→ 原稿の該当箇所を選んだ状態で原稿へ
            page.get_by_role("button", name="原稿で見る：画像に説明（代替テキスト）がありません").click()
            spot = page.evaluate("""() => ({ focus: document.activeElement?.id, spot: document.querySelector('#draft .spot')?.tagName,
                selected: getSelection().rangeCount && !getSelection().getRangeAt(0).collapsed })""")
            ok("[チェック] 「原稿で見る」で該当の画像を選んだ状態で原稿へフォーカス") if spot == {"focus": "draft", "spot": "IMG", "selected": True} else fail(f"[チェック] 原稿で見るがおかしい {spot}")
            # キーボード：スキップリンクが最初
            page.keyboard.press("Shift+Tab")
            page.goto(CHECKER_BASE)
            page.keyboard.press("Tab")
            first = page.evaluate("() => document.activeElement?.textContent")
            ok("[チェック] 最初の Tab で「結果へ移動」") if first == "結果へ移動" else fail(f"[チェック] 最初の Tab が {first}")
        page.close()
    # 320px 幅で横スクロールが出ない（WCAG 1.4.10）
    page = new_page(browser, 320, 640)
    page.goto(CHECKER_BASE)
    page.get_by_role("button", name="見本の原稿を入れる").click()
    page.wait_for_timeout(300)
    over = page.evaluate("() => document.documentElement.scrollWidth - innerWidth")
    ok("[チェック] 320px 幅でも横スクロールなし") if over <= 0 else fail(f"[チェック] 320px 幅で横に {over}px はみ出す")
    page.close()


def check_youtube(browser, out: Path | None) -> None:
    panel = "yurudoku-captions"
    for theme in ["light", "dark", "contrast"]:
        page = new_page(browser, 1280, 800)
        open_reader(page, YOUTUBE_URL, settings={"theme": theme})
        try:
            page.wait_for_selector(f"{panel} >> .cue", timeout=15000)
        except Exception:  # noqa: BLE001
            fail(f"[YouTube:{theme}] 字幕が表示されない: {page.locator(panel).text_content()}")
            page.close()
            continue
        page.evaluate(AXE)
        result = page.evaluate(
            """async (tags) => {
              const r = await axe.run({ include: [['yurudoku-captions']] }, { runOnly: { type: 'tag', values: tags } });
              return r.violations.map(v => ({ id: v.id, help: v.help, nodes: v.nodes.slice(0, 3).map(n => n.target) }));
            }""",
            WCAG_TAGS,
        )
        if result:
            for v in result:
                fail(f"[axe:YouTube:{theme}] {v['id']} {v['help']} {v['nodes']}")
        else:
            ok(f"[axe:YouTube:{theme}] WCAG 違反なし")
        if theme == "light":
            info = page.evaluate(
                """() => {
                  const r = document.querySelector('yurudoku-captions').shadowRoot;
                  return { cues: r.querySelectorAll('.cue').length, paras: r.querySelectorAll('.para').length,
                           tracks: r.querySelectorAll('select option').length > 0 ? [...r.querySelector('.panel select').options].map(o => o.textContent) : [],
                           ccRestored: document.querySelector('.ytp-subtitles-button').getAttribute('aria-pressed') === 'false',
                           pageInert: [...document.body.children].some(e => e.inert) };
                }"""
            )
            ok(f"[YouTube] 字幕 {info['cues']} 行・{info['paras']} 段落、字幕の選択肢 {info['tracks']}") if info["cues"] == 30 else fail(f"[YouTube] 字幕の行数が違う {info}")
            ok("[YouTube] 字幕ボタンの状態を元に戻した") if info["ccRestored"] else fail("[YouTube] 字幕ボタンが押されたまま")
            ok("[YouTube] ページは操作できるまま（inert にしない）") if not info["pageInert"] else fail("[YouTube] ページが inert になっている")
            # 時刻ボタン → 動画の位置が動く。timeupdate で、いまの行に色が付く
            page.locator(f"{panel} >> .time").nth(2).click()
            t = page.evaluate("() => document.querySelector('video').currentTime")
            page.evaluate("() => { const v = document.querySelector('video'); v.currentTime = 7; v.dispatchEvent(new Event('timeupdate')); }")
            cur = page.evaluate("() => { const r = document.querySelector('yurudoku-captions').shadowRoot; return [r.querySelector('.cue.current')?.dataset.i, r.querySelector('.now').textContent]; }")
            ok(f"[YouTube] 時刻ボタンで {t} 秒へ移動、7 秒では {cur[0]} 行目「{cur[1]}」に色が付く") if t > 0 and cur[0] == "2" else fail(f"[YouTube] 同期がおかしい t={t} current={cur}")
            if out:
                page.screenshot(path=str(out / "youtube.png"))
            check_youtube_fullscreen(page, out)
            page.locator(f"{panel} >> .time").first.focus()
            page.keyboard.press("Escape")
            page.wait_for_timeout(200)
            gone = page.evaluate("() => !document.querySelector('yurudoku-captions')")
            ok("[YouTube] パネルの中で Esc を押すと閉じる") if gone else fail("[YouTube] Esc で閉じない")
        page.close()


def check_audio_captions(browser, out: Path | None) -> None:
    panel = "yurudoku-captions"
    shadow = "document.querySelector('yurudoku-captions').shadowRoot"
    axe_panel = """async (tags) => (await axe.run({ include: [['yurudoku-captions']] }, { runOnly: { type: 'tag', values: tags } })).violations.map(v => v.id + ' ' + v.nodes.slice(0, 2).map(n => n.target).join(','))"""
    for theme in ["light", "dark", "contrast"]:
        page = new_page(browser, 1280, 800)
        open_reader(page, "https://www.tiktok.com/@fixture/video/1", settings={"theme": theme, "ruby": 0 if theme == "light" else -1})
        try:
            page.wait_for_selector(f"{panel} >> button.action", timeout=10000)
        except Exception:  # noqa: BLE001
            fail(f"[音声:{theme}] 同意のボタンが出ない: {page.locator(panel).text_content()}")
            page.close()
            continue
        page.evaluate(AXE)
        v = page.evaluate(axe_panel, WCAG_TAGS)
        ok(f"[axe:音声:{theme}:同意] WCAG 違反なし") if not v else fail(f"[axe:音声:{theme}:同意] {v}")
        if theme != "light":
            page.close()
            continue
        msg = page.evaluate(f"() => {shadow}.querySelector('.message').textContent")
        good = "どこにも送りません" in msg and "Hugging Face" in msg
        ok("[音声] 始める前に、送らないこととモデルの取り込みを説明") if good else fail(f"[音声] 説明が足りない: {msg}")
        page.locator(f"{panel} >> button.action").click()
        page.wait_for_timeout(400)
        st = page.evaluate(f"""() => ({{ sent: window.__sent, focus: {shadow}.activeElement?.id,
            msg: {shadow}.querySelector('.message')?.textContent, track: {shadow}.querySelector('select')?.value }})""")
        start = [m for m in st["sent"] if m.get("type") == "yurudoku:asr-start"]
        good = start and start[0]["language"] == "japanese" and st["focus"] == "yp-list" and "準備しています" in (st["msg"] or "")
        ok(f"[音声] 押すと取り込みを始め（{start[0]['model'] if start else '-'}）、全文の欄へフォーカス") if good else fail(f"[音声] 始め方がおかしい {st}")
        page.evaluate("() => window.__asr({ kind: 'progress', ratio: 0.5, loadedMB: 150, totalMB: 300 })")
        now = page.evaluate(f"() => {shadow}.querySelector('.now').textContent")
        ok(f"[音声] 取り込みの進み具合を表示（{now}）") if "50%" in now else fail(f"[音声] 進み具合が出ない: {now}")
        page.evaluate("""() => { window.__asr({ kind: 'ready', device: 'webgpu' });
            window.__asr({ kind: 'text', text: '今日は音声から字幕を作ります。', ago: 1 });
            window.__asr({ kind: 'text', text: '話した内容が少し遅れて出ます。', ago: 1 }); }""")
        page.wait_for_timeout(300)
        info = page.evaluate(f"() => ({{ cues: {shadow}.querySelectorAll('.cue').length, rt: {shadow}.querySelectorAll('rt').length }})")
        ok(f"[音声] 文字になった行が全文に足される（{info['cues']} 行・ルビ {info['rt']} 個）") if info["cues"] == 2 else fail(f"[音声] 行が足されない {info}")
        page.evaluate(AXE)
        v = page.evaluate(axe_panel, WCAG_TAGS)
        ok("[axe:音声:light:字幕] WCAG 違反なし") if not v else fail(f"[axe:音声:light:字幕] {v}")
        if out:
            page.screenshot(path=str(out / "audio-captions.png"))
        # 言語を変える → いまの取り込みを止めて始め直す
        page.locator(f"{panel} >> button[aria-controls='yp-settings']").click()
        page.locator(f"{panel} >> select").first.select_option("english:small")
        page.wait_for_timeout(400)
        sent = page.evaluate("() => window.__sent.map(m => m.type + (m.language ? ':' + m.language + ':' + m.model : ''))")
        good = "disconnect" in sent and sent.count("yurudoku:asr-start:english:small") == 0
        # 軽いモデルにはまだ同意していないので、もう一度説明が出る
        again = page.locator(f"{panel} >> button.action").count()
        ok("[音声] 言語・精度を変えると止めて、まだ取り込んでいないモデルなら説明し直す") if good and again == 1 else fail(f"[音声] 切り替えがおかしい {sent} action={again}")
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        closed = page.locator(panel).count() == 0
        ok("[音声] Esc で閉じる") if closed else fail("[音声] Esc で閉じない")
        page.close()


def check_spotify(browser, out: Path | None) -> None:
    panel = "yurudoku-captions"
    shadow = "document.querySelector('yurudoku-captions').shadowRoot"
    for theme in ["light", "dark", "contrast"]:
        page = new_page(browser, 1280, 800)
        open_reader(page, SPOTIFY_URL, settings={"theme": theme, "ruby": 0 if theme == "light" else -1})
        try:
            page.wait_for_selector(f"{panel} >> .cue", timeout=15000)
        except Exception:  # noqa: BLE001
            fail(f"[Spotify:{theme}] 歌詞が表示されない: {page.locator(panel).text_content()}")
            page.close()
            continue
        if theme == "light":
            page.wait_for_selector(f"{panel} >> rt", timeout=20000)
        page.evaluate(AXE)
        v = page.evaluate(
            """async (tags) => (await axe.run({ include: [['yurudoku-captions']] }, { runOnly: { type: 'tag', values: tags } })).violations.map(v => v.id + ' ' + v.nodes.slice(0, 2).map(n => n.target).join(','))""",
            WCAG_TAGS,
        )
        ok(f"[axe:Spotify:{theme}] WCAG 違反なし") if not v else fail(f"[axe:Spotify:{theme}] {v}")
        if theme == "light":
            info = page.evaluate(f"""() => {{
              const r = {shadow};
              return {{ cues: r.querySelectorAll('.cue').length, paras: r.querySelectorAll('.para').length,
                        heading: r.querySelector('h2').textContent, trackHidden: r.querySelector('.panel label').hidden,
                        lyricsOpen: document.querySelector('[data-testid="lyrics-button"]').getAttribute('aria-pressed'),
                        ruby: r.querySelectorAll('rt').length }};
            }}""")
            good = info["cues"] == 7 and info["paras"] == 3 and info["lyricsOpen"] == "true" and info["trackHidden"]
            ok(f"[Spotify] 歌詞画面を開いて {info['cues']} 行・{info['paras']} 段落、ルビ {info['ruby']} 個（{info['heading']}）") if good else fail(f"[Spotify] 読み込みがおかしい {info}")
            # 曲が進む → いまの行に色が付く（「♪」の行では手前の行のまま）
            page.evaluate("() => window.__setActive(4)")
            page.wait_for_timeout(500)
            cur = page.evaluate(f"() => {{ const r = {shadow}; return [r.querySelector('.cue.current')?.dataset.i, r.querySelector('.now').textContent.replace(/[ぁ-ん]+(?=[^ぁ-ん]|$)/g, s => s)]; }}")
            page.evaluate("() => window.__setActive(6)")
            page.wait_for_timeout(500)
            cur2 = page.evaluate(f"() => {shadow}.querySelector('.cue.current')?.dataset.i")
            ok(f"[Spotify] 5 行目で {cur[0]} 番目に色、♪ の行では {cur2} 番目のまま") if cur[0] == "3" and cur2 == "4" else fail(f"[Spotify] 同期がおかしい {cur} {cur2}")
            # 段落の「ここから」→ 元の行をクリックして移動を頼む
            page.locator(f"{panel} >> .time").nth(2).click()
            page.wait_for_timeout(500)
            cur3 = page.evaluate(f"() => {shadow}.querySelector('.cue.current')?.dataset.i")
            label = page.locator(f"{panel} >> .time").nth(2).get_attribute("aria-label")
            ok(f"[Spotify] 「ここから」で 3 段落目へ（{label}）") if cur3 == "5" else fail(f"[Spotify] ここからが効かない {cur3}")
            if out:
                page.screenshot(path=str(out / "spotify.png"))
            page.locator(f"{panel} >> .time").first.focus()
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)
            st = page.evaluate("() => [!document.querySelector('yurudoku-captions'), document.querySelector('[data-testid=\"lyrics-button\"]').getAttribute('aria-pressed')]")
            ok("[Spotify] Esc で閉じ、開いた歌詞画面も元に戻す") if st == [True, "false"] else fail(f"[Spotify] 閉じ方がおかしい {st}")
        page.close()

    # 曲と同期されていない歌詞：全文は出し、追いかけられない理由を出す。「ここから」は出さない
    page = new_page(browser, 1280, 800)
    open_reader(page, SPOTIFY_URL + "?unsynced", settings={"theme": "light"})
    page.wait_for_selector(f"{panel} >> .cue", timeout=15000)
    info = page.evaluate(f"""() => {{ const r = {shadow};
      return {{ cues: r.querySelectorAll('.cue').length, buttons: r.querySelectorAll('.time').length,
                note: r.querySelector('.now').textContent, hidden: r.querySelector('.now').getAttribute('aria-hidden') }}; }}""")
    good = info["cues"] == 7 and info["buttons"] == 0 and "同期されていません" in info["note"] and info["hidden"] is None
    ok(f"[Spotify:同期なし] 全文 {info['cues']} 行と「{info['note']}」を表示") if good else fail(f"[Spotify:同期なし] 表示がおかしい {info}")
    page.evaluate(AXE)
    v = page.evaluate(
        """async (tags) => (await axe.run({ include: [['yurudoku-captions']] }, { runOnly: { type: 'tag', values: tags } })).violations.map(v => v.id)""",
        WCAG_TAGS,
    )
    ok("[axe:Spotify:同期なし] WCAG 違反なし") if not v else fail(f"[axe:Spotify:同期なし] {v}")
    if out:
        page.screenshot(path=str(out / "spotify-unsynced.png"))
    page.close()


def check_youtube_live(browser, out: Path | None) -> None:
    panel = "yurudoku-captions"
    shadow = "document.querySelector('yurudoku-captions').shadowRoot"
    page = new_page(browser, 1280, 800)
    open_reader(page, YOUTUBE_URL + "&live", settings={"theme": "light", "ruby": 0})
    page.wait_for_function(f"() => {shadow}?.querySelector('.message')?.textContent.includes('待っています')", timeout=15000)
    cc = page.evaluate("() => document.querySelector('.ytp-subtitles-button').getAttribute('aria-pressed')")
    ok("[YouTube:ライブ] 字幕を待つ表示が出て、プレーヤーの字幕をオンにした") if cc == "true" else fail(f"[YouTube:ライブ] 字幕がオンにならない {cc}")
    # 自動字幕のように、語が足されながら流れていく
    steps = [
        (5, ["今日は"], True), (5, ["今日はライブで"], True), (6, ["今日はライブで字幕の", "テストを"], ),
        (8, ["テストをしています", "見てください"]), (9, []), (20, ["新しい話題です"]), (21, []),
    ]
    for t, lines, *hint in steps:
        page.evaluate("([t, lines, hint]) => { document.querySelector('video').currentTime = t; window.__captions(lines, hint); }", [t, lines, bool(hint)])
        page.wait_for_timeout(150)
        if lines == ["テストをしています", "見てください"]:
            interim = page.evaluate(f"() => {shadow}.querySelector('.now').textContent")
    page.wait_for_timeout(300)
    info = page.evaluate(f"""() => {{ const r = {shadow};
      return {{ cues: [...r.querySelectorAll('.cue')].map(c => c.textContent.replace(/[ぁ-ん]+(?=)/g, '')).length,
                texts: [...r.querySelectorAll('.cue')].map(c => [...c.childNodes].map(n => n.nodeName === 'RUBY' ? n.firstChild.textContent : n.nodeName === '#text' ? n.textContent : '').join('')),
                paras: r.querySelectorAll('.para').length, times: [...r.querySelectorAll('.time')].map(b => b.textContent),
                message: !!r.querySelector('.list > .message') }}; }}""")
    want = ["今日はライブで字幕の", "テストをしています", "見てください", "新しい話題です"]
    good = info["texts"] == want and not info["message"] and info["paras"] >= 1
    ok(f"[YouTube:ライブ] 流れた字幕を {len(want)} 行・{info['paras']} 段落に書き足した（途中の表示「{interim}」）") if good else fail(f"[YouTube:ライブ] 書き足しがおかしい {info} interim={interim}")
    page.wait_for_selector(f"{panel} >> rt", timeout=20000)
    page.evaluate(AXE)
    v = page.evaluate(
        """async (tags) => (await axe.run({ include: [['yurudoku-captions']] }, { runOnly: { type: 'tag', values: tags } })).violations.map(v => v.id)""",
        WCAG_TAGS,
    )
    ok("[axe:YouTube:ライブ] WCAG 違反なし") if not v else fail(f"[axe:YouTube:ライブ] {v}")
    if out:
        page.screenshot(path=str(out / "youtube-live.png"))
    page.locator(f"{panel} >> .time").first.click()
    t = page.evaluate("() => document.querySelector('video').currentTime")
    ok(f"[YouTube:ライブ] 段落の時刻ボタンで、その字幕が出た位置（{t} 秒）へ戻る") if t == 5 else fail(f"[YouTube:ライブ] 時刻ボタンの位置が違う {t}")
    page.locator(f"{panel} >> .time").first.focus()
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    cc = page.evaluate("() => document.querySelector('.ytp-subtitles-button').getAttribute('aria-pressed')")
    ok("[YouTube:ライブ] 閉じるとプレーヤーの字幕を元のオフに戻す") if cc == "false" else fail(f"[YouTube:ライブ] 字幕が戻らない {cc}")
    page.close()


def check_youtube_fullscreen(page, out: Path | None) -> None:
    state = """() => {
      const host = document.querySelector('yurudoku-captions');
      const r = host.getBoundingClientRect();
      const list = host.shadowRoot.querySelector('.list');
      return { fs: !!document.fullscreenElement, inside: !!document.fullscreenElement?.contains(host),
               inBody: host.parentElement === document.body, top: r.top, height: Math.round(r.height),
               visible: r.width > 0 && r.height > 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
               listHidden: list.hidden, active: host.shadowRoot.activeElement?.textContent ?? null };
    }"""
    page.locator(".ytp-fullscreen-button").click()
    page.wait_for_timeout(500)
    st = page.evaluate(state)
    if st["fs"] and st["inside"] and st["visible"] and st["top"] == 0:
        ok(f"[YouTube:全画面] パネルを全画面の中へ移した（上端 0・高さ {st['height']}px）")
    else:
        fail(f"[YouTube:全画面] パネルが見えない {st}")
    page.evaluate(AXE)
    v = page.evaluate(
        """async (tags) => (await axe.run({ include: [['yurudoku-captions']] }, { runOnly: { type: 'tag', values: tags } })).violations.map(v => v.id)""",
        WCAG_TAGS,
    )
    ok("[axe:YouTube:全画面] WCAG 違反なし") if not v else fail(f"[axe:YouTube:全画面] {v}")
    # 全文をたたむ → いまの字幕だけ。フォーカスはボタンに残る
    btn = page.locator("yurudoku-captions >> button:has-text('全文')")
    btn.click()
    page.wait_for_timeout(200)
    st = page.evaluate(state)
    expanded = btn.get_attribute("aria-expanded")
    if st["listHidden"] and expanded == "false" and st["height"] < 300:
        ok(f"[YouTube:全画面] 全文をたたむと高さ {st['height']}px（aria-expanded=false）")
    else:
        fail(f"[YouTube:全画面] たためない {st} expanded={expanded}")
    v = page.evaluate(
        """async (tags) => (await axe.run({ include: [['yurudoku-captions']] }, { runOnly: { type: 'tag', values: tags } })).violations.map(v => v.id)""",
        WCAG_TAGS,
    )
    ok("[axe:YouTube:たたんだ状態] WCAG 違反なし") if not v else fail(f"[axe:YouTube:たたんだ状態] {v}")
    if out:
        page.screenshot(path=str(out / "youtube-fullscreen-compact.png"))
    btn.click()
    page.evaluate("() => document.exitFullscreen()")
    page.wait_for_timeout(500)
    st = page.evaluate(state)
    if not st["fs"] and st["inBody"] and st["active"] == "全文" and not st["listHidden"]:
        ok("[YouTube:全画面] 全画面を抜けると body へ戻り、フォーカスも残る")
    else:
        fail(f"[YouTube:全画面] 戻り方がおかしい {st}")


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

        print("■ ルビの読みを直す")
        check_ruby_editor(browser, out)

        print("■ YouTube の字幕パネル")
        check_youtube(browser, out)

        print("■ YouTube のライブ配信")
        check_youtube_live(browser, out)

        print("■ Spotify の歌詞パネル")
        check_spotify(browser, out)

        print("■ 音声から字幕を作る（TikTok など）")
        check_audio_captions(browser, out)

        print("■ 書き手向けチェック（Web ページ）")
        check_checker(browser, out)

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
