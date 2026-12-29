"use client";

import { ArrowLeft, ChevronLeft, ChevronRight, Undo2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import styled from "styled-components";
import { ShareModal } from "@/components/learn/modals";
import { PostEngagementProvider } from "@/components/learn/PostEngagement";
import { useArticleWatchTime } from "@/components/learn/useArticleWatchTime";
import { useTimeTracking } from "@/components/learn/useTimeTracking";
import { UserPopout, UserPopoutProvider } from "@/components/shared/UserPopout";
import { TITLE_PAGE_ID } from "@/lib/essays/types";
import { buildViews, type Screen, viewOf } from "@/lib/essays/views";
import { ESSAY_FONTS_URL } from "@/lib/theme-boot";
import { useVeil } from "@/lib/veil-store";
import { recordView } from "@/src/db/actions/blog";
import { grantPostViewXp } from "@/src/db/actions/experience";
import { useUser } from "@/src/lib/auth";
import { CoverLeaf, EndLeaf, PageLeaf, TitleLeaf } from "./leaves";
import { type ContentsEntry, ReaderBar } from "./ReaderBar";
import {
  DEFAULT_SETTINGS,
  loadPlace,
  loadSettings,
  type ReaderSettings,
  savePlace,
  saveSettings,
  ZOOMS,
} from "./settings";
import type { OpenedEssay, ReaderEssay } from "./types";
import { useNarration } from "./useNarration";
import { usePageTurn } from "./usePageTurn";
import { useScreens } from "./useScreens";

/** Leaves before page 1: the cover and the title page */
const FRONT = 2;
const WORDS_PER_MINUTE = 230;
/** Two pages side by side once each gets a comfortable line */
const SPREAD_MIN_WIDTH = 1080;

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.matches("textarea, select, input:not([type=range]):not([type=radio])"));

export function EssayReader({
  essay,
  engagement,
  checking,
}: OpenedEssay & {
  /** Still finding out whether this reader can have the rest */
  checking: boolean;
}) {
  return (
    <PostEngagementProvider postId={essay.postId} initial={engagement}>
      <UserPopoutProvider>
        <link rel="stylesheet" precedence="default" href={ESSAY_FONTS_URL} />
        <Reader essay={essay} checking={checking} />
        <UserPopout />
      </UserPopoutProvider>
    </PostEngagementProvider>
  );
}

