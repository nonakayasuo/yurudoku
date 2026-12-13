# プライバシーポリシー（ゆる読 / yurudoku）

最終更新：2026年12月13日

ゆる読（以下「この拡張機能」）は、ブラウザの中だけで動きます。開発者が利用者の情報を集めたり、受け取ったりすることはありません。

## 読み取るもの

- **ページの内容**：ツールバーのボタンかショートカット（Alt+Shift+Y）を押したときだけ、そのタブの本文を読み取り、読みやすい画面に表示します。押していないタブやページは読みません。
- **YouTube の字幕**：YouTube の動画ページで開いたときは、YouTube のプレーヤーが使っているのと同じ字幕データを YouTube から読み込みます（ライブ配信では、プレーヤーに出ている字幕を読み取ります）。
- **Spotify の歌詞**：Spotify の Web プレーヤーで開いたときは、歌詞画面に表示されている歌詞を読み取ります。
- **動画の音声（音声から字幕を作るとき）**：字幕のない YouTube の動画や、TikTok・Instagram で開き、利用者が「モデルを取り込んで始める」を押したあとだけ、そのタブの音声を取り込みます（`tabCapture`）。音声は拡張機能の中の見えないページ（offscreen document）で、このパソコンの中の音声認識（Whisper）によって文字にし、そのタブの字幕パネルに表示します。音声も文字にした内容も、保存も送信もしません。取り込みは、パネルを閉じる・ページを離れる・タブを閉じると止まります。取り込んでいるあいだも、タブの音はそのまま聞こえます。

読み取った内容は画面に表示するためだけに使います。保存も送信もしません。

## 保存するもの

次の 2 つを、利用者のブラウザ（`chrome.storage`）に保存します。

| 内容 | 保存先 |
|---|---|
| 設定（文字の大きさ・書体・背景・読み上げの速さなど）と、利用者が直したルビの読み | `chrome.storage.sync`。Chrome の同期をオンにしている場合は、利用者の Google アカウントを通じて同じ利用者のほかの端末と同期されます |
| しおり（どこまで読んだか。ページの URL と位置。最大 300 件） | `chrome.storage.local`（その端末の中だけ） |
| 音声から字幕を作るときに選んだ言語・精度と、取り込みに同意したモデル | `chrome.storage.local`（その端末の中だけ） |
| 音声認識のモデル（取り込んだもの） | ブラウザのキャッシュ（Cache Storage。その端末の中だけ） |

これらは拡張機能を削除すると消えます。

## 送信するもの

開発者のサーバーはありません。アクセス解析・広告・追跡のしくみも使っていません。書体と読みの辞書、音声認識のプログラム（onnxruntime）は拡張機能に同梱しており、外部から読み込みません。

**音声から字幕を作る**ときだけ、最初の1回、音声認識のモデル（OpenAI の Whisper を変換したもの。約 80MB または約 300MB）を Hugging Face（huggingface.co）から取り込みます。これはモデルのファイルを受け取るだけの通信で、音声や文字にした内容、閲覧しているページの情報は送りません。ただし、ふつうの Web の通信と同じく、Hugging Face にはファイルを取りにきた IP アドレスなどが伝わります。取り込む前に、パネルでそのことを説明し、利用者が押したときだけ取り込みます。

ただし、**読み上げ**にはブラウザと OS の音声合成（Web Speech API）を使います。選んだ声によっては（例：名前に「Google」が付く声）、読み上げる文がその声の提供元（Google など）に送られて音声に変換されることがあります。送られたくない場合は、端末の中で動く声（例：macOS の「Kyoko」）を選んでください。

## 権限

| 権限 | 使い道 |
|---|---|
| `activeTab`・`scripting` | ボタンを押したタブにだけ、ゆる読の画面を差し込むため |
| `storage` | 上の設定としおりを保存するため |
| `tabCapture` | 音声から字幕を作るときに、利用者が選んだタブの音声を取り込むため |
| `offscreen` | 取り込んだ音声を、拡張機能の中の見えないページで音声認識にかけるため |

すべてのサイトを常に読む権限（ホスト権限）は求めていません。

## 問い合わせ

https://github.com/nonakayasuo/yurudoku/issues

---

# Privacy Policy (yurudoku)

Last updated: December 13, 2026

yurudoku runs entirely in your browser. The developer does not collect or receive any of your data.

- **What it reads**: only the tab where you press the toolbar button or the shortcut (Alt+Shift+Y). On YouTube it loads the same captions the YouTube player uses, from YouTube (for live streams, it reads the captions shown in the player). On the Spotify web player it reads the lyrics shown in the lyrics view. This content is only displayed, never stored or sent.
- **Audio (only when making captions from audio)**: on caption-less YouTube videos, TikTok or Instagram, and only after you press "download the model and start", yurudoku captures that tab's audio (`tabCapture`) and transcribes it on your device with Whisper in an offscreen document. The audio and the transcript are only shown in the caption panel, never stored or sent. Capturing stops when you close the panel, leave the page or close the tab.
- **What it stores** (in `chrome.storage`): your settings and your ruby reading corrections (`sync`; synced across your devices through your Google account if Chrome sync is on) and reading positions (page URL and position, up to 300, `local` only). Removed when you uninstall the extension.
- **What it sends**: nothing to the developer. No analytics, ads or tracking. Fonts and the reading dictionary are bundled. Text-to-speech uses your browser's Web Speech API; some voices (for example, voices named "Google …") may send the text being read to the voice provider. Choose an on-device voice to avoid this. To make captions from audio, the speech recognition model (a converted OpenAI Whisper, about 80 MB or 300 MB) is downloaded once from Hugging Face (huggingface.co) after you agree; no audio, transcript or browsing data is sent. The model is kept in the browser cache.
- **Permissions**: `activeTab` and `scripting` (to open yurudoku only in the tab you choose), `storage` (settings and reading positions), `tabCapture` and `offscreen` (to transcribe a tab's audio on your device when you ask for captions from audio). No host permissions.
- **Contact**: https://github.com/nonakayasuo/yurudoku/issues
