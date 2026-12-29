import { createHash } from "node:crypto";
import { parsePage } from "./text";
import { type EssayPage, type NarrationCue, TITLE_PAGE_ID } from "./types";

/** A sentence to be read, and what separates it from the one before */
interface Unit {
  page: string;
  s: number;
  text: string;
  /** Opens a paragraph, so a segment may start here */
  opens: boolean;
  /** Opens a chapter, so a segment must start here */
  chapter: boolean;
}

export interface SpeechSegment {
  hash: string;
  text: string;
  /** Where each sentence starts in `text`, in UTF-16 units */
  marks: { page: string; s: number; at: number }[];
}

/** eleven_multilingual_v2 takes 10,000 characters a request */
export const MAX_SEGMENT_CHARS = 9000;
/** Below this, a paragraph never ends a segment by choice */
const MIN_SEGMENT_CHARS = 2500;

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const clean = (text: string) => text.replace(/\s+/g, " ").trim();

export interface SpeechSource {
  title: string;
  subtitle?: string | null;
  author?: string | null;
  pages: readonly EssayPage[];
}

function toUnits({ title, subtitle, author, pages }: SpeechSource): Unit[] {
  const intro = [title, subtitle, author ? `By ${author}` : null]
    .map((line) => clean(line ?? ""))
    .filter(Boolean)
    .map((line) => (/[.!?…]$/.test(line) ? line : `${line}.`));
  const units: Unit[] = intro.map((text, s) => ({
    page: TITLE_PAGE_ID,
    s,
    text,
    opens: true,
    chapter: false,
  }));

  for (const page of pages) {
    if (page.kind === "plate") continue;
    const chapter = clean(page.chapter ?? "");
    if (chapter) {
      const spoken = /[.!?…]$/.test(chapter) ? chapter : `${chapter}.`;
      // -1: the chapter title sits outside the page's numbered sentences
      units.push({ page: page.id, s: -1, text: spoken, opens: true, chapter: true });
    }
    let first = true;
    for (const block of parsePage(page.body)) {
      if (block.type === "break") continue;
      for (const [i, sentence] of block.sentences.entries()) {
        const text = clean(block.text.slice(sentence.start, sentence.end));
        const runsOn = first && Boolean(page.continues) && !chapter;
        units.push({
          page: page.id,
          s: sentence.s,
          text,
          opens: i === 0 && !runsOn,
          chapter: false,
        });
        first = false;
      }
    }
  }
  return units;
}

/**
 * Splits the essay into requests. Chapters always start a new one. Inside a
 * long chapter the cuts depend on the words around them, not on a running
 * count, so changing one paragraph re-records its own segment and leaves the
 * others (and what they cost) alone.
 */
export function buildSpeech(source: SpeechSource, voiceKey: string): SpeechSegment[] {
  const groups: Unit[][] = [];
  let current: Unit[] = [];
  let size = 0;
  const cut = () => {
    if (current.length) groups.push(current);
    current = [];
    size = 0;
  };

  for (const unit of toUnits(source)) {
    const quietSpot =
      unit.opens && size >= MIN_SEGMENT_CHARS && Number.parseInt(sha(unit.text)[0] ?? "0", 16) < 4;
    if (unit.chapter || quietSpot || size + unit.text.length + 2 > MAX_SEGMENT_CHARS) cut();
    current.push(unit);
    size += unit.text.length + 2;
  }
  cut();

  return groups.map((units) => {
    let text = "";
    const marks: SpeechSegment["marks"] = [];
    for (const unit of units) {
      if (text) text += unit.opens ? "\n\n" : " ";
      marks.push({ page: unit.page, s: unit.s, at: text.length });
      text += unit.text;
    }
    return { hash: sha(`${voiceKey}\n${text}`), text, marks };
  });
}

/** Characters billed for a full recording */
export const speechLength = (segments: readonly SpeechSegment[]) =>
  segments.reduce((sum, s) => sum + s.text.length, 0);

export interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
}

/**
 * Turns per-character timings into sentence cues. The service returns one
 * entry per character it was sent; if it ever returns something else, sentences
 * are placed by how far through the text they are, which is close enough to
 * turn a page on.
 */
export function toCues(segment: SpeechSegment, alignment: Alignment | null, durationMs: number) {
  const starts = alignment?.character_start_times_seconds ?? [];
  const chars = alignment?.characters ?? [];
  const exact = chars.length === starts.length && chars.join("") === segment.text;
  // Entries are whole characters, offsets are UTF-16 units: an emoji is 1 vs 2
  const index = new Map<number, number>();
  if (exact) {
    let at = 0;
    for (const [i, c] of chars.entries()) {
      index.set(at, i);
      at += c.length;
    }
  }
  return segment.marks.map(({ page, s, at }): NarrationCue => {
    const seconds = exact ? starts[index.get(at) ?? -1] : undefined;
    const t = seconds !== undefined ? seconds * 1000 : (at / segment.text.length) * durationMs;
    return { page, s, t: Math.round(t) };
  });
}
