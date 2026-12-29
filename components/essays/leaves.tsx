import { Download, Headphones, Lock, Share2 } from "lucide-react";
import Link from "next/link";
import { memo } from "react";
import styled, { css } from "styled-components";
import { SkullMark } from "@/components/brand/SkullMark";
import { CommentSection } from "@/components/learn/CommentSection";
import { ReactionBar } from "@/components/learn/ReactionBar";
import { Button } from "@/components/ui/Button";
import { EssayCover } from "./EssayCover";
import type { ReaderEssay, ReaderPage } from "./types";

/** px between a page's columns; only seen when a page carries on */
const COLUMN_GAP = 48;

const TIERS: Record<string, string> = { tier1: "Super Legends", tier2: "Super Legend II" };

const html = (value: string) => ({ __html: value });

export const CoverLeaf = memo(function CoverLeaf({
  essay,
  resumeAt,
  onStart,
  onResume,
  onListen,
}: {
  essay: ReaderEssay;
  /** Page number this device got up to */
  resumeAt: number | null;
  onStart: () => void;
  onResume: () => void;
  onListen: () => void;
}) {
  return (
    <CoverSpace>
      <Book>
        <EssayCover cover={essay.cover} />
      </Book>
      <CoverActions>
        {resumeAt === null ? (
          <Button onClick={onStart}>start reading</Button>
        ) : (
          <>
            <Button onClick={onResume}>continue on page {resumeAt}</Button>
            <Button variant="ghost" onClick={onStart}>
              start over
            </Button>
          </>
        )}
        {essay.track && (
          <Button variant="ghost" icon={<Headphones aria-hidden />} onClick={onListen}>
            listen
          </Button>
        )}
      </CoverActions>
    </CoverSpace>
  );
});

export const TitleLeaf = memo(function TitleLeaf({ essay }: { essay: ReaderEssay }) {
  const { cover, dedication, published, minutes, pageCount } = essay;
  const length = pageCount
    ? `${pageCount} ${pageCount === 1 ? "page" : "pages"}, about ${minutes} min`
    : null;
  return (
    <TitlePage>
      <header>
        <h1>{cover.title}</h1>
        {cover.subtitle && <p data-subtitle="">{cover.subtitle}</p>}
        <p data-author="">{cover.author}</p>
      </header>
      {dedication && <p data-dedication="">{dedication}</p>}
      <footer>
        <SkullMark size={26} tone="ink" />
        <span>{[published, length].filter(Boolean).join(" · ")}</span>
      </footer>
    </TitlePage>
  );
});

export const PageLeaf = memo(function PageLeaf({
  page,
  leaf,
  part,
  head,
}: {
  page: ReaderPage;
  leaf: number;
  part: number;
  /** Running head: the essay's title or the chapter's */
  head: string;
}) {
  const number = leaf - 1;
  if (page.kind === "plate") {
    return (
      <PageFrame>
        <span />
        <Plate>
          {/* biome-ignore lint/performance/noImgElement: any size and host, shown whole at the size of the page */}
          {page.image && <img src={page.image} alt={page.alt ?? ""} loading="lazy" />}
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: built by lib/essays/text.ts, which escapes everything */}
          {page.html && <figcaption dangerouslySetInnerHTML={html(page.html)} />}
        </Plate>
        <Folio>{number}</Folio>
      </PageFrame>
    );
  }
  const opening = page.chapter !== null;
  return (
    <PageFrame>
      <RunningHead aria-hidden>{opening && part === 0 ? "" : head}</RunningHead>
      <Window>
        <Flow
          data-flow={part === 0 ? leaf : undefined}
          data-continues={page.continues || undefined}
          data-opening={opening || undefined}
          style={
            part
              ? { transform: `translateX(calc(${-part * 100}% - ${part * COLUMN_GAP}px))` }
              : undefined
          }
        >
          {page.chapter && (
            <h2>
              <span data-s="-1">{page.chapter}</span>
            </h2>
          )}
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: built by lib/essays/text.ts, which escapes everything */}
          <div dangerouslySetInnerHTML={html(page.html)} />
        </Flow>
      </Window>
      <Folio>{number}</Folio>
    </PageFrame>
  );
});

