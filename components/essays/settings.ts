/** Reader preferences and bookmarks, kept on this device only */

export type Paper = "auto" | "paper" | "sepia" | "night";

export interface ReaderSettings {
  paper: Paper;
  /** Index into ZOOMS */
  size: number;
  /** Narration speed */
  rate: number;
}

/** Text sizes. At the first two every page fits one screen; past that, pages carry on. */
export const ZOOMS = [0.9, 1, 1.16, 1.34, 1.55] as const;
export const RATES: readonly number[] = [0.8, 1, 1.2, 1.5, 1.8];
export const DEFAULT_SETTINGS: ReaderSettings = { paper: "auto", size: 1, rate: 1 };

const SETTINGS_KEY = "essay-reader";
const placeKey = (slug: string) => `essay-place:${slug}`;

function read<T>(key: string): Partial<T> | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private mode or a full disk: reading still works, it just isn't remembered
  }
}

export function loadSettings(): ReaderSettings {
  const saved = read<ReaderSettings>(SETTINGS_KEY) ?? {};
  const size = saved.size ?? DEFAULT_SETTINGS.size;
  return {
    paper: ["paper", "sepia", "night"].includes(saved.paper ?? "")
      ? (saved.paper as Paper)
      : "auto",
    size: ZOOMS[size] === undefined ? DEFAULT_SETTINGS.size : size,
    rate: RATES.includes(saved.rate as number) ? (saved.rate as number) : DEFAULT_SETTINGS.rate,
  };
}

export const saveSettings = (settings: ReaderSettings) => write(SETTINGS_KEY, settings);

/** Bookmarks hold the page's id, so they survive pages being added before it */
export const loadPlace = (slug: string) => read<{ page: string }>(placeKey(slug))?.page ?? null;
export const savePlace = (slug: string, page: string | null) =>
  write(placeKey(slug), page ? { page } : null);
