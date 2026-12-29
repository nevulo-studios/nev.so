import { essayForReader } from "@/lib/essays/reader";
import { getCurrentUser } from "@/src/db/auth";
import { canAccessTier } from "@/src/db/auth-utils";
import { getPostBySlug } from "@/src/db/queries/blog";
import { getEssay } from "@/src/db/queries/essays";

export const dynamic = "force-dynamic";

const PRIVATE = { headers: { "cache-control": "private, no-store" } };

/** The inside of a supporter essay, for readers whose tier covers it */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPostBySlug(slug);
  if (post?.status !== "published" || post.contentType !== "essay")
    return Response.json({ error: "Not found" }, { status: 404 });
  if (post.visibility !== "public") {
    const user = await getCurrentUser();
    if (!canAccessTier(user?.tier, post.visibility))
      return Response.json({ error: "Not for this tier" }, { status: 403, ...PRIVATE });
  }
  const essay = await getEssay(post.id);
  if (!essay) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(await essayForReader(post, essay, true), PRIVATE);
}