function Reader({ essay, checking }: { essay: ReaderEssay; checking: boolean }) {
  const { pages, slug, cover } = essay;
  const leafCount = pages.length + FRONT + 1;
  const end = leafCount - 1;

  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLElement>(null);
  const [live, setLive] = useState(false);
  const [spread, setSpread] = useState(false);
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULT_SETTINGS);
  const [at, setAt] = useState<Screen>({ leaf: 0, part: 0 });
  const [bars, setBars] = useState(true);
  const [sharing, setSharing] = useState(false);
  /** Page this device got up to, offered on the cover */
  const [resume, setResume] = useState<number | null>(null);
  const [following, setFollowing] = useState(true);

  useVeil({ intensity: 0.4, dimTo: 1, motion: "still", warm: 0, heroBoost: false });
  useTimeTracking();
  useArticleWatchTime({ postId: essay.postId, enabled: !essay.lockedTo });

  const { isSignedIn } = useUser();
  useEffect(() => {
    if (!isSignedIn) return;
    recordView(essay.postId);
    grantPostViewXp(essay.postId);
  }, [essay.postId, isSignedIn]);

  const zoom = ZOOMS[settings.size] ?? 1;
  const parts = useScreens(root, { leafCount, zoom, spread });
  const views = useMemo(() => buildViews(parts, spread), [parts, spread]);
  const view = viewOf(views, at.leaf, at.part);
  const open = views[view] ?? [];
  const leaf = open[0]?.leaf ?? 0;

  const { narration, play, pause, skip, seek, close, playFrom } = useNarration(
    essay.track,
    settings.rate,
    { title: cover.title, author: cover.author },
  );

  /** Which leaf (and which screen of it) a sentence is on */
  const screenOf = useCallback(
    (pageId: string, s: number): Screen | null => {
      if (pageId === TITLE_PAGE_ID) return { leaf: 1, part: 0 };
      const index = pages.findIndex((p) => p.id === pageId);
      if (index < 0) return null;
      const target = index + FRONT;
      if ((parts[target] ?? 1) === 1) return { leaf: target, part: 0 };
      const flow = stage.current?.querySelector<HTMLElement>(`[data-flow="${target}"]`);
      const sentence = flow?.querySelector<HTMLElement>(`[data-s="${s}"]`);
      if (!flow || !sentence || !flow.clientWidth) return { leaf: target, part: 0 };
      const gap = Number.parseFloat(getComputedStyle(flow).columnGap) || 0;
      const x = sentence.offsetLeft - flow.offsetLeft;
      return { leaf: target, part: Math.max(0, Math.floor((x + 1) / (flow.clientWidth + gap))) };
    },
    [pages, parts],
  );

  const cue = narration.cue;
  const spoken = useMemo(() => (cue ? screenOf(cue.page, cue.s) : null), [cue, screenOf]);
  const spokenView = spoken ? viewOf(views, spoken.leaf, spoken.part) : null;

  /** Every turn the reader makes. Leaving the narrated page stops it leading. */
  const turnTo = useCallback(
    (next: number) => {
      const target = views[next]?.[0];
      if (!target) return false;
      setAt(target);
      if (spokenView !== null) setFollowing(next === spokenView);
      return true;
    },
    [views, spokenView],
  );
  const step = useCallback((by: 1 | -1) => turnTo(view + by), [turnTo, view]);
  const goToLeaf = useCallback((to: number) => turnTo(viewOf(views, to)), [turnTo, views]);

  usePageTurn({
    stage,
    views,
    view,
    step,
    onMiddleTap: () => setBars((shown) => !shown),
  });

  // Narration leads: turn the page when the voice does
  useEffect(() => {
    if (following && spoken) setAt(spoken);
  }, [following, spoken]);

  // Light up the sentence being read
  useEffect(() => {
    const el = stage.current;
    if (!el || !cue || !spoken) return;
    const lit = [
      ...el.querySelectorAll<HTMLElement>(`[data-leaf="${spoken.leaf}"] [data-s="${cue.s}"]`),
    ];
    for (const span of lit) span.setAttribute("data-now", "");
    return () => {
      for (const span of lit) span.removeAttribute("data-now");
    };
  }, [cue, spoken]);

  // First thing in the browser: this device's settings, its bookmark, and a
  // linked page (#p12) if there is one
  useLayoutEffect(() => {
    setSettings(loadSettings());
    const saved = loadPlace(slug);
    const index = saved ? pages.findIndex((p) => p.id === saved) : -1;
    if (index >= 0) setResume(index + 1);
    const follow = () => {
      const page = Number(/^#p(\d+)$/.exec(window.location.hash)?.[1]);
      if (page >= 1 && page <= pages.length) setAt({ leaf: page - 1 + FRONT, part: 0 });
      else if (window.location.hash === "#comments") setAt({ leaf: end, part: 0 });
    };
    follow();
    setLive(true);
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [slug, pages, end]);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const decide = () =>
      setSpread(el.clientWidth >= SPREAD_MIN_WIDTH && el.clientWidth > el.clientHeight * 1.15);
    decide();
    const observer = new ResizeObserver(decide);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const changeSettings = useCallback((change: Partial<ReaderSettings>) => {
    setSettings((now) => {
      const next = { ...now, ...change };
      saveSettings(next);
      return next;
    });
  }, []);

  // Bookmark, and an address that points at this page. Next's router ignores a
  // replaceState that carries its own state object, so this never re-renders.
  useEffect(() => {
    if (!live) return;
    const timer = setTimeout(() => {
      const page = pages[leaf - FRONT];
      if (page) savePlace(slug, page.id);
      else if (leaf === end && pages.length) savePlace(slug, null);
      const { pathname, search } = window.location;
      const hash = page ? `#p${leaf - FRONT + 1}` : "";
      window.history.replaceState(window.history.state, "", `${pathname}${search}${hash}`);
    }, 350);
    return () => clearTimeout(timer);
  }, [live, leaf, end, pages, slug]);

  // Phones get the page to themselves while reading
  const started = leaf > 0;
  const reading = started && leaf !== end;
  useEffect(() => setBars(!reading), [reading]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (document.querySelector("[popover]:popover-open, [role=dialog]")) return;
      const target = e.target as Element;
      const pressable = target.closest("button, a, summary, [role=button]");
      const scrolling = target.closest("[data-interactive]");
      let turned: boolean;
      switch (e.key) {
        case "ArrowRight":
          turned = step(1);
          break;
        case "ArrowLeft":
          turned = step(-1);
          break;
        case "PageDown":
        case "PageUp":
          if (scrolling && e.key === "PageDown") return;
          turned = step(e.key === "PageDown" ? 1 : -1);
          break;
        case " ":
          if (pressable || scrolling) return;
          turned = step(e.shiftKey ? -1 : 1);
          break;
        case "Home":
          turned = turnTo(0);
          break;
        case "End":
          turned = turnTo(views.length - 1);
          break;
        default:
          return;
      }
      // The scrubber has the same keys of its own, and they'd both fire
      if (turned || target.matches("input[type=range]")) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, turnTo, views]);

  // The browser's find-in-page landed on a page that isn't open
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onMatch = (e: Event) => {
      const found = (e.target as Element).closest<HTMLElement>("[data-leaf]");
      if (found) setAt({ leaf: Number(found.dataset.leaf), part: 0 });
    };
    el.addEventListener("beforematch", onMatch);
    return () => el.removeEventListener("beforematch", onMatch);
  }, []);

  /** Chapter title for each page, for running heads and the time left */
  const chapters = useMemo(() => {
    let current: string | null = null;
    return pages.map((page) => {
      if (page.chapter) current = page.chapter;
      return current;
    });
  }, [pages]);

  const contents = useMemo<ContentsEntry[]>(
    () => [
      { title: "Cover", page: null, leaf: 0 },
      ...pages.flatMap((page, i) =>
        page.chapter ? [{ title: page.chapter, page: i + 1, leaf: i + FRONT }] : [],
      ),
      ...(pages.length ? [{ title: "Comments", page: null, leaf: end }] : []),
    ],
    [pages, end],
  );
  const lastLeaf = open.at(-1)?.leaf ?? 0;
  const currentEntry = contents.findLastIndex((entry) => entry.leaf <= lastLeaf);
  const marks = useMemo(
    () => pages.flatMap((p, i) => (p.chapter ? [viewOf(views, i + FRONT)] : [])),
    [pages, views],
  );

  const shown = open.map((s) => s.leaf - FRONT + 1).filter((n) => n >= 1 && n <= pages.length);
  const first = shown[0];
  const last = shown.at(-1);
  let place =
    leaf === 0 ? "Cover" : leaf === 1 ? "Title page" : pages.length ? "The end" : "Locked";
  if (first !== undefined && last !== undefined) {
    place = `${first === last ? `Page ${first}` : `Pages ${first}–${last}`} of ${pages.length}`;
  }

  const left = useMemo(() => {
    if (first === undefined) return null;
    const chapter = chapters[first - 1];
    let words = 0;
    for (let i = first - 1; i < pages.length && chapters[i] === chapter; i++)
      words += pages[i]?.words ?? 0;
    const minutes = Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
    return `${minutes} min left${chapter ? " in chapter" : ""}`;
  }, [first, chapters, pages]);

  const listen = useCallback(() => {
    setFollowing(true);
    const page = leaf === end ? null : pages[leaf - FRONT];
    playFrom(page?.id ?? null);
  }, [leaf, end, pages, playFrom]);

  const share = useCallback(() => setSharing(true), []);
  const start = useCallback(() => goToLeaf(1), [goToLeaf]);
  const continueReading = useCallback(
    () => goToLeaf((resume ?? 1) - 1 + FRONT),
    [goToLeaf, resume],
  );
  const wandered = narration.open && !following && spokenView !== null && spokenView !== view;

  return (
    <Root
      ref={root}
      data-essay-reader=""
      data-live={live || undefined}
      data-spread={spread || undefined}
      data-paper={settings.paper}
      data-open={started || undefined}
      data-bars={bars || narration.open || undefined}
      data-listening={narration.open || undefined}
      // Night and day tokens for the controls, comments and panels on the paper
      data-theme={
        !started || settings.paper === "auto"
          ? undefined
          : settings.paper === "night"
            ? "dark"
            : "light"
      }
    >
      <noscript>
        {/* No JS: every page, one after another, as a plain document */}
        <style>{NO_SCRIPT}</style>
      </noscript>
      <Paper aria-hidden data-gutter={(spread && started && leaf !== end) || undefined} />

      <Stage ref={stage} aria-label={cover.title}>
        {views.flatMap((screens) =>
          screens.map((screen, slot) => {
            const { leaf: n, part } = screen;
            const page = pages[n - FRONT];
            const side = !spread || n === 0 || n === end ? "full" : slot === 0 ? "left" : "right";
            return (
              <Sheet
                key={`${n}-${part}`}
                id={page && part === 0 ? `p${n - FRONT + 1}` : undefined}
                data-screen={`${n}-${part}`}
                data-leaf={n}
                data-side={side}
                aria-hidden={part > 0 || undefined}
                aria-label={page ? `Page ${n - FRONT + 1}` : undefined}
              >
                {n === 0 ? (
                  <CoverLeaf
                    essay={essay}
                    resumeAt={resume}
                    onStart={start}
                    onResume={continueReading}
                    onListen={listen}
                  />
                ) : n === 1 ? (
                  <TitleLeaf essay={essay} />
                ) : page ? (
                  <PageLeaf
                    page={page}
                    leaf={n}
                    part={part}
                    head={(side === "left" ? null : chapters[n - FRONT]) ?? cover.title}
                  />
                ) : (
                  <EndLeaf essay={essay} checking={checking} onShare={share} />
                )}
              </Sheet>
            );
          }),
        )}
        <Edge
          type="button"
          tabIndex={-1}
          aria-hidden
          data-edge="back"
          hidden={view === 0}
          onClick={() => step(-1)}
        >
          <ChevronLeft strokeWidth={1.5} />
        </Edge>
        <Edge
          type="button"
          tabIndex={-1}
          aria-hidden
          data-edge="forward"
          hidden={view === views.length - 1 || leaf === 0}
          onClick={() => step(1)}
        >
          <ChevronRight strokeWidth={1.5} />
        </Edge>
      </Stage>

      <Exit href="/learn" prefetch={false}>
        <ArrowLeft aria-hidden />
        all posts
      </Exit>

      {wandered && (
        <Return
          type="button"
          onClick={() => {
            setFollowing(true);
          }}
        >
          <Undo2 aria-hidden /> back to narration
        </Return>
      )}

      <Controls>
        <ReaderBar
          contents={contents}
          currentEntry={currentEntry}
          view={view}
          viewCount={views.length}
          marks={marks}
          place={place}
          left={left}
          onView={turnTo}
          onLeaf={goToLeaf}
          onStep={step}
          settings={settings}
          onSettings={changeSettings}
          canListen={!!essay.track}
          narration={narration}
          onListen={listen}
          onPlay={play}
          onPause={pause}
          onSkip={skip}
          onSeek={seek}
          onClosePlayer={close}
          pdfHref={essay.lockedTo ? null : `/essays/${slug}/pdf`}
          onShare={share}
        />
      </Controls>

      <Announcer as="output">{live ? place : ""}</Announcer>
      <ShareModal
        isOpen={sharing}
        onClose={() => setSharing(false)}
        postId={essay.postId}
        postSlug={slug}
        postTitle={cover.title}
        basePath="/essays"
      />
    </Root>
  );
}

