import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { EASE } from "@/constants/motion";
import type { View } from "@/lib/essays/views";
import { reducedMotion } from "@/lib/motion";

const IN_MS = 520;
const OUT_MS = 300;
/** Holding an arrow key down flicks through instead of queueing up */
const QUICK_MS = 160;

interface Options {
  stage: RefObject<HTMLElement | null>;
  views: readonly View[];
  view: number;
  /** Moves by one view; false when there is nowhere to go */
  step: (by: 1 | -1) => boolean;
  /** A tap in the middle of the page */
  onMiddleTap: () => void;
}

const hide = (el: HTMLElement) => {
  // Out of the way of the keyboard and screen readers, but the browser's own
  // search can still turn to it (inert would rule that out)
  el.setAttribute("hidden", "until-found");
  el.inert = false;
};
const show = (el: HTMLElement) => {
  el.removeAttribute("hidden");
  el.inert = false;
};

/**
 * Turns pages. The view that was open fades and slides away while the new one
 * slides in from the side it's coming from; under reduced motion they swap.
 * Only transform and opacity move, driven by the Web Animations API, so a turn
 * never re-renders the page it's moving.
 */
export function usePageTurn({ stage, views, view, step, onMiddleTap }: Options) {
  const last = useRef<{ views: readonly View[]; view: number } | null>(null);
  const running = useRef<Animation[]>([]);
  /** Where a finger let go, so the turn carries on from there */
  const releasedAt = useRef(0);
  const lastTurn = useRef(0);

  const sheetsOf = useCallback(
    (v: View | undefined) =>
      (v ?? []).flatMap(
        ({ leaf, part }) =>
          stage.current?.querySelector<HTMLElement>(`[data-screen="${leaf}-${part}"]`) ?? [],
      ),
    [stage],
  );

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const before = last.current;
    last.current = { views, view };
    for (const animation of running.current) animation.cancel();
    running.current = [];

    const incoming = sheetsOf(views[view]);
    // A new layout (rotation, text size) isn't a turn, so nothing moves
    const turned = before !== null && before.views === views && before.view !== view;
    const outgoing = turned ? sheetsOf(views[before.view]) : [];
    for (const sheet of el.querySelectorAll<HTMLElement>("[data-screen]")) {
      if (incoming.includes(sheet)) show(sheet);
      else hide(sheet);
      sheet.style.zIndex = "";
    }

    const from = releasedAt.current;
    releasedAt.current = 0;
    if (!turned || reducedMotion()) return;

    const now = performance.now();
    const quick = now - lastTurn.current < 260;
    lastTurn.current = now;
    const direction = view > before.view ? 1 : -1;
    const phone = el.clientWidth < 700;
    const distance = phone ? el.clientWidth * 0.42 : Math.min(120, el.clientWidth * 0.07);
    const easing = EASE.silk;

    for (const sheet of outgoing) {
      sheet.removeAttribute("hidden");
      sheet.inert = true;
      const away = sheet.animate(
        [
          { transform: `translate3d(${from}px,0,0)`, opacity: 1 - Math.abs(from) / 900 },
          { transform: `translate3d(${-direction * distance}px,0,0)`, opacity: 0 },
        ],
        { duration: quick ? QUICK_MS : OUT_MS, easing, fill: "both" },
      );
      away.onfinish = () => {
        hide(sheet);
        away.cancel();
      };
      running.current.push(away);
    }
    for (const sheet of incoming) {
      sheet.style.zIndex = "1";
      running.current.push(
        sheet.animate(
          [
            { transform: `translate3d(${direction * distance}px,0,0)`, opacity: 0 },
            { transform: "none", opacity: 1 },
          ],
          { duration: quick ? QUICK_MS : IN_MS, easing, fill: "backwards" },
        ),
      );
    }
  }, [stage, views, view, sheetsOf]);

  // Swipes and taps
  const latest = useRef({ step, onMiddleTap, views, view });
  latest.current = { step, onMiddleTap, views, view };
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let start: { id: number; x: number; y: number; t: number } | null = null;
    let dragging = false;
    let dx = 0;

    const current = () => sheetsOf(latest.current.views[latest.current.view]);
    const place = (x: number) => {
      for (const sheet of current()) {
        sheet.style.transform = x ? `translate3d(${x}px,0,0)` : "";
        sheet.style.opacity = x ? String(1 - Math.abs(x) / 900) : "";
      }
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || !e.isPrimary) {
        start = null;
        return;
      }
      start = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
      dragging = false;
      dx = 0;
    };
    const move = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const x = e.clientX - start.x;
      const y = e.clientY - start.y;
      if (!dragging) {
        if (Math.abs(x) < 8 || Math.abs(x) < Math.abs(y)) return;
        if (window.getSelection()?.isCollapsed === false) return;
        dragging = true;
      }
      const { view: at, views: all } = latest.current;
      const blocked = (x > 0 && at === 0) || (x < 0 && at === all.length - 1);
      dx = blocked ? x * 0.18 : x;
      if (!reducedMotion()) place(dx);
    };
    const up = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const { t, x: startX } = start;
      start = null;
      const target = e.target as Element | null;
      if (dragging) {
        const speed = Math.abs(dx) / Math.max(1, e.timeStamp - t);
        const far = Math.abs(dx) > el.clientWidth * 0.18 || (speed > 0.35 && Math.abs(dx) > 24);
        const moving = current();
        place(0);
        releasedAt.current = dx;
        if (e.type === "pointerup" && far && latest.current.step(dx < 0 ? 1 : -1)) return;
        releasedAt.current = 0;
        if (reducedMotion()) return;
        for (const sheet of moving)
          sheet.animate(
            [
              { transform: `translate3d(${dx}px,0,0)`, opacity: 1 - Math.abs(dx) / 900 },
              { transform: "none", opacity: 1 },
            ],
            { duration: 320, easing: EASE.silk },
          );
        return;
      }
      if (e.type !== "pointerup" || e.timeStamp - t > 450) return;
      if (target?.closest("a, button, input, textarea, [data-interactive]")) return;
      if (window.getSelection()?.isCollapsed === false) return;
      const across = startX / el.clientWidth;
      if (across < 0.24) latest.current.step(-1);
      else if (across > 0.76) latest.current.step(1);
      else latest.current.onMiddleTap();
    };

    // One trackpad or wheel gesture turns one page, however long its inertia runs
    let wheelTotal = 0;
    let spent = false;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || (e.target as Element).closest("[data-interactive]")) return;
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        wheelTotal = 0;
        spent = false;
      }, 140);
      if (spent) return;
      wheelTotal += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(wheelTotal) < 40) return;
      spent = true;
      latest.current.step(wheelTotal > 0 ? 1 : -1);
    };

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: true });
    return () => {
      clearTimeout(quiet);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
    };
  }, [stage, sheetsOf]);
}
