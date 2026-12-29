"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/src/lib/auth";
import { EssayReader } from "./EssayReader";
import type { OpenedEssay } from "./types";

/**
 * The page itself is cached, so a supporter essay always arrives closed. For
 * someone signed in, the rest is fetched while they look at the cover.
 */
export function Essay(props: OpenedEssay) {
  const { slug, lockedTo } = props.essay;
  const [opened, setOpened] = useState<OpenedEssay | null>(null);
  const [asked, setAsked] = useState(false);
  const { isSignedIn, isLoaded } = useUser();

  useEffect(() => {
    if (!lockedTo || !isLoaded) return;
    if (!isSignedIn) {
      setOpened(null);
      setAsked(true);
      return;
    }
    const request = new AbortController();
    fetch(`/essays/${slug}/open`, { signal: request.signal })
      .then((res) => (res.ok ? (res.json() as Promise<OpenedEssay>) : null))
      .then(setOpened)
      .catch(() => {})
      .finally(() => {
        if (!request.signal.aborted) setAsked(true);
      });
    return () => request.abort();
  }, [slug, lockedTo, isLoaded, isSignedIn]);

  const shown = opened ?? props;
  return (
    <EssayReader
      key={opened ? "open" : "closed"}
      {...shown}
      checking={Boolean(shown.essay.lockedTo) && !asked}
    />
  );
}
