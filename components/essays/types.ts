import type { CoverStyle } from "@/lib/essays/cover";
import type { NarrationTrack } from "@/lib/essays/types";
import type { PublicEngagement } from "@/src/db/queries/engagement";

export interface CoverInfo {
  title: string;
  subtitle: string | null;
  author: string;
  color: string;
  style: CoverStyle;
  image: string | null;
}

/** A written page, rendered on the server */
export interface ReaderPage {
  id: string;
  kind: "text" | "plate";
  chapter: string | null;
  /** The page's words, or the caption under a plate */
  html: string;
  /** Starts in the middle of a paragraph */
  continues: boolean;
  words: number;
  image: string | null;
  alt: string | null;
}

export interface ReaderEssay {
  postId: number;
  slug: string;
  cover: CoverInfo;
  description: string;
  dedication: string | null;
  /** Already formatted, so server and browser agree on it */
  published: string | null;
  pageCount: number;
  minutes: number;
  pages: ReaderPage[];
  track: NarrationTrack | null;
  /** Set when the reader's tier doesn't cover it; `pages` is then empty */
  lockedTo: string | null;
  next: (CoverInfo & { slug: string }) | null;
}

export interface OpenedEssay {
  essay: ReaderEssay;
  engagement: PublicEngagement | null;
}
