import type { Link, PhrasingContent, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { EssayPage } from "./types";

/**
 * A page's Markdown, reduced to the few things a book page has. The reader's
 * HTML, the narration script and the PDF are all built from this one tree, so
 * they can't disagree about where a sentence starts.
 *
 * Raw HTML in the source is kept as visible text, never as markup.
 */
export interface Run {
  text: string;
  em?: boolean;
  strong?: boolean;
  href?: string;
}

/** A sentence, as offsets into its block's text (which is its runs, joined) */
export interface Sentence {
  /** Number on the page, counting every block */
  s: number;
  start: number;
  end: number;
}

export type Block =
  | { type: "p" | "quote" | "heading" | "item"; runs: Run[]; text: string; sentences: Sentence[] }
  | { type: "break" };

const parser = unified().use(remarkParse).use(remarkGfm);
const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

/** Links are written by the author, but a pasted `javascript:` URL should still go nowhere */
function safeHref(node: Link): string | undefined {
  return /^(https?:|mailto:|\/|#)/i.test(node.url) ? node.url : undefined;
}

function collectRuns(nodes: readonly PhrasingContent[], style: Omit<Run, "text">, out: Run[]) {
  for (const node of nodes) {
    switch (node.type) {
      case "text":
      case "inlineCode":
      case "html":
        out.push({ ...style, text: node.value });
        break;
      case "break":
        out.push({ ...style, text: "\n" });
        break;
      case "emphasis":
        // Emphasis inside emphasis goes upright, as it does in print
        collectRuns(node.children, { ...style, em: !style.em }, out);
        break;
      case "strong":
        collectRuns(node.children, { ...style, strong: true }, out);
        break;
      case "link":
        collectRuns(node.children, { ...style, href: safeHref(node) }, out);
        break;
      default:
        if ("children" in node) collectRuns(node.children as PhrasingContent[], style, out);
    }
  }
}

/** Straight quotes to curly ones. One character for one character, so offsets hold. */
export function curlQuotes(text: string): string {
  return text
    .replace(/(^|[\s([{\u2014\u2013\u201c\u2018-])"/g, "$1\u201c")
    .replace(/"/g, "\u201d")
    .replace(/(^|[\s([{\u2014\u2013\u201c-])'(?!\d0s)/g, "$1\u2018")
    .replace(/'/g, "\u2019");
}

function toBlock(
  type: "p" | "quote" | "heading" | "item",
  children: readonly PhrasingContent[],
  nextSentence: () => number,
): Block | null {
  const raw: Run[] = [];
  collectRuns(children, {}, raw);
  const text = curlQuotes(raw.map((r) => r.text).join(""));
  if (!text.trim()) return null;

  // Curling looked at the whole block, so hand each run its own slice back
  let at = 0;
  const runs = raw.map((run) => {
    const slice = text.slice(at, at + run.text.length);
    at += run.text.length;
    return { ...run, text: slice };
  });

  const sentences = [...segmenter.segment(text)]
    .filter((part) => part.segment.trim())
    .map((part) => ({
      s: nextSentence(),
      start: part.index,
      end: part.index + part.segment.length,
    }));
  return { type, runs, text, sentences };
}

export function parsePage(body: string): Block[] {
  let count = 0;
  const next = () => count++;
  const blocks: Block[] = [];
  const add = (block: Block | null) => {
    if (block) blocks.push(block);
  };

  const walk = (nodes: readonly RootContent[], quoted: boolean) => {
    for (const node of nodes) {
      if (node.type === "thematicBreak") blocks.push({ type: "break" });
      else if (node.type === "heading") add(toBlock("heading", node.children, next));
      else if (node.type === "paragraph") add(toBlock(quoted ? "quote" : "p", node.children, next));
      else if (node.type === "blockquote") walk(node.children, true);
      else if (node.type === "list") {
        for (const item of node.children)
          for (const child of item.children)
            if (child.type === "paragraph") add(toBlock("item", child.children, next));
            else walk([child], quoted);
      } else if ("value" in node)
        add(toBlock("p", [{ type: "text", value: String(node.value) }], next));
    }
  };
  walk(parser.parse(body).children, false);
  return blocks;
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ESCAPES[c] ?? c);

/** Every piece of text wrapped in its sentence, so the player can light it up */
function runsToHtml(block: Exclude<Block, { type: "break" }>): string {
  let html = "";
  let at = 0;
  for (const run of block.runs) {
    const end = at + run.text.length;
    let inner = "";
    for (const sentence of block.sentences) {
      const from = Math.max(at, sentence.start);
      const to = Math.min(end, sentence.end);
      if (from >= to) continue;
      const piece = escapeHtml(block.text.slice(from, to)).replace(/\n/g, "<br>");
      inner += `<span data-s="${sentence.s}">${piece}</span>`;
    }
    if (run.strong) inner = `<strong>${inner}</strong>`;
    if (run.em) inner = `<em>${inner}</em>`;
    if (run.href) {
      const away = /^https?:/i.test(run.href) ? ' target="_blank" rel="noopener noreferrer"' : "";
      inner = `<a href="${escapeHtml(run.href)}"${away}>${inner}</a>`;
    }
    html += inner;
    at = end;
  }
  return html;
}

const TAGS = { p: "p", heading: "h3" } as const;

export function pageToHtml(body: string): string {
  return parsePage(body)
    .map((block) => {
      if (block.type === "break") return '<hr aria-hidden="true">';
      const inner = runsToHtml(block);
      if (block.type === "quote") return `<blockquote><p>${inner}</p></blockquote>`;
      if (block.type === "item") return `<p data-item="">${inner}</p>`;
      const tag = TAGS[block.type];
      return `<${tag}>${inner}</${tag}>`;
    })
    .join("");
}

export function countPageWords(page: EssayPage): number {
  if (page.kind === "plate") return 0;
  return page.body.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
