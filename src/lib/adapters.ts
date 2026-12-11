/**
 * サイトごとの本文の場所。サイトの HTML が変わったらここを直す。
 * 合わないページは Readability（Firefox のリーダービューと同じ仕組み）で本文を推定する。
 */
export interface Adapter {
  id: string;
  /** このページに使うか */
  match: (loc: Pick<Location, "hostname" | "pathname">, doc: Document) => boolean;
  /** 本文 */
  body: string;
  /** 記事タイトル（なければ og:title） */
  title?: string;
  /** サブタイトル・リード文 */
  lead?: string;
  /** 本文から取り除くもの（購読ボタンなど） */
  remove?: readonly string[];
}

export const ADAPTERS: readonly Adapter[] = [
  {
    id: "theletter",
    match: (loc, doc) =>
      (loc.hostname === "theletter.jp" || loc.hostname.endsWith(".theletter.jp")) &&
      loc.pathname.startsWith("/posts/") &&
      !!doc.querySelector(".web-post"),
    body: ".web-post",
    title: "main h1",
    lead: "main h1 + div",
  },
  {
    // 独自ドメインの Substack もあるので、ホスト名ではなく本文の構造で見分ける
    id: "substack",
    match: (_loc, doc) => !!doc.querySelector(".available-content .body.markup"),
    body: ".available-content .body.markup",
    title: "h1.post-title",
    lead: "h3.subtitle",
    remove: [
      ".subscription-widget-wrap",
      ".subscription-widget-wrap-editor",
      ".button-wrapper",
      ".captioned-button-wrap",
      ".image-link-expand",
      ".footnote-anchor-container",
    ],
  },
  {
    id: "note",
    match: (loc, doc) => loc.hostname === "note.com" && !!doc.querySelector("#note-body"),
    body: "#note-body",
    title: "h1",
  },
];

export function findAdapter(loc: Pick<Location, "hostname" | "pathname">, doc: Document): Adapter | undefined {
  return ADAPTERS.find((a) => a.match(loc, doc));
}
