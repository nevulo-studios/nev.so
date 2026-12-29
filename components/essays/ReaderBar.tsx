import {
  ALargeSmall,
  ChevronLeft,
  ChevronRight,
  Download,
  Headphones,
  List,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Share2,
  X,
} from "lucide-react";
import type { CSSProperties } from "react";
import styled, { css } from "styled-components";
import { type Paper, RATES, type ReaderSettings, ZOOMS } from "./settings";
import type { NarrationState } from "./useNarration";

export interface ContentsEntry {
  title: string;
  /** Shown on the right; the cover and the end have none */
  page: number | null;
  leaf: number;
}

interface ReaderBarProps {
  contents: ContentsEntry[];
  /** Entry the open page belongs to */
  currentEntry: number;
  view: number;
  viewCount: number;
  /** Where chapters start, as views, for the marks on the scrubber */
  marks: number[];
  /** "Page 3 of 40" */
  place: string;
  /** "2 min left in chapter" */
  left: string | null;
  onView: (view: number) => void;
  onLeaf: (leaf: number) => void;
  onStep: (by: 1 | -1) => void;
  settings: ReaderSettings;
  onSettings: (change: Partial<ReaderSettings>) => void;
  canListen: boolean;
  narration: NarrationState;
  onListen: () => void;
  onPlay: () => void;
  onPause: () => void;
  onSkip: (ms: number) => void;
  onSeek: (ms: number) => void;
  onClosePlayer: () => void;
  pdfHref: string | null;
  onShare: () => void;
}

const PAPERS: { value: Paper; label: string }[] = [
  { value: "auto", label: "auto" },
  { value: "paper", label: "paper" },
  { value: "sepia", label: "sepia" },
  { value: "night", label: "night" },
];

const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};

const percent = (value: number, max: number) => (max > 0 ? value / max : 0);

/**
 * Everything the reader can do, along the bottom: contents, page turning, a
 * scrubber, listening, type and paper, the PDF and sharing. While a recording
 * is open the middle becomes its player.
 */
export function ReaderBar(props: ReaderBarProps) {
  const { narration, settings } = props;
  return (
    <Bar aria-label="Reading controls">
      {narration.open ? <Player {...props} /> : <Pages {...props} />}

      <Side data-end="">
        <IconButton type="button" popoverTarget="essay-type" aria-label="Text size and paper">
          <ALargeSmall aria-hidden />
        </IconButton>
        {props.pdfHref && (
          <IconButton as="a" href={props.pdfHref} download aria-label="Download the PDF">
            <Download aria-hidden />
          </IconButton>
        )}
        <IconButton type="button" onClick={props.onShare} aria-label="Share">
          <Share2 aria-hidden />
        </IconButton>
      </Side>

      {/* biome-ignore lint/correctness/useUniqueElementIds: one reader per page, and popoverTarget needs a known id */}
      <Panel popover="auto" id="essay-contents" data-side="start" aria-label="Contents">
        <ol>
          {props.contents.map((entry, i) => (
            <li key={entry.leaf}>
              <button
                type="button"
                popoverTarget="essay-contents"
                popoverTargetAction="hide"
                aria-current={i === props.currentEntry || undefined}
                onClick={() => props.onLeaf(entry.leaf)}
              >
                <span>{entry.title}</span>
                {entry.page !== null && <span>{entry.page}</span>}
              </button>
            </li>
          ))}
        </ol>
      </Panel>

      {/* biome-ignore lint/correctness/useUniqueElementIds: one reader per page, and popoverTarget needs a known id */}
      <Panel popover="auto" id="essay-type" data-side="end" aria-label="Text size and paper">
        <Setting>
          <Hidden as="legend">Text size</Hidden>
          <button
            type="button"
            disabled={settings.size === 0}
            onClick={() => props.onSettings({ size: settings.size - 1 })}
            aria-label="Smaller text"
          >
            <span style={{ fontSize: 14 }}>A</span>
          </button>
          <Steps aria-hidden>
            {ZOOMS.map((zoom, i) => (
              <i key={zoom} data-on={i <= settings.size || undefined} />
            ))}
          </Steps>
          <button
            type="button"
            disabled={settings.size === ZOOMS.length - 1}
            onClick={() => props.onSettings({ size: settings.size + 1 })}
            aria-label="Larger text"
          >
            <span style={{ fontSize: 23 }}>A</span>
          </button>
        </Setting>
        <Papers role="radiogroup" aria-label="Paper">
          {PAPERS.map(({ value, label }) => (
            <label key={value}>
              <input
                type="radio"
                name="essay-paper"
                value={value}
                checked={settings.paper === value}
                onChange={() => props.onSettings({ paper: value })}
              />
              <i data-paper-swatch={value} aria-hidden />
              {label}
            </label>
          ))}
        </Papers>
      </Panel>
    </Bar>
  );
}

