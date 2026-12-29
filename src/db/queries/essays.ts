import { and, desc, eq, lt } from "drizzle-orm";
import type { NarrationTrack } from "@/lib/essays/types";
import { db } from "../index";
import { blogPosts, essays } from "../schema";

/** The book half of an essay (cover, pages, narration, PDF) */
export async function getEssay(postId: number) {
  return db.query.essays.findFirst({ where: eq(essays.postId, postId) });
}

export type EssayRow = NonNullable<Awaited<ReturnType<typeof getEssay>>>;

/** The finished recording in playing order, or null while there isn't one */
export function trackOf(essay: Pick<EssayRow, "narration">): NarrationTrack | null {
  const { order = [], segments = {} } = essay.narration ?? {};
  const track = order.flatMap((hash) => segments[hash] ?? []);
  return track.length > 0 && track.length === order.length ? track : null;
}

/** The essay published before this one, else the newest other one */
export async function getNextEssay(post: { id: number; publishedAt: Date | null }) {
  const open = [
    eq(blogPosts.contentType, "essay"),
    eq(blogPosts.status, "published"),
    eq(blogPosts.visibility, "public"),
  ];
  const pick = (...extra: typeof open) =>
    db
      .select({
        id: blogPosts.id,
        slug: blogPosts.slug,
        title: blogPosts.title,
        coverImage: blogPosts.coverImage,
        subtitle: essays.subtitle,
        coverColor: essays.coverColor,
        coverStyle: essays.coverStyle,
      })
      .from(blogPosts)
      .innerJoin(essays, eq(essays.postId, blogPosts.id))
      .where(and(...open, ...extra))
      .orderBy(desc(blogPosts.publishedAt))
      .limit(2);

  const older = post.publishedAt ? await pick(lt(blogPosts.publishedAt, post.publishedAt)) : [];
  const candidates = older.length ? older : await pick();
  return candidates.find((c) => c.id !== post.id) ?? null;
}
