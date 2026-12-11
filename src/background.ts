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
