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