export const EndLeaf = memo(function EndLeaf({
  essay,
  checking,
  onShare,
}: {
  essay: ReaderEssay;
  checking: boolean;
  onShare: () => void;
}) {
  if (essay.lockedTo && checking) return null;
  if (essay.lockedTo) {
    const tier = TIERS[essay.lockedTo];
    return (
      <EndScroll data-interactive="">
        <EndColumn data-locked="">
          <EndHeading>
            <Lock strokeWidth={1.5} aria-hidden />
            <h2>this one is for {tier ? "supporters" : "members"}</h2>
            <p>
              The rest of this essay is for <strong>{tier ?? "members"}</strong>.
            </p>
            <Button href="/support">become a super legend</Button>
          </EndHeading>
        </EndColumn>
      </EndScroll>
    );
  }
  const { next } = essay;
  return (
    // tabIndex: a scrolling region has to be reachable by keyboard
    <EndScroll data-interactive="" tabIndex={0} aria-label="After the last page">
      <EndColumn>
        <EndHeading>
          <h2>thanks for reading</h2>
          <ReactionBar postId={essay.postId} variant="inline" />
          <div>
            <Button variant="ghost" size="sm" icon={<Share2 aria-hidden />} onClick={onShare}>
              share this essay
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<Download aria-hidden />}
              href={`/essays/${essay.slug}/pdf`}
              download
            >
              download the pdf
            </Button>
          </div>
        </EndHeading>
        {next && (
          <NextEssay href={`/essays/${next.slug}`} prefetch={false}>
            <span data-cover="">
              <EssayCover cover={next} />
            </span>
            <span>
              <small>another essay</small>
              <strong>{next.title}</strong>
              {next.subtitle && <em>{next.subtitle}</em>}
            </span>
          </NextEssay>
        )}
        <CommentSection postId={essay.postId} />
      </EndColumn>
    </EndScroll>
  );
});

const CoverSpace = styled.div`
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: clamp(20px, 4cqh, 36px);
  padding: 56px 24px 24px;
`;

/** The closed book: boards, with the edge of the pages showing below and beside them */
const Book = styled.div`
  position: relative;
  height: min(68cqh, 620px, 118cqw);
  aspect-ratio: 5.5 / 8.5;
  filter: drop-shadow(0 2px 3px rgba(20, 8, 24, 0.3)) drop-shadow(0 18px 24px rgba(20, 8, 24, 0.26));

  &::before {
    content: "";
    position: absolute;
    inset: 0.6% -1.6% -0.9% 1.5%;
    border-radius: 0 3px 3px 0;
    background: repeating-linear-gradient(90deg, #efe4d2 0 1px, #dccfba 1px 2px);
  }
`;

const CoverActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
`;

const bookText = css`
  font-family: "Literata", Georgia, "Times New Roman", serif;
  font-optical-sizing: auto;
  color: var(--page-ink);
`;

const TitlePage = styled.div`
  ${bookText}
  height: 100%;
  box-sizing: border-box;
  max-width: 620px;
  margin-inline: auto;
  padding: clamp(72px, 17cqh, 170px) clamp(24px, 5cqw, 72px) 28px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  font-size: clamp(15px, 2.1cqh, 19px);

  h1 {
    margin: 0;
    font-family: var(--font-serif-display);
    font-variation-settings: var(--fr-title);
    font-weight: 520;
    font-size: clamp(1.8em, min(6cqh, 10cqw), 3.3em);
    line-height: 1.05;
    letter-spacing: -0.02em;
    text-wrap: balance;
    color: inherit;
  }

  p {
    margin: 0;
  }

  [data-subtitle] {
    margin-top: 0.8em;
    font-family: var(--font-serif-display);
    font-style: italic;
    font-size: 1.2em;
    line-height: 1.35;
    text-wrap: balance;
  }

  [data-author] {
    margin-top: 2.2em;
  }

  [data-dedication] {
    margin-top: 12cqh;
    max-width: 26em;
    font-style: italic;
    white-space: pre-line;
    text-wrap: balance;
  }

  footer {
    margin-top: auto;
    display: grid;
    justify-items: center;
    gap: 10px;
    font-family: var(--font-sans);
    font-size: 13px;
    color: var(--page-faint);
  }
`;

const PageFrame = styled.div`
  height: 100%;
  box-sizing: border-box;
  display: grid;
  grid-template-rows: 56px minmax(0, 1fr) 44px;
  justify-items: center;
  padding-inline: var(--margin);

  @container stage (max-height: 700px) {
    grid-template-rows: 44px minmax(0, 1fr) 34px;
  }
`;

const RunningHead = styled.span`
  align-self: center;
  max-width: 70%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-family: var(--font-serif-display);
  font-style: italic;
  font-size: 13.5px;
  line-height: 1.3;
  color: var(--page-faint);
`;

const Folio = styled.span`
  align-self: center;
  font-family: var(--font-sans);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--page-faint);
`;

const Window = styled.div`
  align-self: center;
  width: 100%;
  max-width: clamp(420px, 78cqh, 600px);
  height: 100%;
  max-height: 880px;
  overflow: clip;
  /* room for italics and highlights that reach past the text */
  overflow-clip-margin: 6px;
