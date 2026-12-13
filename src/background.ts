import { captionInfoInPage } from "./lib/youtube";

// ボタンを押したタブにだけ content.js を差し込む（activeTab 権限。全サイトの閲覧権限は求めない）
chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
  } catch (error) {
    // chrome:// のページや拡張機能ストアには差し込めない
    console.warn("ゆる読: このページでは開けません", error);
  }
});

// YouTube の字幕：プレーヤーの関数は動画ページの側（MAIN world）にしかないので、そこで動かして結果だけ返す
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "yurudoku:yt-captions" || sender.tab?.id === undefined) return;
  chrome.scripting
    .executeScript({
      target: { tabId: sender.tab.id },
      world: "MAIN",
      func: captionInfoInPage,
      args: [typeof message.lang === "string" ? message.lang : null],
    })
    .then(([result]) =>
      sendResponse(
        result?.result ?? { tracks: [], lang: null, url: null, videoId: null, error: "動画ページから返事がありません" },
      ),
    )
    .catch((e) =>
      sendResponse({ tracks: [], lang: null, url: null, videoId: null, error: `動画ページで字幕を調べられません（${String(e)}）` }),
    );
  return true; // sendResponse を非同期で呼ぶ
});

// ---- 音声から字幕を作る（タブの音声を取り込み、offscreen document の Whisper で文字にする） ----

/** いま音声を取り込んでいるタブと、その間開いている接続（閉じたら止める） */
let asrTab: number | null = null;
let asrPort: chrome.runtime.Port | null = null;

async function ensureOffscreen(): Promise<void> {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: "字幕のない動画の音声を取り込み、パソコンの中で文字にして字幕を作るため",
  });
}

/** 止めている途中なら、終わるまで次の取り込みを待たせる（同じタブを二重に取り込もうとすると失敗する） */
let stopping: Promise<void> = Promise.resolve();

function stopAsr(notify: boolean): Promise<void> {
  stopping = stopping.then(() => doStopAsr(notify));
  return stopping;
}

async function doStopAsr(notify: boolean): Promise<void> {
  const tab = asrTab;
  asrTab = null;
  asrPort = null;
  if (notify && tab !== null) {
    chrome.tabs.sendMessage(tab, { type: "yurudoku:asr", event: { kind: "stopped" } }).catch(() => {});
  }
  // モデルを読み込んだページは大きいので、使い終わったら閉じてメモリを返す
  if (await chrome.offscreen.hasDocument()) {
    await chrome.runtime.sendMessage({ target: "offscreen", type: "stop" }).catch(() => {});
    await chrome.offscreen.closeDocument().catch(() => {});
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "yurudoku-asr") return;
  asrPort = port;
  port.onDisconnect.addListener(() => {
    if (asrPort === port) void stopAsr(false);
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "yurudoku:asr-event") {
    // offscreen document からの知らせを、取り込んでいるタブへ渡す
    if (typeof message.tabId === "number" && message.tabId === asrTab) {
      chrome.tabs.sendMessage(message.tabId, { type: "yurudoku:asr", event: message.event }).catch(() => {});
    }
    return;
  }
  if (message?.type !== "yurudoku:asr-start" || sender.tab?.id === undefined) return;
  const tabId = sender.tab.id;
  (async () => {
    // 別のタブで取り込んでいたら止める（取り込めるのは1つのタブだけ）
    if (asrTab !== null && asrTab !== tabId) {
      const port = asrPort;
      await stopAsr(true);
      asrPort = port;
    }
    await stopping;
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    await ensureOffscreen();
    asrTab = tabId;
    const res = await chrome.runtime.sendMessage({
      target: "offscreen",
      type: "start",
      streamId,
      tabId,
      language: message.language,
      model: message.model,
    });
    if (!res?.ok) asrTab = null;
    return res ?? { ok: false, error: "音声認識の準備ができませんでした" };
  })().then(sendResponse, (e) => {
    asrTab = null;
    sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) });
  });
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === asrTab) void stopAsr(false);
});
