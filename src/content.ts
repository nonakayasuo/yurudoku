import { audioSource, isShortVideoSite } from "./lib/audio-captions";
import type { CaptionSource } from "./lib/caption-source";
import { isSpotify, spotifySource } from "./lib/spotify";
import { isYouTubeWatch, youtubeSource } from "./lib/youtube";
import { CaptionPanel } from "./ui/caption-panel";
import { ReaderOverlay } from "./ui/overlay";

interface Toggleable {
  toggle(): Promise<void>;
}

declare global {
  interface Window {
    __yurudoku?: Toggleable;
    __yurudokuCaptions?: Toggleable;
  }
}

// ツールバーのボタン（または Alt+Shift+Y）を押すたびにこのファイルが差し込まれる。
// YouTube の動画ページでは字幕パネル、Spotify では歌詞パネル、TikTok・Instagram では音声から作る字幕パネル、
// それ以外では記事のゆる読モードを開く・閉じる。
const source: (() => CaptionSource) | null = isYouTubeWatch(location)
  ? youtubeSource
  : isSpotify(location)
    ? spotifySource
    : isShortVideoSite(location)
      ? () => audioSource({ site: "video" })
      : null;

if (source) {
  window.__yurudokuCaptions ??= new CaptionPanel(source());
  void window.__yurudokuCaptions.toggle();
} else {
  window.__yurudoku ??= new ReaderOverlay();
  void window.__yurudoku.toggle();
}
