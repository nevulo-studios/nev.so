import styled, { css } from "styled-components";
import { SkullMark } from "@/components/brand/SkullMark";
import { clothFor } from "@/lib/essays/cover";
import type { CoverInfo } from "./types";

/**
 * An essay's front cover: cloth boards with a pasted paper label, or the
 * author's art under the same label. Everything is sized in container units, so
 * it is the same book at 90px on a card and at full height in the reader.
 */
export function EssayCover({ cover, className }: { cover: CoverInfo; className?: string }) {
  const { cloth, thread, ribbon } = clothFor(cover.color);
  const art = cover.style === "art" && cover.image ? cover.image : null;
  return (
    <Board
      className={className}
      role="img"
      aria-label={`Cover of ${cover.title} by ${cover.author}`}
      style={{ backgroundColor: cloth, ["--thread" as string]: thread }}
      $art={!!art}
    >
      {art && <Art src={art} alt="" />}
      <Hinge />
      <Label $length={cover.title.length} style={{ borderColor: ribbon }}>
        <Title $length={cover.title.length}>{cover.title}</Title>
        {cover.subtitle && <Subtitle>{cover.subtitle}</Subtitle>}
        <Author>{cover.author}</Author>
      </Label>
      {/* The cloth doesn't change with the site's theme, so the skull on it doesn't either */}
      <Imprint aria-hidden data-theme={cover.color === "bone" ? "light" : "dark"}>
        <SkullMark size="9cqw" />
      </Imprint>
    </Board>
  );
}

const weave = css`
  background-image:
    repeating-linear-gradient(0deg, var(--thread) 0 1px, transparent 1px 3px),
    repeating-linear-gradient(90deg, var(--thread) 0 1px, transparent 1px 3px);
`;

const Board = styled.div<{ $art: boolean }>`
  position: relative;
  container-type: size;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 1.2% 2.2% 2.2% 1.2% / 0.9% 1.6% 1.6% 0.9%;
  ${(p) => !p.$art && weave}
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.06),
    inset -2px 0 3px rgba(0, 0, 0, 0.18);
`;

const Art = styled.img`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
`;

/** The groove where the board folds away from the spine */
const Hinge = styled.span`
  position: absolute;
  inset: 0 auto 0 0;
  width: 9%;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0.1) 0%,
    rgba(0, 0, 0, 0.02) 45%,
    rgba(0, 0, 0, 0.3) 78%,
    rgba(255, 255, 255, 0.12) 92%,
    transparent 100%
  );
`;

const Label = styled.div<{ $length: number }>`
  position: absolute;
  top: 15%;
  left: 18%;
  right: 11%;
  padding: 7cqw 6cqw 6cqw;
  background: #fbf5ea;
  color: #2a1630;
  border: 0 solid;
  border-top-width: 1.1cqw;
  box-shadow: 0 0.4cqw 1cqw rgba(0, 0, 0, 0.25);
  text-align: left;
`;

const titleSize = (length: number) =>
  length > 70 ? 6.4 : length > 45 ? 7.6 : length > 24 ? 9 : 11;

const Title = styled.span<{ $length: number }>`
  display: block;
  font-family: var(--font-serif-display);
  font-weight: 560;
  font-size: ${(p) => titleSize(p.$length)}cqw;
  line-height: 1.04;
  letter-spacing: -0.02em;
  text-wrap: balance;
  overflow-wrap: anywhere;
`;

const Subtitle = styled.span`
  display: block;
  margin-top: 3.2cqw;
  font-family: var(--font-serif-display);
  font-style: italic;
  font-size: 4.6cqw;
  line-height: 1.25;
  color: rgba(42, 22, 48, 0.78);
  text-wrap: pretty;
`;

const Author = styled.span`
  display: block;
  margin-top: 9cqw;
  font-family: var(--font-sans);
  font-weight: 600;
  font-size: 4.2cqw;
`;

const Imprint = styled.span`
  position: absolute;
  left: 9%;
  right: 0;
  bottom: 7%;
  display: grid;
  place-items: center;
`;