function Pages(props: ReaderBarProps) {
  const last = props.viewCount - 1;
  return (
    <>
      <Side>
        <IconButton type="button" popoverTarget="essay-contents" aria-label="Contents">
          <List aria-hidden />
        </IconButton>
        {props.canListen && (
          <IconButton type="button" data-wide="" onClick={props.onListen}>
            <Headphones aria-hidden />
            <span>listen</span>
          </IconButton>
        )}
      </Side>
      <Middle>
        <IconButton
          type="button"
          onClick={() => props.onStep(-1)}
          disabled={props.view === 0}
          aria-label="Previous page"
        >
          <ChevronLeft aria-hidden />
        </IconButton>
        <Track style={{ "--at": percent(props.view, last) } as CSSProperties}>
          <input
            type="range"
            min={0}
            max={last}
            step={1}
            value={props.view}
            onChange={(e) => props.onView(Number(e.target.value))}
            aria-label="Place in the essay"
            aria-valuetext={props.place}
          />
          <Marks aria-hidden>
            {props.marks.map((mark) => (
              <i key={mark} style={{ "--at": percent(mark, last) } as CSSProperties} />
            ))}
          </Marks>
        </Track>
        <IconButton
          type="button"
          onClick={() => props.onStep(1)}
          disabled={props.view === last}
          aria-label="Next page"
        >
          <ChevronRight aria-hidden />
        </IconButton>
        <Readout>
          <span>{props.place}</span>
          {props.left && <span>{props.left}</span>}
        </Readout>
      </Middle>
    </>
  );
}

function Player(props: ReaderBarProps) {
  const { narration, settings } = props;
  const { seconds, totalSeconds, playing } = narration;
  const nextRate = RATES[(RATES.indexOf(settings.rate) + 1) % RATES.length] ?? 1;
  return (
    <>
      <Side>
        <IconButton type="button" onClick={props.onClosePlayer} aria-label="Stop listening">
          <X aria-hidden />
        </IconButton>
        <IconButton
          type="button"
          data-text=""
          onClick={() => props.onSettings({ rate: nextRate })}
          aria-label={`Speed ${settings.rate} times. Change to ${nextRate}`}
        >
          {settings.rate}×
        </IconButton>
      </Side>
      <Middle>
        <Transport>
          <IconButton
            type="button"
            onClick={() => props.onSkip(-15_000)}
            aria-label="Back 15 seconds"
          >
            <RotateCcw aria-hidden />
            <b aria-hidden>15</b>
          </IconButton>
          <IconButton
            type="button"
            data-main=""
            onClick={playing ? props.onPause : props.onPlay}
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          </IconButton>
          <IconButton
            type="button"
            onClick={() => props.onSkip(15_000)}
            aria-label="Forward 15 seconds"
          >
            <RotateCw aria-hidden />
            <b aria-hidden>15</b>
          </IconButton>
        </Transport>
        <Track style={{ "--at": percent(seconds, totalSeconds) } as CSSProperties}>
          <input
            type="range"
            min={0}
            max={totalSeconds}
            step={1}
            value={Math.min(seconds, totalSeconds)}
            onChange={(e) => props.onSeek(Number(e.target.value) * 1000)}
            aria-label="Place in the recording"
            aria-valuetext={`${clock(seconds)} of ${clock(totalSeconds)}`}
          />
        </Track>
        <Readout data-player="">
          <span>{narration.failed ? "couldn't play the audio" : "AI narration"}</span>
          <span>{clock((totalSeconds - seconds) / settings.rate)} left</span>
        </Readout>
      </Middle>
    </>
  );
}

