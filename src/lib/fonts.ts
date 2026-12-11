import { assetUrl } from "./assets";

/** scripts/build.ts が dist/fonts/manifest.json に書き出す、書体の分割ファイルの一覧 */
export interface FontManifest {
  [fontId: string]: {
    family: string;
    faces: { file: string; weight: string; unicodeRange: string; ranges: [number, number][] }[];
  };
}

let manifest: Promise<FontManifest | null> | undefined;
const loaded = new Map<string, Promise<void>>();

/** 文字列に含まれるコードポイント（重複なし・昇順） */
export function codePoints(text: string): number[] {
  const set = new Set<number>();
  for (const ch of text) set.add(ch.codePointAt(0)!);
  return [...set].sort((a, b) => a - b);
}

/** 昇順の cps のどれかが [start, end] に入るか */
export function hitsRange(cps: number[], [start, end]: [number, number]): boolean {
  let lo = 0;
  let hi = cps.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cps[mid]! < start) lo = mid + 1;
    else hi = mid;
  }
  return lo < cps.length && cps[lo]! <= end;
}

/**
 * 同梱の書体のうち、text に使われている文字を含む分割ファイルだけを読み込む。
 * URL ではなく中身（ArrayBuffer）で登録するので、ページの CSP（font-src）に左右されない。
 * 同梱の書体がない書体 ID や、拡張の外では何もしない。
 */
export async function loadFontFor(fontId: string, text: string): Promise<void> {
  const url = assetUrl("fonts/manifest.json");
  if (!url || typeof FontFace === "undefined") return;
  manifest ??= fetch(url)
    .then((r) => (r.ok ? (r.json() as Promise<FontManifest>) : null))
    .catch(() => null);
  const entry = (await manifest)?.[fontId];
  if (!entry) return;
  const cps = codePoints(text);
  const needed = entry.faces.filter((f) => f.ranges.some((r) => hitsRange(cps, r)));
  await Promise.all(
    needed.map((face) => {
      let p = loaded.get(face.file);
      if (!p) {
        // 失敗したら次に開いたとき読み直せるように外す
        p = loadFace(entry.family, face).catch(() => {
          loaded.delete(face.file);
        });
        loaded.set(face.file, p);
      }
      return p;
    }),
  );
}

async function loadFace(family: string, face: FontManifest[string]["faces"][number]): Promise<void> {
  const url = assetUrl(face.file);
  if (!url) return;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${face.file}: ${res.status}`);
  const ff = new FontFace(family, await res.arrayBuffer(), { weight: face.weight, unicodeRange: face.unicodeRange });
  await ff.load();
  document.fonts.add(ff);
}
