/**
 * How pages become what's on screen.
 *
 * A *leaf* is the cover, the title page, a written page or the end page. At
 * the default text size every leaf is one *screen*; with larger text a written
 * page can carry on over more. A *view* is what's open at once: one screen, or
 * two side by side when the book is spread open.
 */
export interface Screen {
  leaf: number;
  /** 0 for the start of the leaf, 1+ when it carries on */
  part: number;
}

export type View = readonly Screen[];

/**
 * Leaf 0 is the cover and always stands alone, so in a spread the title page
 * falls on the left and page 1 on the right, as in a printed book. The last
 * leaf, where the comments are, takes the whole spread too.
 *
 * @param parts screens each leaf needs, by leaf
 */
export function buildViews(parts: readonly number[], spread: boolean): View[] {
  const screens = parts.flatMap((count, leaf) =>
    Array.from({ length: Math.max(1, count) }, (_, part): Screen => ({ leaf, part })),
  );
  if (!spread) return screens.map((s) => [s]);
  const last = parts.length - 1;
  const inside = screens.filter((s) => s.leaf > 0 && s.leaf < last);
  const views: View[] = [[{ leaf: 0, part: 0 }]];
  for (let i = 0; i < inside.length; i += 2) views.push(inside.slice(i, i + 2));
  if (last > 0) views.push(screens.filter((s) => s.leaf === last));
  return views;
}

/** The view showing a leaf (its first screen unless `part` says otherwise) */
export function viewOf(views: readonly View[], leaf: number, part = 0): number {
  let firstOfLeaf = -1;
  for (const [i, view] of views.entries()) {
    for (const s of view) {
      if (s.leaf !== leaf) continue;
      if (s.part === part) return i;
      if (firstOfLeaf < 0) firstOfLeaf = i;
    }
  }
  return Math.max(0, firstOfLeaf);
}
