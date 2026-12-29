import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  Document,
  Font,
  Image,
  Link,
  Page,
  Path,
  renderToBuffer,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
import { hyphenateSync } from "hyphen/en-gb";
import sharp from "sharp";
import { SKULL } from "@/components/brand/skull-data";
import { clothFor } from "./cover";
import { type Block, parsePage } from "./text";
import type { EssayPage } from "./types";

export interface PdfSource {
  slug: string;
  title: string;
  subtitle: string | null;
  author: string;
  dedication: string | null;
  published: string | null;
  coverColor: string;
  /** Set when the cover is art rather than cloth */
  coverArt: string | null;
  pages: readonly EssayPage[];
}

/** Bump when the design changes, so cached PDFs are made again */
const DESIGN = 1;

/** Everything the PDF shows. Same hash, same PDF. */
export const pdfHash = (source: PdfSource) =>
  createHash("sha256")
    .update(JSON.stringify([DESIGN, source]))
    .digest("hex");

// ── Type ─────────────────────────────────────────────────────────────────────

/** next.config.mjs copies these into the standalone build (outputFileTracingIncludes) */
const fontFile = (family: string, subset: string, weight: number, style: string) =>
  join(
    process.cwd(),
    `node_modules/@fontsource/${family}/files/${family}-${subset}-${weight}-${style}.woff`,
  );

/** Each family, then its extended-Latin half for the letters the first one lacks */
const BOOK = ["Literata", "Literata Ext"];
const DISPLAY = ["Fraunces", "Fraunces Ext"];

const SOFT_HYPHEN = "\u00ad";

/** Long words only, and never fewer than three letters either side of the break */
function hyphenate(word: string): string[] {
  const parts = hyphenateSync(word, { hyphenChar: SOFT_HYPHEN, minWordLength: 8 }).split(
    SOFT_HYPHEN,
  );
  const letters = (part: string | undefined) => part?.replace(/[^\p{L}]/gu, "").length ?? 0;
  const out: string[] = [];
  let carry = "";
  for (const part of parts) {
    carry += part;
    if (letters(carry) < 3) continue;
    out.push(carry);
    carry = "";
  }
  // What's left is too short to stand on a line of its own
  if (carry) out.push((out.pop() ?? "") + carry);
  return out;
}

const whole = (word: string) => [word];

let registered = false;
function registerFonts() {
  if (registered) return;
  registered = true;
  Font.registerHyphenationCallback(hyphenate);
  for (const [name, family, weights] of [
    ["Literata", "literata", [400, 600]],
    ["Fraunces", "fraunces", [400, 600]],
  ] as const) {
    for (const [suffix, subset] of [
      ["", "latin"],
      [" Ext", "latin-ext"],
    ] as const) {
      Font.register({
        family: name + suffix,
        fonts: weights.flatMap((fontWeight) =>
          (["normal", "italic"] as const).map((fontStyle) => ({
            src: fontFile(family, subset, fontWeight, fontStyle),
            fontWeight,
            fontStyle,
          })),
        ),
      });
    }
  }
}

// ── Pictures ─────────────────────────────────────────────────────────────────

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