const Bar = styled.nav`
  box-sizing: border-box;
  height: 100%;
  display: grid;
  grid-template-columns: minmax(150px, 1fr) minmax(0, 640px) minmax(150px, 1fr);
  align-items: center;
  gap: 20px;
  padding-inline: 18px;
  font-family: var(--font-sans);
  font-size: 13px;
  color: var(--ink-muted);

  @media (max-width: 759px) {
    grid-template-columns: auto auto;
    justify-content: space-between;
    align-content: center;
    gap: 2px 0;
    padding-inline: 12px;
  }
`;

const Side = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;

  &[data-end] {
    justify-content: flex-end;
  }
`;

const Middle = styled.div`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;

  @media (max-width: 759px) {
    grid-row: 1;
    grid-column: 1 / -1;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 0 4px;
  }
`;

const Transport = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
`;

const IconButton = styled.button`
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 44px;
  height: 44px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--r-pill);
  background: transparent;
  color: var(--ink-muted);
  font: 500 14px var(--font-sans);
  text-decoration: none;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    color var(--dur-micro) var(--ease-silk),
    background-color var(--dur-micro) var(--ease-silk);

  svg {
    width: 20px;
    height: 20px;
    stroke-width: 1.75;
  }

  &:hover:not(:disabled) {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 8%, transparent);
  }

  &:disabled {
    opacity: 0.35;
    cursor: default;
  }

  &:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }

  &[data-wide] {
    padding-inline: 12px 16px;
  }

  &[data-text] {
    font-variant-numeric: tabular-nums;
  }

  &[data-main] {
    background: var(--ink);
    color: var(--bg-raised);

    svg {
      width: 18px;
      height: 18px;
      fill: currentColor;
    }

    &:hover:not(:disabled) {
      background: var(--ink);
      color: var(--bg-raised);
    }
  }

  b {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -44%);
    font: 700 7.5px var(--font-sans);
  }
`;

const THUMB = 16;

const thumb = css`
  appearance: none;
  width: ${THUMB}px;
  height: ${THUMB}px;
  border: 0;
  border-radius: 50%;
  background: var(--ink);
  transition: transform var(--dur-micro) var(--ease-silk);
`;

const Track = styled.div`
  --pos: calc(${THUMB / 2}px + var(--at) * (100% - ${THUMB}px));
  position: relative;
  display: flex;
  align-items: center;
  height: 44px;

  &::before {
    content: "";
    position: absolute;
    inset-inline: ${THUMB / 2}px;
    height: 3px;
    border-radius: 3px;
    background: linear-gradient(
      90deg,
      var(--rose) calc(var(--at) * 100%),
      color-mix(in srgb, var(--ink) 18%, transparent) 0
    );
  }

  input {
    position: relative;
    z-index: 1;
    appearance: none;
    width: 100%;
    height: 44px;
    margin: 0;
    background: transparent;
    cursor: pointer;
    touch-action: none;

    &::-webkit-slider-runnable-track {
      background: transparent;
    }

    &::-webkit-slider-thumb {
      ${thumb}
    }

    &::-moz-range-thumb {
      ${thumb}
    }

    &:active::-webkit-slider-thumb {
      transform: scale(1.25);
    }

    &:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: -8px;
      border-radius: var(--r-pill);
    }
  }
`;

/** A notch where each chapter starts */
const Marks = styled.span`
  position: absolute;
  inset: 0;
  pointer-events: none;

  i {
    position: absolute;
    top: 50%;
    left: calc(${THUMB / 2}px + var(--at) * (100% - ${THUMB}px));
    width: 2px;
    height: 9px;
    margin: -4.5px 0 0 -1px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--ink) 34%, var(--page-bg));
  }
`;

