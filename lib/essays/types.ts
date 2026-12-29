/** One written page. The order in `essays.pages` is the page order. */
export interface EssayPage {
  /** Stable across edits and reordering; narration cues point at it */
  id: string;
  /** "plate" is a full-page image, with `body` as its caption */
  kind: "text" | "plate";
  /** Set on the page a chapter opens on */
  chapter?: string | null;
  /** Markdown: paragraphs, *italic*, **bold**, > quotes, links and *** breaks */
  body: string;
  /** The first paragraph carries on from the last one of the page before */
  continues?: boolean;
  image?: string | null;
  alt?: string | null;
}

/** When a sentence starts, in ms from the start of its segment */
export interface NarrationCue {
  /** EssayPage id, or TITLE_PAGE_ID for the spoken title */
  page: string;
  /** Sentence number on that page, matching `data-s` in the page's HTML */
  s: number;
  t: number;
}

export interface NarrationSegment {
  url: string;
  durationMs: number;
  cues: NarrationCue[];
}

export interface Narration {
  voice: string;
  model: string;
  /** Hashes in playing order. Only ever replaced whole, by a finished run. */
  order: string[];
  /** Everything recorded so far, by content hash, so an edit reuses the rest */
  segments: Record<string, NarrationSegment>;
}

/** What the reader gets: the segments in order, nothing else */
export type NarrationTrack = NarrationSegment[];

export const TITLE_PAGE_ID = "title";
