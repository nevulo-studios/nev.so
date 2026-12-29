import type { CoverInfo, OpenedEssay, ReaderPage } from "@/components/essays/types";
import type { getPostBySlug } from "@/src/db/queries/blog";
import { getPublicEngagement } from "@/src/db/queries/engagement";
import { type EssayRow, getNextEssay, trackOf } from "@/src/db/queries/essays";
import { countPageWords, pageToHtml } from "./text";

const DATE = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Australia/Melbourne",
});

type Coverable = Pick<EssayRow, "subtitle" | "coverColor" | "coverStyle"> & {
  title: string;
  coverImage: string | null;
};

const toCover = (from: Coverable, author: string): CoverInfo => ({
  title: from.title,
  subtitle: from.subtitle,
  author,
  color: from.coverColor,
  style: from.coverStyle === "art" ? "art" : "cloth",
  image: from.coverImage,
});

function toReaderPages({ pages }: EssayRow): ReaderPage[] {
  return pages.map((page) => ({
    id: page.id,
    kind: page.kind,
    chapter: page.chapter?.trim() || null,
    html: pageToHtml(page.body),
    continues: page.continues === true,
    words: countPageWords(page),
    image: page.image ?? null,
    alt: page.alt ?? null,
  }));
}

type Post = NonNullable<Awaited<ReturnType<typeof getPostBySlug>>>;

/**
 * Everything the reader draws. Without access that's the covers and the title
 * page: the text, recording and comments are left out here, on the server.
 */
export async function essayForReader(
  post: Post,
  essay: EssayRow,
  hasAccess: boolean,
): Promise<OpenedEssay> {
  const author = post.author?.displayName ?? "Nevulo";
  const [next, engagement] = await Promise.all([
    hasAccess ? getNextEssay(post) : null,
    hasAccess ? getPublicEngagement(post.id).catch(() => null) : null,
  ]);
  const pages = toReaderPages(essay);
  const words = pages.reduce((sum, page) => sum + page.words, 0);

  return {
    engagement,
    essay: {
      postId: post.id,
      slug: post.slug,
      cover: toCover({ ...essay, title: post.title, coverImage: post.coverImage }, author),
      description: post.description,
      dedication: essay.dedication?.trim() || null,
      published: post.publishedAt ? DATE.format(post.publishedAt) : null,
      pageCount: pages.length,
      minutes: Math.max(1, Math.round(words / 230)),
      pages: hasAccess ? pages : [],
      track: hasAccess ? trackOf(essay) : null,
      lockedTo: hasAccess ? null : post.visibility,
      next: next && { ...toCover(next, author), slug: next.slug },
    },
  };
}
