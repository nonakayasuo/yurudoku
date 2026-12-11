/**
 * dist/ に Chrome で読み込める拡張を作る。
 *   bun run build          一度だけ
 *   bun run watch          src を見張って作り直す
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { watch } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");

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
  console.log(`built → ${dist}`);
  return true;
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
