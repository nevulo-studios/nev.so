import { type RefObject, useCallback, useEffect, useLayoutEffect, useState } from "react";

/**
 * Type sizes to try, largest first, before a page is allowed to carry on to a
 * second screen
 */
const FITS = [1, 0.96, 0.92, 0.88, 0.84, 0.8] as const;
const MIN_FONT_PX = 13.5;
const MAX_FONT_PX = 22;
/** Square ems a full page of 180 words needs, at the reader's line height */
const PAGE_EMS = 880;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Sets the type size for this screen and works out how many screens each
 * written page needs. Pages are written to a limit, so at the default size the
 * answer is one each: the type is sized to the room there is, then eased down
 * a little if one page is unusually full. Larger text than the page was made
 * for carries on instead.
 *
 * Everything is laid out for real (columns as wide as the page, so overflow
 * shows up as extra columns) and read back, before the browser paints.
 */
export function useScreens(
  root: RefObject<HTMLElement | null>,
  { leafCount, zoom, spread }: { leafCount: number; zoom: number; spread: boolean },
): number[] {
  const [parts, setParts] = useState<number[]>(() => Array(leafCount).fill(1));

  // biome-ignore lint/correctness/useExhaustiveDependencies: `spread` changes the page's width in CSS, so it has to measure again
  const measure = useCallback(() => {
    const el = root.current;
    if (!el) return;
    el.setAttribute("data-measuring", "");
    const flows = [...el.querySelectorAll<HTMLElement>("[data-flow]")];
    const sample = flows[0];
    let counts: number[] = [];
    if (sample && sample.clientWidth > 0) {
      const gap = Number.parseFloat(getComputedStyle(sample).columnGap) || 0;
      const base = clamp(
        Math.sqrt((sample.clientWidth * sample.clientHeight) / PAGE_EMS),
        MIN_FONT_PX,
        MAX_FONT_PX,
      );
      const lay = (fit: number) => {
        const px = Math.max(base * fit, MIN_FONT_PX) * zoom;
        el.style.setProperty("--type", `${px.toFixed(2)}px`);
        counts = flows.map((flow) =>
          Math.max(1, Math.round((flow.scrollWidth + gap) / (flow.clientWidth + gap))),
        );
        return counts.filter((n) => n > 1).length;
      };
      if (lay(FITS[0]) > 0 && zoom <= 1) {
        // The largest size that keeps as many pages whole as the smallest does.
        // On a very short window a few pages carry on whatever the size, and
        // shrinking the rest of the book for them helps nobody.
        let lo = 0;
        let hi: number = FITS.length - 1;
        const fewest = lay(FITS[hi] ?? 1);
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (lay(FITS[mid] ?? 1) <= fewest) hi = mid;
          else lo = mid + 1;
        }
        lay(FITS[lo] ?? 1);
      }
    }
    el.removeAttribute("data-measuring");

    const next: number[] = Array(leafCount).fill(1);
    for (const [i, flow] of flows.entries()) next[Number(flow.dataset.flow)] = counts[i] ?? 1;
    setParts((prev) =>
      prev.length === next.length && prev.every((n, i) => n === next[i]) ? prev : next,
    );
  }, [root, leafCount, zoom, spread]);

  useLayoutEffect(() => measure(), [measure]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let live = true;
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    // The book face changes every line break when it arrives
    Promise.all([
      document.fonts.load('400 16px "Literata"'),
      document.fonts.load('italic 400 16px "Literata"'),
    ])
      .then(() => live && later())
      .catch(() => {});
    const observer = new ResizeObserver(later);
    // The pages' own area, which also shrinks when the player takes room on a phone
    observer.observe(el.querySelector("main") ?? el);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [root, measure]);

  return parts;
}