/** PDFs hold JPEGs and PNGs, and uploads are mostly WebP */
async function loadImage(url: string | null | undefined): Promise<Buffer | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) return null;
    return await sharp(Buffer.from(await res.arrayBuffer()))
      .rotate()
      .resize({ width: 1400, height: 1800, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch (e) {
    console.warn("[essay pdf] image skipped:", url, e instanceof Error ? e.message : e);
    return null;
  }
}

// ── Pages ────────────────────────────────────────────────────────────────────

/** 5.5 × 8.5 in, the size the pages are written for */
const SIZE = { width: 396, height: 612 };
const MARGIN = { top: 56, bottom: 60 };
const INK = "#241a28";
const FAINT = "#7d7280";

const s = StyleSheet.create({
  page: {
    paddingTop: MARGIN.top,
    paddingBottom: MARGIN.bottom,
    paddingHorizontal: 50,
    fontFamily: BOOK,
    fontSize: 11.5,
    lineHeight: 1.5,
    color: INK,
  },
  number: {
    position: "absolute",
    bottom: 30,
    left: 0,
    right: 0,
    textAlign: "center",
    fontSize: 9,
    color: FAINT,
  },
  chapter: {
    marginTop: 26,
    marginBottom: 26,
    fontFamily: DISPLAY,
    fontWeight: 600,
    fontSize: 20,
    lineHeight: 1.15,
  },
  heading: { marginTop: 10, marginBottom: 4, fontWeight: 600 },
  quote: { marginVertical: 8, marginHorizontal: 16, fontStyle: "italic" },
  item: { flexDirection: "row", gap: 8 },
  break: { alignItems: "center", marginVertical: 10 },
  // Pages that can't break shrink to what's on them unless something holds them open
  sheet: { minHeight: SIZE.height - MARGIN.top - MARGIN.bottom },
  center: { flex: 1, alignItems: "center", justifyContent: "center", textAlign: "center" },
});

function Runs({
  block,
  indent = 0,
}: {
  block: Exclude<Block, { type: "break" }>;
  indent?: number;
}) {
  return block.runs.map((run, i) => {
    // The book typeface has no emoji, and a stand-in would print as rubbish
    const text = run.text.replace(/\p{Extended_Pictographic}[\u200d\ufe0f\p{EMod}]*/gu, "");
    const upright = block.type === "quote" ? run.em : !run.em;
    const style = {
      fontStyle: upright ? ("normal" as const) : ("italic" as const),
      fontWeight: run.strong || block.type === "heading" ? 600 : 400,
      // Read from the text run, not from the paragraph around it
      textIndent: indent,
    };
    const key = `${i}-${run.text.slice(0, 12)}`;
    return run.href && /^(https?:|mailto:)/i.test(run.href) ? (
      <Link key={key} src={run.href} style={{ ...style, color: INK }}>
        {text}
      </Link>
    ) : (
      <Text key={key} style={style}>
        {text}
      </Text>
    );
  });
}

/** The scene break. Drawn, because the typeface has no asterism */
function Asterism() {
  return (
    <View style={s.break}>
      <Svg width={26} height={6} viewBox="0 0 26 6">
        {[3, 13, 23].map((x) => (
          <Path key={x} d={`M${x} 1.4a1.6 1.6 0 1 0 .01 0z`} fill={FAINT} />
        ))}
      </Svg>
    </View>
  );
}

function PageBody({ page }: { page: EssayPage }) {
  const blocks = parsePage(page.body);
  return blocks.map((block, i) => {
    const key = `${page.id}-${i}`;
    if (block.type === "break") return <Asterism key={key} />;
    if (block.type === "heading")
      return (
        <Text key={key} style={s.heading}>
          <Runs block={block} />
        </Text>
      );
    if (block.type === "quote")
      return (
        <Text key={key} style={s.quote}>
          <Runs block={block} />
        </Text>
      );
    if (block.type === "item")
      return (
        <View key={key} style={s.item}>
          <Text>•</Text>
          <Text style={{ flex: 1 }}>
            <Runs block={block} />
          </Text>
        </View>
      );
    // Same rule as the reader: flush after a heading, a break or a chapter
    // title, and when the paragraph began on the page before
    const flush = i === 0 ? page.continues || page.chapter : blocks[i - 1]?.type !== "p";
    return (
      <Text key={key} style={{ textAlign: "justify" }}>
        <Runs block={block} indent={flush ? 0 : 17} />
      </Text>
    );
  });
}

/** The cloth's weave: one path of hairlines each way */
const WEAVE = [
  ...Array.from({ length: SIZE.height / 3 }, (_, i) => `M0 ${i * 3}H${SIZE.width}`),
  ...Array.from({ length: SIZE.width / 3 }, (_, i) => `M${i * 3} 0V${SIZE.height}`),
].join("");

function Cover({ source, art }: { source: PdfSource; art: Buffer | null }) {
  const { cloth, thread, ribbon } = clothFor(source.coverColor);
  const { title } = source;
  const size = title.length > 70 ? 25 : title.length > 45 ? 30 : title.length > 24 ? 35 : 43;
  return (
    <Page size={SIZE} style={{ backgroundColor: cloth, fontFamily: DISPLAY, color: "#2a1630" }}>
      {art ? (
        <Image
          src={art}
          style={{ position: "absolute", width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        <Svg style={{ position: "absolute", width: SIZE.width, height: SIZE.height }}>
          <Path d={WEAVE} stroke={thread} strokeWidth={0.6} />
        </Svg>
      )}
      <View
        style={{
          position: "absolute",
          left: 26,
          width: 5,
          height: "100%",
          backgroundColor: "#000000",
          opacity: 0.18,
        }}
      />
      <View
        style={{
          position: "absolute",
          top: 92,
          left: 71,
          right: 44,
          padding: 26,
          backgroundColor: "#fbf5ea",
          borderTopWidth: 4.5,
          borderTopColor: ribbon,
        }}
      >
        <Text
          style={{ fontSize: size, fontWeight: 600, lineHeight: 1.06 }}
          hyphenationCallback={whole}
        >
          {title}
        </Text>
        {source.subtitle && (
          <Text
            style={{ marginTop: 12, fontSize: 17, fontStyle: "italic", lineHeight: 1.25 }}
            hyphenationCallback={whole}
          >
            {source.subtitle}
          </Text>
        )}
        <Text style={{ marginTop: 34, fontFamily: BOOK, fontWeight: 600, fontSize: 13 }}>
          {source.author}
        </Text>
      </View>
      <Svg
        viewBox={`0 0 ${SKULL.width} ${SKULL.height}`}
        style={{ position: "absolute", bottom: 44, left: 194, width: 36, height: 33 }}
      >
        <Path
          d={SKULL.path}
          transform={`translate(${SKULL.shift.join(", ")})`}
          fill={ribbon}
          fillRule="evenodd"
        />
      </Svg>
    </Page>
  );
}

function TitlePage({ source }: { source: PdfSource }) {
  return (
    <Page size={SIZE} style={s.page}>
      <View style={s.center}>
        <Text
          style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 32, lineHeight: 1.1 }}
          hyphenationCallback={whole}
        >
          {source.title}
        </Text>
        {source.subtitle && (
          <Text
            style={{ marginTop: 12, fontFamily: DISPLAY, fontStyle: "italic", fontSize: 15 }}
            hyphenationCallback={whole}
          >
            {source.subtitle}
          </Text>
        )}
        <Text style={{ marginTop: 22 }}>{source.author}</Text>
        {source.dedication && (
          <Text
            style={{ marginTop: 60, paddingHorizontal: 24, fontStyle: "italic" }}
            hyphenationCallback={whole}
          >
            {source.dedication}
          </Text>
        )}
      </View>
      <View style={{ alignItems: "center", fontSize: 9, color: FAINT }}>
        {source.published && <Text>{source.published}</Text>}
        <Link src={`https://nev.so/essays/${source.slug}`} style={{ color: FAINT }}>
          nev.so/essays/{source.slug}
        </Link>
      </View>
    </Page>
  );
}

const anchor = (page: EssayPage) => `page-${page.id}`;

function Contents({ chapters }: { chapters: { page: EssayPage; number: number }[] }) {
  return (
    <Page size={SIZE} style={s.page}>
      <Text style={s.chapter}>Contents</Text>
      {chapters.map(({ page, number }) => (
        <Link
          key={page.id}
          src={`#${anchor(page)}`}
          style={{ color: INK, textDecoration: "none", marginBottom: 7 }}
        >
          <View style={{ flexDirection: "row", gap: 16 }}>
            <Text style={{ flex: 1 }}>{page.chapter}</Text>
            <Text style={{ color: FAINT }}>{number}</Text>
          </View>
        </Link>
      ))}
    </Page>
  );
}

/** One PDF page for each written page, numbered as they are in the reader */
function Written({
  page,
  number,
  image,
}: {
  page: EssayPage;
  number: number;
  image: Buffer | null;
}) {
  const chapter = page.chapter?.trim();
  return (
    <Page size={SIZE} style={s.page} id={anchor(page)} wrap={false} bookmark={chapter || undefined}>
      <View style={page.kind === "plate" ? { ...s.sheet, height: s.sheet.minHeight } : s.sheet}>
        {chapter && (
          <Text style={s.chapter} hyphenationCallback={whole}>
            {chapter}
          </Text>
        )}
        {page.kind === "plate" ? (
          <View style={{ flex: 1 }}>
            {image ? (
              <Image src={image} style={{ flex: 1, minHeight: 0, objectFit: "contain" }} />
            ) : (
              <View style={s.center}>
                <Text style={{ color: FAINT }}>{page.alt ?? ""}</Text>
              </View>
            )}
            {page.body.trim() !== "" && (
              <View style={{ marginTop: 14, fontSize: 9.5, textAlign: "center" }}>
                {parsePage(page.body).map((block, i) =>
                  block.type === "break" ? null : (
                    <Text key={`${page.id}-${i}`}>
                      <Runs block={{ ...block, type: "quote" }} />
                    </Text>
                  ),
                )}
              </View>
            )}
          </View>
        ) : (
          <PageBody page={page} />
        )}
      </View>
      <Text style={s.number}>{number}</Text>
    </Page>
  );
}

export interface EssayPdf {
  pdf: Buffer;
  /** False when a picture couldn't be fetched, so this copy shouldn't be kept */
  complete: boolean;
}

export async function renderEssayPdf(source: PdfSource): Promise<EssayPdf> {
  registerFonts();
  const art = await loadImage(source.coverArt);
  // One at a time: a book of photographs shouldn't be in memory twice over
  const images = new Map<string, Buffer | null>();
  for (const page of source.pages)
    if (page.kind === "plate") images.set(page.id, await loadImage(page.image));

  const numbered = source.pages.map((page, i) => ({ page, number: i + 1 }));
  const chapters = numbered.filter(({ page }) => page.chapter?.trim());
  const wanted = [source.coverArt, ...source.pages.map((p) => p.kind === "plate" && p.image)];
  const got = [art, ...images.values()];
  const pdf = await renderToBuffer(
    <Document
      title={source.title}
      author={source.author}
      subject={source.subtitle ?? undefined}
      creator="nev.so"
      producer="nev.so"
      language="en"
      pageLayout="twoPageRight"
    >
      <Cover source={source} art={art} />
      <TitlePage source={source} />
      {chapters.length > 1 && <Contents chapters={chapters} />}
      {numbered.map(({ page, number }) => (
        <Written key={page.id} page={page} number={number} image={images.get(page.id) ?? null} />
      ))}
    </Document>,
  );
  return { pdf, complete: wanted.filter(Boolean).length === got.filter(Boolean).length };
}
