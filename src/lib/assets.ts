/**
 * 拡張に同梱したファイル（書体・辞書）の URL。
 * 拡張の外（scripts/a11y.py などの検査）では window.__YURUDOKU_ASSET_BASE__ を基準にする。
 */
export function assetUrl(path: string): string | null {
  const runtime = (globalThis as { chrome?: typeof chrome }).chrome?.runtime;
  if (typeof runtime?.getURL === "function" && runtime.id) return runtime.getURL(path);
  const base = (globalThis as { __YURUDOKU_ASSET_BASE__?: string }).__YURUDOKU_ASSET_BASE__;
  return base ? base + path : null;
}