`;

const Flow = styled.div`
  ${bookText}
  height: 100%;
  columns: 1;
  column-gap: ${COLUMN_GAP}px;
  column-fill: auto;
  font-size: var(--type, 18px);
  line-height: 1.55;
  hyphens: auto;
  hanging-punctuation: first;

  @container stage (max-height: 700px) {
    line-height: 1.48;
  }

  h2 {
    margin: 0;
    padding: 1.1em 0 1.5em;
    font-family: var(--font-serif-display);
    font-variation-settings: var(--fr-title);
    font-weight: 520;
    font-size: 1.62em;
    line-height: 1.12;
    letter-spacing: -0.015em;
    text-wrap: balance;
    hyphens: manual;
    color: inherit;
  }

  h3 {
    margin: 1em 0 0.4em;
    font-family: inherit;
    font-size: 1em;
    font-weight: 600;
    color: inherit;
  }

  p {
    margin: 0;
    text-indent: 1.5em;
    text-wrap: pretty;
    orphans: 1;
    widows: 1;
  }

  /* the first line after a heading, a break or the top of a chapter sits flush */
  &:not([data-continues]) > div > p:first-child,
  &[data-continues] > div > p:first-child,
  hr + p,
  h3 + p,
  blockquote + p,
  blockquote p {
    text-indent: 0;
  }

  /* a page that opens on a new paragraph mid-chapter still indents it */
  &:not([data-continues]):not([data-opening]) > div > p:first-child {
    text-indent: 1.5em;
  }

  blockquote {
    margin: 0.75em 1.4em;
    font-style: italic;

    em {
      font-style: normal;
    }
  }

  hr {
    height: 1lh;
    margin: 0.5lh 0;
    border: 0;
    text-align: center;
    color: var(--page-faint);

    &::before {
      content: "⁂";
    }
  }

  p[data-item] {
    padding-left: 1.5em;
    text-indent: -1em;

    &::before {
      content: "•";
      display: inline-block;
      width: 1em;
      text-indent: 0;
    }
  }

  strong {
    font-weight: 600;
  }

  a {
    color: inherit;
    text-decoration-thickness: 1px;
    text-underline-offset: 0.18em;
    text-decoration-color: var(--rose);
  }

  [data-s] {
    border-radius: 3px;
    transition: background-color var(--dur-hover) var(--ease-silk);
  }

  /* Paint only. box-decoration-break here would re-wrap the paragraph as it lights */
  [data-s][data-now] {
    background-color: var(--highlight);
  }

  /* full lines on pages wide enough to carry them, ragged on a phone */
  @container stage (min-width: 700px) {
    p {
      text-align: justify;
      /* "pretty" keeps last words together by opening wide gaps in justified lines */
      text-wrap: wrap;
    }
  }
`;

const Plate = styled.figure`
  margin: 0;
  width: 100%;
  height: 100%;
  min-height: 0;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  justify-items: center;
  gap: 14px;

  img {
    max-width: 100%;
    height: 100%;
    min-height: 0;
    object-fit: contain;
  }

  figcaption {
    ${bookText}
    max-width: 34em;
    text-align: center;
    font-size: 14.5px;
    font-style: italic;
    line-height: 1.45;

    p {
      margin: 0;
    }
  }
`;

const EndScroll = styled.section`
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  outline-offset: -4px;
`;

const EndColumn = styled.div`
  max-width: 640px;
  margin-inline: auto;
  padding: clamp(72px, 12cqh, 120px) 24px 120px;
  display: grid;
  gap: 56px;

  &[data-locked] {
    box-sizing: border-box;
    min-height: 100%;
    align-content: center;
    padding-block: 72px;
  }
`;

const EndHeading = styled.div`
  display: grid;
  justify-items: center;
  gap: 22px;
  text-align: center;

  h2 {
    margin: 0;
    font-family: var(--font-serif-display);
    font-variation-settings: var(--fr-title);
    font-weight: 520;
    font-size: clamp(30px, 5cqh, 42px);
    line-height: 1.1;
    letter-spacing: -0.02em;
    color: var(--page-ink);
  }

  p {
    margin: 0;
    color: var(--ink-muted);
  }

  > div {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
  }
`;

const NextEssay = styled(Link)`
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 18px 0;
  border-block: 1px solid var(--hairline);
  color: var(--page-ink);
  text-decoration: none;

  [data-cover] {
    flex: none;
    width: 74px;
    aspect-ratio: 5.5 / 8.5;
    transition: transform var(--dur-hover) var(--ease-silk);
  }

  &:hover [data-cover] {
    transform: translateY(-3px) rotate(-1deg);
  }

  span:last-child {
    display: grid;
    gap: 4px;
  }

  small {
    font-size: 13px;
    color: var(--ink-faint);
  }

  strong {
    font-family: var(--font-serif-display);
    font-weight: 540;
    font-size: 21px;
    line-height: 1.15;
  }

  em {
    font-family: var(--font-serif-display);
    color: var(--ink-muted);
  }
`;
