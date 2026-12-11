/**
 * Accessibility Insights for Web の CLI（accessibility-insights-scan、Microsoft）で、
 * ゆる読を開いた状態の見本記事を、背景・表示・ルビを変えて検査する。
 * axe-core で検査する scripts/a11y.py とは別の道具での確認として使う。
 *
 *   bun run build && bun scripts/ai-scan.ts
 *
 * 結果の HTML レポートは test-results/ai-scan/index.html。違反があれば終了コード 1。
 */
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { startServer } from "./a11y-server";

const root = join(import.meta.dir, "..");
const out = join(root, "test-results", "ai-scan");
const VERSION = "3.5.0";

const VARIANTS = [
  "theme=light",
  "theme=sepia",
  "theme=dark",
  "theme=contrast",
  "view=sentence",
  "ruby=0",
];

const server = startServer(0);
const base = `http://localhost:${server.port}/posts/fixture`;
const urls = VARIANTS.map((q) => `${base}?${q}`);
await rm(out, { recursive: true, force: true });

const proc = Bun.spawn(
  [
    "npx", "--yes", `accessibility-insights-scan@${VERSION}`,
    "--url", urls[0]!,
    "--inputUrls", ...urls.slice(1),
    "--maxUrls", String(urls.length),
    "--output", out,
    "--singleWorker",
  ],
  { stdout: "inherit", stderr: "inherit", env: { ...process.env, NO_COLOR: "1" } },
);
const code = await proc.exited;
server.stop(true);
if (code !== 0) {
  console.error(`accessibility-insights-scan が失敗しました（終了コード ${code}）`);
  process.exit(1);
}

// 結果（axe 形式の JSON）を読む。ゆる読の画面の中の要素が検査されたことも確かめる
interface AxeResult {
  url: string;
  passes: { nodes: { target: unknown }[] }[];
  violations: { id: string; help: string; nodes: { target: unknown; failureSummary?: string }[] }[];
  incomplete: { id: string; nodes: unknown[] }[];
}
const dir = join(out, "key_value_stores", "scan-results");
const files = (await readdir(dir)).filter((f) => f.endsWith(".axe.json"));
let problems = 0;
const seen = new Set<string>();
console.log("\n■ Accessibility Insights for Web");
for (const f of files) {
  const r = JSON.parse(await readFile(join(dir, f), "utf8")) as AxeResult;
  const query = new URL(r.url).search || "(既定)";
  seen.add(r.url);
  const inside = r.passes.flatMap((p) => p.nodes).filter((n) => JSON.stringify(n.target).includes("yurudoku-reader")).length;
  if (r.violations.length) {
    problems += r.violations.length;
    for (const v of r.violations) console.log(`  ✗ ${query} ${v.id}: ${v.help} ${JSON.stringify(v.nodes.slice(0, 3).map((n) => n.target))}`);
  } else if (inside === 0) {
    problems++;
    console.log(`  ✗ ${query} ゆる読の画面が検査されていない（開く前に検査が終わった可能性）`);
  } else {
    console.log(`  ✓ ${query} 違反なし（ゆる読の画面の要素 ${inside} 個が合格）`);
  }
  for (const i of r.incomplete) console.log(`  ? ${query} 要目視: ${i.id}（${i.nodes.length} 件）`);
}
for (const u of urls) {
  if (!seen.has(u)) {
    problems++;
    console.log(`  ✗ ${new URL(u).search} が検査されていない`);
  }
}
console.log(problems ? `\n問題 ${problems} 件（レポート: ${join(out, "index.html")}）` : `\nすべて合格（レポート: ${join(out, "index.html")}）`);
process.exit(problems ? 1 : 0);
