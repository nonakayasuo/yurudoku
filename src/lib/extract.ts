import { Readability } from "@mozilla/readability";
import { findAdapter } from "./adapters";
import { sanitize } from "./sanitize";

export interface Extracted {
  title: string;
  lead: string;
  byline: string;
  content: DocumentFragment;
  /** どの方法で本文を取ったか（adapter の id か "readability"） */
  source: string;
}

type Loc = Pick<Location, "hostname" | "pathname" | "href">;

/** 対応サイト以外のページを記事とみなす最低の文字数 */
const MIN_ARTICLE_CHARS = 100;

/**
 * 表示中のページから本文を取り出す。
 * 対応サイトは表示されている要素だけを複製する（有料部分など、読者に見えていないものは読まない）。
 */
export function extract(doc: Document, loc: Loc): Extracted | null {
  const adapter = findAdapter(loc, doc);
  if (adapter) {
    const body = doc.querySelector(adapter.body);
    if (body) {
      const content = sanitize(body, doc, { baseUrl: loc.href, visibleOnly: true, remove: adapter.remove });
      return {
        title: text(doc, adapter.title) || meta(doc, "og:title") || doc.title,
        lead: text(doc, adapter.lead),
        byline: meta(doc, "author"),
        content,
        source: adapter.id,
      };
    }
  }
  return extractWithReadability(doc, loc);
}

function extractWithReadability(doc: Document, loc: Loc): Extracted | null {
  const article = new Readability(doc.cloneNode(true) as Document, { charThreshold: 200 }).parse();
  if (!article?.content) return null;
  // Readability はごく短いページでも何かを返すので、記事と呼べない長さなら「本文なし」とする
  if ((article.textContent ?? "").replace(/\s/g, "").length < MIN_ARTICLE_CHARS) return null;
  const parsed = new DOMParser().parseFromString(article.content, "text/html");
  return {
    title: article.title || meta(doc, "og:title") || doc.title,
    lead: "",
    byline: article.byline ?? "",
    content: sanitize(parsed.body, doc, { baseUrl: loc.href }),
    source: "readability",
  };
}

function text(doc: Document, selector?: string): string {
  if (!selector) return "";
  return doc.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

function meta(doc: Document, name: string): string {
  const el = doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
  return el?.getAttribute("content")?.trim() ?? "";
}
