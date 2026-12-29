import { describe, expect, test } from "bun:test";
import { pdfHash } from "./pdf";
import { buildSpeech, MAX_SEGMENT_CHARS, toCues } from "./speech";
import { curlQuotes, pageToHtml, parsePage } from "./text";
import type { EssayPage } from "./types";
import { buildViews, viewOf } from "./views";

const page = (id: string, body: string, over: Partial<EssayPage> = {}): EssayPage => ({
  id,
  kind: "text",
  body,
  ...over,
});
const shape = (parts: number[], spread: boolean) =>
  buildViews(parts, spread).map((view) => view.map((s) => `${s.leaf}.${s.part}`).join("+"));

describe("views", () => {
  test("a spread opens with the cover alone, then the title page beside page 1", () => {
    // cover, title, 3 pages, end
    expect(shape([1, 1, 1, 1, 1, 1], true)).toEqual(["0.0", "1.0+2.0", "3.0+4.0", "5.0"]);
    expect(shape([1, 1, 1, 1, 1], true)).toEqual(["0.0", "1.0+2.0", "3.0", "4.0"]);
  });
  test("a page that overflows takes more screens, and one at a time on a phone", () => {
    expect(shape([1, 1, 2, 1, 1], true)).toEqual(["0.0", "1.0+2.0", "2.1+3.0", "4.0"]);
    expect(shape([1, 1, 2, 1], false)).toEqual(["0.0", "1.0", "2.0", "2.1", "3.0"]);
  });
  test("finds where a leaf is showing", () => {
    const views = buildViews([1, 1, 2, 1, 1], true);
    expect(viewOf(views, 2)).toBe(1);
    expect(viewOf(views, 2, 1)).toBe(2);
    expect(viewOf(views, 3)).toBe(2);
  });
});

describe("page text", () => {
  test("numbers sentences across blocks and marks them in the html", () => {
    const html = pageToHtml("One here. *Two* here.\n\n> Three.\n\n***\n\nFour.");
    expect(html).toContain('<span data-s="0">One here. </span>');
    expect(html).toContain('<em><span data-s="1">Two</span></em>');
    expect(html).toContain('<blockquote><p><span data-s="2">Three.</span></p></blockquote>');
    expect(html).toContain('<span data-s="3">Four.</span>');
  });
  test("never lets markup or script links through", () => {
    const html = pageToHtml('<img src=x onerror="alert(1)"> hi [go](javascript:alert(1)) <b>x</b>');
    expect(html).not.toMatch(/<img|<b>|href/);
    expect(html).toContain("&lt;b&gt;");
  });
  test("curls quotes without moving anything", () => {
    const text = `"Don't," she said. 'It's the '90s.'`;
    expect(curlQuotes(text)).toHaveLength(text.length);
    expect(curlQuotes(text)).toBe("“Don’t,” she said. ‘It’s the ’90s.’");
  });
  test("sentence offsets cover the block", () => {
    const [block] = parsePage("First one. Second **bold one**. Third?");
    if (block?.type !== "p") throw new Error("expected a paragraph");
    expect(block.sentences.map((s) => block.text.slice(s.start, s.end).trim())).toEqual([
      "First one.",
      "Second bold one.",
      "Third?",
    ]);
  });
});

describe("speech", () => {
  const words = (n: number, seed: string) =>
    Array.from({ length: n }, (_, i) => `${seed} sentence number ${i} goes here.`);
  const long = (seed: string) =>
    Array.from({ length: 60 }, (_, i) => words(8, `${seed}${i}`).join(" ")).map((body, i) =>
      page(`${seed}-${i}`, body, i === 0 ? { chapter: `Chapter ${seed}` } : {}),
    );
  const source = {
    title: "Title",
    subtitle: null,
    author: "Me",
    pages: [...long("A"), ...long("B")],
  };

  test("every sentence is read once, in order, in requests the model accepts", () => {
    const segments = buildSpeech(source, "v");
    expect(segments.every((s) => s.text.length <= MAX_SEGMENT_CHARS)).toBe(true);
    const said = segments.map((s) => s.text).join(" ");
    expect(said.match(/sentence number/g)).toHaveLength(120 * 8);
    expect(segments[0]?.text).toBe("Title.\n\nBy Me.");
    expect(segments.some((s) => s.text.startsWith("Chapter B."))).toBe(true);
  });

  test("changing a word only changes the part it's in", () => {
    const before = buildSpeech(source, "v").map((s) => s.hash);
    const pages = source.pages.map((p, i) =>
      i === 30 ? { ...p, body: p.body.replace("number 3", "number three") } : p,
    );
    const after = buildSpeech({ ...source, pages }, "v").map((s) => s.hash);
    expect(before.length).toBeGreaterThan(6);
    expect(after.filter((hash) => !before.includes(hash))).toHaveLength(1);
  });

  test("another voice is another recording", () => {
    const old = new Set(buildSpeech(source, "v").map((s) => s.hash));
    expect(buildSpeech(source, "w").some((s) => old.has(s.hash))).toBe(false);
  });

  test("a sentence running over a page break is one paragraph to the narrator", () => {
    const [, body] = buildSpeech(
      {
        title: "T",
        pages: [
          page("a", "It began here and", { chapter: "One" }),
          page("b", "ended there. Next.", { continues: true }),
        ],
      },
      "v",
    );
    expect(body?.text).toBe("One.\n\nIt began here and ended there. Next.");
    expect(body?.marks.map((m) => [m.page, m.s])).toEqual([
      ["a", -1],
      ["a", 0],
      ["b", 0],
      ["b", 1],
    ]);
  });

  test("cues come from the timings, counting an emoji as one character", () => {
    const text = "Hi 🙂. Yes.";
    const segment = {
      hash: "h",
      text,
      marks: [
        { page: "a", s: 0, at: 0 },
        { page: "a", s: 1, at: text.indexOf("Yes") },
      ],
    };
    const characters = [...text];
    const times = characters.map((_, i) => i / 10);
    const cues = toCues(segment, { characters, character_start_times_seconds: times }, 1000);
    expect(cues.map((c) => c.t)).toEqual([0, 600]);
    // Timings that don't match the text: placed by proportion instead
    expect(toCues(segment, null, 1100)[1]?.t).toBe(Math.round((7 / text.length) * 1100));
  });
});

test("the pdf is remade when anything on it changes", () => {
  const source = {
    slug: "s",
    title: "T",
    subtitle: null,
    author: "Me",
    dedication: null,
    published: null,
    coverColor: "plum",
    coverArt: null,
    pages: [page("a", "x")],
  };
  expect(pdfHash({ ...source })).toBe(pdfHash(source));
  expect(pdfHash({ ...source, coverColor: "moss" })).not.toBe(pdfHash(source));
  expect(pdfHash({ ...source, pages: [page("a", "y")] })).not.toBe(pdfHash(source));
});