const NO_SCRIPT = `
[data-essay-reader],[data-essay-reader] main{position:static!important;height:auto!important;overflow:visible!important;container-type:normal!important}
[data-essay-reader] main{background:#fbf6ec}
[data-essay-reader] [data-screen]{position:static!important;visibility:visible!important;width:auto!important;height:auto!important;min-height:0}
[data-essay-reader] [data-screen="0-0"]{height:90vh!important}
[data-essay-reader] nav,[data-edge]{display:none!important}
`;

const Root = styled.div`
  --bar-h: 68px;
  --margin: clamp(24px, 5cqw, 72px);
  --page-bg: #18101c;
  --page-ink: #e2d6dc;
  --page-faint: rgba(226, 214, 220, 0.6);
  position: fixed;
  inset: 0;
  z-index: 10;
  height: 100dvh;
  overflow: clip;
  color: var(--ink);

  /* the paper: what's chosen, or whichever suits the site's theme */
  html[data-theme="light"] &[data-paper="auto"],
  &[data-paper="paper"] {
    --page-bg: #fbf6ec;
    --page-ink: #2a1c2e;
    --page-faint: rgba(42, 28, 46, 0.66);
  }

  &[data-paper="sepia"] {
    --page-bg: #efe0c6;
    --page-ink: #3d2a1c;
    --page-faint: rgba(61, 42, 28, 0.72);
  }

  /* before the scripts run, only the cover shows */
  &:not([data-live]) [data-screen]:not([data-screen="0-0"]) {
    visibility: hidden;
  }

  /* measuring needs every page laid out, including the closed ones */
  &[data-measuring] [data-screen] {
    display: block !important;
    content-visibility: visible !important;
  }

  @media (max-width: 759px) {
    --bar-h: calc(122px + env(safe-area-inset-bottom));
  }
`;

