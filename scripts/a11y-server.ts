/**
 * 検査用のページを配る小さなサーバー。ゆる読を開いた状態の見本記事を返す。
 * Accessibility Insights for Web の CLI（URL を渡して検査する道具）で使う。
 *
 *   bun scripts/a11y-server.ts [port]
 *   http://localhost:4321/posts/fixture?theme=dark&view=sentence&ruby=0
 *
 * クエリはゆる読の設定（src/lib/settings.ts）として渡す。
 */
import { join, normalize } from "node:path";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");

const fixture = (await Bun.file(join(root, "test/fixtures/theletter-article.html")).text())
  // 見本の画像は手元で配る
  .replaceAll("https://cdn.example.test/", "/img/");

const SVG = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="160"><rect width="600" height="160" fill="${fill}"/></svg>`;

function page(url: URL): string {
  const settings: Record<string, string | number> = {};
  for (const [k, v] of url.searchParams) settings[k] = Number.isNaN(Number(v)) ? v : Number(v);
  const boot = `<script>
localStorage.setItem("yurudoku:settings", ${JSON.stringify(JSON.stringify(settings))});
window.__YURUDOKU_ASSET_BASE__ = "/assets/";
</script><script src="/content.js"></script>`;
  return fixture.replace("</body>", `${boot}</body>`);
}

export function startServer(port: number) {
  return Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/posts/fixture") return new Response(page(url), { headers: { "content-type": "text/html; charset=utf-8" } });
    if (url.pathname === "/content.js") return new Response(Bun.file(join(dist, "content.js")));
    if (url.pathname.startsWith("/img/")) {
      return new Response(SVG(url.pathname.includes("blue") ? "#ccd" : "#dcc"), { headers: { "content-type": "image/svg+xml" } });
    }
    if (url.pathname.startsWith("/assets/")) {
      const path = normalize(join(dist, url.pathname.slice("/assets/".length)));
      if (!path.startsWith(dist)) return new Response("", { status: 403 });
      const file = Bun.file(path);
      return (await file.exists()) ? new Response(file) : new Response("", { status: 404 });
    }
    return new Response("not found", { status: 404 });
  },
  });
}

if (import.meta.main) {
  const server = startServer(Number(process.argv[2] ?? 4321));
  console.log(`http://localhost:${server.port}/posts/fixture`);
}
