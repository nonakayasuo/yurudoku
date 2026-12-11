import { isYouTubeWatch } from "./lib/youtube";
import { ReaderOverlay } from "./ui/overlay";
import { YouTubePanel } from "./ui/youtube-panel";

interface Toggleable {
  toggle(): Promise<void>;
}

declare global {
  interface Window {
    __yurudoku?: Toggleable;
    __yurudokuYouTube?: Toggleable;
  }
}

// ツールバーのボタン（または Alt+Shift+Y）を押すたびにこのファイルが差し込まれる。
// YouTube の動画ページでは字幕パネル、それ以外では記事のゆる読モードを開く・閉じる。
if (isYouTubeWatch(location)) {
  window.__yurudokuYouTube ??= new YouTubePanel();
  void window.__yurudokuYouTube.toggle();
} else {
  window.__yurudoku ??= new ReaderOverlay();
  void window.__yurudoku.toggle();
}
