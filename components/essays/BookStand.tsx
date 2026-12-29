import type { CSSProperties } from "react";
import styled from "styled-components";
import { clothFor } from "@/lib/essays/cover";
import { EssayCover } from "./EssayCover";

/** The cover columns a list of posts carries for its essays */
export interface EssayBinding {
  subtitle?: string | null;
  coverColor?: string | null;
  coverStyle?: string | null;
}

/**
 * An essay where other posts show a picture: the book itself, standing on a
 * wash of its own cloth. Fills whatever box it is put in. The title is always
 * beside it as text, so screen readers skip the drawing.
 */
export function BookStand({
  title,
  coverImage,
  essay,
  author,
}: {
  title: string;
  coverImage?: string | null;
  essay?: EssayBinding | null;
  author?: string;
}) {
  const color = essay?.coverColor ?? "plum";
  return (
    <Stand aria-hidden style={{ "--cloth": clothFor(color).cloth } as CSSProperties}>
      <Book data-book="">
        <EssayCover
          cover={{
            title,
            subtitle: essay?.subtitle ?? null,
            author: author || "Nevulo",
            color,
            style: essay?.coverStyle === "art" ? "art" : "cloth",
            image: coverImage ?? null,
          }}
        />
      </Book>
    </Stand>
  );
}

const Stand = styled.div`
  container-type: size;
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: color-mix(in oklab, var(--cloth) 15%, transparent);
`;

const Book = styled.div`
  position: relative;
  height: min(82cqh, 118cqw);
  aspect-ratio: 5.5 / 8.5;
  filter: drop-shadow(0 1px 2px rgba(20, 8, 24, 0.3)) drop-shadow(0 8px 12px rgba(20, 8, 24, 0.24));
  transition: transform 600ms var(--ease-silk);

  /* the pages, showing past the back board */
  &::before {
    content: "";
    position: absolute;
    inset: 0.6% -2% -0.9% 1.5%;
    border-radius: 0 2px 2px 0;
    background: repeating-linear-gradient(90deg, #efe4d2 0 1px, #dccfba 1px 2px);
  }

  @media (hover: hover) and (prefers-reduced-motion: no-preference) {
    a:hover & {
      transform: translateY(-3px) rotate(-1.2deg);
    }
  }
`;
