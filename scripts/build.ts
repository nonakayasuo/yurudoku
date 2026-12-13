/**
 * dist/ に Chrome で読み込める拡張を作る。
 *   bun run build          一度だけ
 *   bun run watch          src を見張って作り直す
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { watch } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");
/** 書き手向けチェック（ふつうの Web ページ） */
const distWeb = join(root, "dist-web");

async function build(): Promise<boolean> {
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });
  const result = await Bun.build({
    entrypoints: [join(root, "src/content.ts"), join(root, "src/background.ts")],
    outdir: dist,
    target: "browser",
    // executeScript で差し込むので ES モジュールではなく即時関数にする
    format: "iife",
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    return false;
  }
  await cp(join(root, "src/manifest.json"), join(dist, "manifest.json"));
  await cp(join(root, "src/icons"), join(dist, "icons"), { recursive: true });
  await copyFonts();
  await cp(join(root, "THIRD_PARTY_NOTICES.md"), join(dist, "THIRD_PARTY_NOTICES.md"));
  await cp(join(root, "LICENSE"), join(dist, "LICENSE"));
  await cp(join(root, "node_modules/@patdx/kuromoji/dict"), join(dist, "dict"), { recursive: true });
  if (!(await buildOffscreen())) return false;
  if (!(await buildWeb())) return false;
  console.log(`built → ${dist}, ${distWeb}`);
  return true;
}

/** 音声から字幕を作る裏側のページ。音声認識（transformers.js）は大きいので、ここだけに入れる */
async function buildOffscreen(): Promise<boolean> {
  const result = await Bun.build({
    entrypoints: [join(root, "src/offscreen.ts")],
    outdir: dist,
    target: "browser",
    format: "esm",
    minify: true,
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    return false;
  }
  await cp(join(root, "src/offscreen.html"), join(dist, "offscreen.html"));
  await cp(join(root, "src/asr/worklet.js"), join(dist, "asr-worklet.js"));
  // onnxruntime の wasm は外から読み込まず、拡張の中に置く（transformers.js が使うのは asyncify 版）
  await mkdir(join(dist, "ort"), { recursive: true });
  for (const f of ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"]) {
    await cp(join(root, "node_modules/onnxruntime-web/dist", f), join(dist, "ort", f));
  }
  return true;
}

async function buildWeb(): Promise<boolean> {
  await rm(distWeb, { recursive: true, force: true });
  await mkdir(distWeb, { recursive: true });
  const result = await Bun.build({
    entrypoints: [join(root, "src/checker/main.ts")],
    outdir: distWeb,
    naming: "checker.js",
    target: "browser",
    format: "iife",
    minify: true,
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    return false;
  }
  await cp(join(root, "web/index.html"), join(distWeb, "index.html"));
  await cp(join(root, "web/checker.css"), join(distWeb, "checker.css"));
  await cp(join(root, "src/icons/icon-128.png"), join(distWeb, "icon-128.png"));
  return true;
}

/** 同梱する書体（fontsource の分割済み woff2）。id は src/lib/settings.ts の FontId */
const FONT_SOURCES = [
  { id: "ud", family: "Yurudoku BIZ UDPGothic", pkg: "@fontsource/biz-udpgothic", weights: { "400": "400", "700": "700" } },
  // Klee One は 400 と 600 だけなので、600 を太字（700）にも使う
  { id: "kyokasho", family: "Yurudoku Klee One", pkg: "@fontsource/klee-one", weights: { "400": "400", "600": "600 900" } },
];

/** fontsource の CSS から分割ファイルと unicode-range を読み取り、dist/fonts に manifest と一緒に置く */
async function copyFonts(): Promise<void> {
  const outDir = join(dist, "fonts");
  await mkdir(outDir, { recursive: true });
  const manifest: Record<string, { family: string; faces: unknown[] }> = {};
  for (const src of FONT_SOURCES) {
    const faces: unknown[] = [];
    for (const [cssWeight, weight] of Object.entries(src.weights)) {
      const css = await readFile(join(root, "node_modules", src.pkg, `${cssWeight}.css`), "utf8");
      for (const block of css.split("@font-face").slice(1)) {
        const file = block.match(/url\(\.\/files\/([^)]+\.woff2)\)/)?.[1];
        const range = block.match(/unicode-range:\s*([^;]+);/)?.[1]?.trim();
        if (!file || !range) continue;
        await cp(join(root, "node_modules", src.pkg, "files", file), join(outDir, file));
        faces.push({ file: `fonts/${file}`, weight, unicodeRange: range, ranges: parseRanges(range) });
      }
    }
    manifest[src.id] = { family: src.family, faces };
  }
  await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest));
}

function parseRanges(range: string): [number, number][] {
  return range.split(",").map((part) => {
    const [a, b] = part.trim().replace(/^U\+/i, "").split("-");
    const start = Number.parseInt(a!.replace(/\?/g, "0"), 16);
    const end = Number.parseInt((b ?? a!).replace(/\?/g, "F"), 16);
    return [start, end];
  });
}

const ok = await build();
if (process.argv.includes("--watch")) {
  console.log("watching src/ …");
  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(join(root, "src"), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => void build(), 100);
  });
} else if (!ok) {
  process.exit(1);
}