const Paper = styled.div`
  position: absolute;
  inset: 0;
  background: var(--page-bg);
  opacity: 0;
  transition:
    opacity var(--dur-petal) var(--ease-silk),
    background-color var(--dur-hover) var(--ease-silk);

  [data-open] > & {
    opacity: 1;
  }

  /* the fold down the middle of an open book */
  &::after {
    content: "";
    position: absolute;
    inset: 0 calc(50% - 56px) var(--bar-h);
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in srgb, var(--page-ink) 7%, transparent) 49.6%,
      color-mix(in srgb, var(--page-ink) 16%, transparent) 50%,
      color-mix(in srgb, var(--page-ink) 5%, transparent) 50.4%,
      transparent
    );
    opacity: 0;
    transition: opacity var(--dur-petal) var(--ease-silk);
  }

  &[data-gutter]::after {
    opacity: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    &,
    &::after {
      transition: none;
    }
  }
`;

const Stage = styled.main`
  container: stage / size;
  position: absolute;
  inset: 0 0 var(--bar-h);
  overflow: clip;
  touch-action: pan-y pinch-zoom;

  @media (max-width: 759px) {
    inset: 0 0 env(safe-area-inset-bottom);

    /* the player stays up, so the page makes room for it */
    [data-listening] > & {
      bottom: var(--bar-h);
    }
  }
`;

