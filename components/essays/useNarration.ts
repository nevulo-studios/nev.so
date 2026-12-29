import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NarrationTrack } from "@/lib/essays/types";

export interface Cue {
  page: string;
  s: number;
  /** ms from the start of the whole recording */
  at: number;
}

export interface NarrationState {
  /** Whether the player is open, playing or not */
  open: boolean;
  playing: boolean;
  /** Whole seconds, so it re-renders once a second */
  seconds: number;
  totalSeconds: number;
  cue: Cue | null;
  failed: boolean;
}

/**
 * Plays an essay's recording. It comes in several files (one per stretch of
 * text), which this strings into one timeline: one length, one position, and a
 * cue for every sentence.
 */
export function useNarration(
  track: NarrationTrack | null,
  rate: number,
  about: { title: string; author: string },
) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const segment = useRef(-1);
  const [state, setState] = useState({ open: false, playing: false, failed: false });
  const [ms, setMs] = useState(0);
  const [cue, setCue] = useState<Cue | null>(null);

  const { offsets, cues, total } = useMemo(() => {
    let total = 0;
    const offsets: number[] = [];
    const cues: Cue[] = [];
    for (const part of track ?? []) {
      offsets.push(total);
      for (const c of part.cues) cues.push({ page: c.page, s: c.s, at: total + c.t });
      total += part.durationMs;
    }
    return { offsets, cues, total };
  }, [track]);

  const now = useCallback(
    () => (offsets[segment.current] ?? 0) + (audio.current?.currentTime ?? 0) * 1000,
    [offsets],
  );

  const sync = useCallback(() => {
    const at = now();
    setMs((prev) => (Math.floor(prev / 1000) === Math.floor(at / 1000) ? prev : at));
    let lo = 0;
    let hi = cues.length - 1;
    let found: Cue | null = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const c = cues[mid];
      if (c && c.at <= at + 60) {
        found = c;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    setCue(found);
  }, [cues, now]);

  /** Point the player at a file, preparing the one after it */
  const load = useCallback(
    (index: number) => {
      const el = audio.current;
      const part = track?.[index];
      if (!el || !part || segment.current === index) return;
      segment.current = index;
      el.src = part.url;
      const following = track?.[index + 1];
      if (following) {
        const ahead = new Audio();
        ahead.preload = "auto";
        ahead.src = following.url;
      }
    },
    [track],
  );

  const seek = useCallback(
    (target: number) => {
      const el = audio.current;
      if (!el || !track) return;
      const at = Math.min(Math.max(0, target), Math.max(0, total - 250));
      let index = offsets.length - 1;
      while (index > 0 && (offsets[index] ?? 0) > at) index--;
      const inside = (at - (offsets[index] ?? 0)) / 1000;
      if (segment.current === index && el.readyState >= 1) {
        el.currentTime = inside;
        sync();
        return;
      }
      // A new file stops the element without a "pause" event, so start it again
      const resume = !el.paused;
      load(index);
      el.addEventListener(
        "loadedmetadata",
        () => {
          el.currentTime = inside;
          sync();
        },
        { once: true },
      );
      if (resume) el.play().catch(() => setState((s) => ({ ...s, playing: false })));
    },
    [track, total, offsets, load, sync],
  );

  const play = useCallback(() => {
    const el = audio.current;
    if (!el || !track) return;
    if (segment.current < 0) load(0);
    // Played to the end: start over, not just the last file
    else if (el.ended && segment.current === track.length - 1) seek(0);
    setState({ open: true, playing: true, failed: false });
    el.play().catch((error: unknown) => {
      // Interrupted by a seek or a pause: not a failure
      if (error instanceof DOMException && error.name === "AbortError") return;
      setState({ open: true, playing: false, failed: true });
    });
  }, [track, load, seek]);

  const pause = useCallback(() => audio.current?.pause(), []);
  const skip = useCallback((by: number) => seek(now() + by), [seek, now]);
  const close = useCallback(() => {
    audio.current?.pause();
    setCue(null);
    setState({ open: false, playing: false, failed: false });
  }, []);

  /** Start at a page, or as close before it as the recording has */
  const playFrom = useCallback(
    (page: string | null) => {
      const start = page ? cues.find((c) => c.page === page) : cues[0];
      seek(start?.at ?? 0);
      play();
    },
    [cues, seek, play],
  );

  useEffect(() => {
    if (!track) return;
    const el = new Audio();
    el.preload = "metadata";
    audio.current = el;
    let frame = 0;
    const tick = () => {
      sync();
      frame = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      setState({ open: true, playing: true, failed: false });
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    };
    const onPause = () => {
      cancelAnimationFrame(frame);
      // The gap between two files also pauses; it isn't the listener stopping
      if (!el.ended) setState((s) => ({ ...s, playing: false }));
    };
    const onEnded = () => {
      const nextIndex = segment.current + 1;
      if (track[nextIndex]) {
        load(nextIndex);
        el.play().catch(() => setState((s) => ({ ...s, playing: false })));
      } else setState((s) => ({ ...s, playing: false }));
    };
    const onError = () => setState((s) => ({ ...s, playing: false, failed: true }));
    // Background tabs stop animation frames, but the audio (and page) go on
    const onTime = () => document.hidden && sync();
    el.addEventListener("play", onPlay);
    el.addEventListener("pause", onPause);
    el.addEventListener("ended", onEnded);
    el.addEventListener("error", onError);
    el.addEventListener("timeupdate", onTime);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("ended", onEnded);
      el.removeEventListener("error", onError);
      el.removeEventListener("timeupdate", onTime);
      el.pause();
      el.removeAttribute("src");
      audio.current = null;
      segment.current = -1;
    };
  }, [track, load, sync]);

  // `src` changes reset the speed, so it's set again with every file
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const apply = () => {
      el.defaultPlaybackRate = rate;
      el.playbackRate = rate;
    };
    apply();
    el.addEventListener("loadedmetadata", apply);
    return () => el.removeEventListener("loadedmetadata", apply);
  }, [rate]);

  // Lock screen and headphone controls
  useEffect(() => {
    const session = typeof navigator === "undefined" ? undefined : navigator.mediaSession;
    if (!session || !state.open) return;
    session.metadata = new MediaMetadata({
      title: about.title,
      artist: about.author,
      artwork: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
    });
    const actions: [MediaSessionAction, () => void][] = [
      ["play", play],
      ["pause", pause],
      ["seekbackward", () => skip(-15_000)],
      ["seekforward", () => skip(15_000)],
    ];
    for (const [action, run] of actions) session.setActionHandler(action, run);
    return () => {
      session.metadata = null;
      for (const [action] of actions) session.setActionHandler(action, null);
    };
  }, [state.open, about.title, about.author, play, pause, skip]);

  const narration: NarrationState = {
    ...state,
    seconds: Math.floor(ms / 1000),
    totalSeconds: Math.round(total / 1000),
    cue: state.open ? cue : null,
  };
  return { narration, play, pause, skip, seek, close, playFrom };
}
