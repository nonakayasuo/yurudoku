/**
 * 書き手向けチェック（dist-web）を手元で開く。
 *   bun run checker   → http://localhost:4173/
 */
import { join, normalize } from "node:path";

const root = join(import.meta.dir, "..", "dist-web");
const port = Number(process.env.PORT ?? 4173);

Bun.serve({
  port,
  hostname: "127.0.0.1",
  async fetch(req) {
    const path = new URL(req.url).pathname;
    const rel = normalize(path === "/" ? "index.html" : path.slice(1));
    if (rel.startsWith("..")) return new Response("Not Found", { status: 404 });
    const file = Bun.file(join(root, rel));
    return (await file.exists()) ? new Response(file) : new Response("Not Found", { status: 404 });
  },
});
console.log(`ゆる読チェック: http://localhost:${port}/`);