const Readout = styled.span`
  display: grid;
  min-width: 148px;
  margin-left: 6px;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;

  span:first-child {
    color: var(--ink);
    font-weight: 500;
  }

  @media (max-width: 759px) {
    grid-column: 1 / -1;
    display: flex;
    justify-content: space-between;
    min-width: 0;
    margin-top: -6px;
    padding-inline: 14px;

    /* under the scrubber, clear of the play button */
    &[data-player] {
      grid-column: 2 / -1;
      margin-left: 0;
      padding-inline: 8px;
    }
  }
`;

const Panel = styled.div`
  position: fixed;
  inset: auto;
  bottom: calc(var(--bar-h) + 10px);
  box-sizing: border-box;
  margin: 0;
  padding: 10px;
  width: min(340px, calc(100vw - 24px));
  max-height: min(60dvh, 520px);
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--hairline);
  border-radius: var(--r-lg);
  background: var(--bg-raised);
  color: var(--ink);
  box-shadow: var(--surface-shadow);
  font-family: var(--font-sans);
  opacity: 0;
  transform: translateY(8px);
  transition:
    opacity var(--dur-micro) var(--ease-silk),
    transform var(--dur-hover) var(--ease-silk),
    overlay var(--dur-micro) allow-discrete,
    display var(--dur-micro) allow-discrete;

  &[data-side="start"] {
    left: 12px;
  }

  &[data-side="end"] {
    right: 12px;
  }

  &:popover-open {
    opacity: 1;
    transform: none;

    @starting-style {
      opacity: 0;
      transform: translateY(8px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }

  ol {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li button {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 20px;
    width: 100%;
    padding: 11px 14px;
    border: 0;
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--ink);
    font: 500 15px/1.35 var(--font-sans);
    text-align: left;
    cursor: pointer;

    &:hover {
      background: color-mix(in srgb, var(--ink) 7%, transparent);
    }

    &:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: -2px;
    }

    &[aria-current] {
      color: var(--rose);
      font-weight: 600;
    }

    span:last-child:not(:first-child) {
      color: var(--ink-faint);
      font-weight: 400;
      font-variant-numeric: tabular-nums;
    }
  }
`;

const Setting = styled.fieldset`
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  display: grid;
  grid-template-columns: 56px 1fr 56px;
  align-items: center;

  button {
    height: 48px;
    border: 0;
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--ink);
    font-family: "Literata", Georgia, serif;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: color-mix(in srgb, var(--ink) 7%, transparent);
    }

    &:disabled {
      opacity: 0.35;
      cursor: default;
    }

    &:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: -2px;
    }
  }
`;

const Hidden = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
`;

const Steps = styled.span`
  display: flex;
  justify-content: center;
  gap: 6px;

  i {
    width: 24px;
    height: 3px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--ink) 16%, transparent);
    transition: background-color var(--dur-micro) var(--ease-silk);
  }

  i[data-on] {
    background: var(--rose);
  }
`;

const Papers = styled.div`
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
  margin-top: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--hairline);

  label {
    display: grid;
    justify-items: center;
    gap: 7px;
    padding: 6px 0 8px;
    border-radius: var(--r-sm);
    font-size: 13px;
    color: var(--ink-muted);
    cursor: pointer;

    &:hover,
    &:has(:checked) {
      color: var(--ink);
    }

    &:has(:focus-visible) {
      outline: 2px solid var(--focus);
      outline-offset: -2px;
    }
  }

  input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }

  i {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 1px solid var(--hairline-strong);
  }

  :checked + i {
    outline: 2px solid var(--rose);
    outline-offset: 2px;
  }

  [data-paper-swatch="paper"] {
    background: #fbf6ec;
  }

  [data-paper-swatch="sepia"] {
    background: #efe0c6;
  }

  [data-paper-swatch="night"] {
    background: #18101c;
  }

  [data-paper-swatch="auto"] {
    background: linear-gradient(115deg, #fbf6ec 50%, #18101c 50%);
  }
`;
