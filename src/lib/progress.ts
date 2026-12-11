import { getItem, setItem } from "./storage";

/** しおり。「全部読まなくていい、続きから読めばいい」ための記録 */
export interface Progress {
  /** スクロール位置（0〜1） */
  ratio: number;
  /** 最後に読み上げた文の番号 */
  item: number;
  at: number;
}

const KEY = "progress";
const MAX_ENTRIES = 300;

export function progressKey(loc: Pick<Location, "origin" | "pathname">): string {
  return loc.origin + loc.pathname;
}

export async function loadProgress(key: string): Promise<Progress | undefined> {
  const all = await getItem<Record<string, Progress>>("local", KEY);
  return all?.[key];
}

export async function saveProgress(key: string, p: Progress): Promise<void> {
  const all = (await getItem<Record<string, Progress>>("local", KEY)) ?? {};
  all[key] = p;
  const entries = Object.entries(all);
  if (entries.length > MAX_ENTRIES) {
    entries.sort((a, b) => b[1].at - a[1].at);
    await setItem("local", KEY, Object.fromEntries(entries.slice(0, MAX_ENTRIES)));
    return;
  }
  await setItem("local", KEY, all);
}
