import { ReaderOverlay } from "./ui/overlay";

declare global {
  interface Window {
    __yurudoku?: ReaderOverlay;
  }
}

// ツールバーのボタン（または Alt+Shift+Y）を押すたびにこのファイルが差し込まれる。
// 2回目以降は開いている画面を閉じる。
const existing = window.__yurudoku;
if (existing) {
  void existing.toggle();
} else {
  const overlay = new ReaderOverlay();
  window.__yurudoku = overlay;
  void overlay.open();
}
