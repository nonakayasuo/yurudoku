/**
 * chrome.storage の薄い包み。拡張の外（テストや開発用ページ）では localStorage を使う。
 * 設定は端末をまたいで同期（sync）、しおりは端末内（local）に置く。
 */
type Area = "sync" | "local";

function chromeArea(area: Area): chrome.storage.StorageArea | undefined {
  return (globalThis as { chrome?: typeof chrome }).chrome?.storage?.[area];
}

export async function getItem<T>(area: Area, key: string): Promise<T | undefined> {
  const store = chromeArea(area);
  if (store) {
    const got = await store.get(key);
    return got[key] as T | undefined;
  }
  try {
    const raw = localStorage.getItem(`yurudoku:${key}`);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

export async function setItem<T>(area: Area, key: string, value: T): Promise<void> {
  const store = chromeArea(area);
  if (store) {
    await store.set({ [key]: value });
    return;
  }
  try {
    localStorage.setItem(`yurudoku:${key}`, JSON.stringify(value));
  } catch {
    // 保存できなくても読むことはできるので無視する
  }
}