const Sheet = styled.section`
  position: absolute;
  inset: 0;
  will-change: transform, opacity;

  &[data-side="left"] {
    right: 50%;
  }

  &[data-side="right"] {
    left: 50%;
  }
`;

const Edge = styled.button`
  position: absolute;
  inset-block: 56px 0;
  z-index: 2;
  width: clamp(48px, 5cqw, 84px);
  border: 0;
  background: transparent;
  color: var(--page-faint);
  cursor: pointer;

  svg {
    width: 26px;
    height: 26px;
    opacity: 0;
    transition:
      opacity var(--dur-micro) var(--ease-silk),
      transform var(--dur-hover) var(--ease-silk);
  }

  &:hover svg {
    opacity: 1;
  }

  &[data-edge="back"] {
    left: 0;

    svg {
      transform: translateX(6px);
    }
  }

  &[data-edge="forward"] {
    right: 0;

    svg {
      transform: translateX(-6px);
    }
  }

  &:hover svg {
    transform: none;
  }

  /* fingers swipe, or tap the side of the page */
  @media (hover: none) {
    display: none;
  }
`;

const hidesWithBars = `
  @media (max-width: 759px) {
    transition:
      transform var(--dur-hover) var(--ease-silk),
      opacity var(--dur-hover) var(--ease-silk),
      visibility 0s;

    [data-essay-reader]:not([data-bars]) > & {
      visibility: hidden;
      opacity: 0;
      transition-delay: 0s, 0s, var(--dur-hover);
    }
  }

  @media (max-width: 759px) and (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

const Exit = styled(Link)`
  position: absolute;
  top: 8px;
  left: 12px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 14px 0 10px;
  border-radius: var(--r-pill);
  color: var(--ink-muted);
  font: 500 14px var(--font-sans);
  text-decoration: none;
  transition:
    color var(--dur-micro) var(--ease-silk),
    background-color var(--dur-micro) var(--ease-silk);

  svg {
    width: 18px;
    height: 18px;
  }

  &:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }

  &:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }

  @media (max-width: 759px) {
    [data-open] > & {
      background: var(--page-bg);
    }
  }
  ${hidesWithBars}
`;

const Controls = styled.div`
  position: absolute;
  inset: auto 0 0;
  z-index: 3;
  box-sizing: border-box;
  height: var(--bar-h);
  padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid transparent;
  transition:
    background-color var(--dur-petal) var(--ease-silk),
    border-color var(--dur-petal) var(--ease-silk);

  [data-open] > & {
    border-color: var(--hairline);
  }

  @media (max-width: 759px) {
    [data-open] > & {
      background: var(--page-bg);
    }

    [data-essay-reader]:not([data-bars]) > & {
      transform: translateY(16px);
    }
  }
  ${hidesWithBars}
`;

const Return = styled.button`
  position: absolute;
  bottom: calc(var(--bar-h) + 14px);
  left: 50%;
  translate: -50% 0;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 18px;
  border: 0;
  border-radius: var(--r-pill);
  background: var(--ink);
  color: var(--bg-raised);
  font: 500 14px var(--font-sans);
  cursor: pointer;

  svg {
    width: 16px;
    height: 16px;
  }

  &:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
`;

const Announcer = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
`;
