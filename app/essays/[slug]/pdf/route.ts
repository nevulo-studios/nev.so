import { eq } from "drizzle-orm";
import { type EssayPdf, type PdfSource, pdfHash, renderEssayPdf } from "@/lib/essays/pdf";
import { db } from "@/src/db";
import { getCurrentUser } from "@/src/db/auth";
import { canAccessTier } from "@/src/db/auth-utils";
import { getPostBySlug } from "@/src/db/queries/blog";
import { getEssay } from "@/src/db/queries/essays";
import { essays } from "@/src/db/schema";
import { uploadFile } from "@/src/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Renders under way, so ten people asking at once make one PDF */
const rendering = new Map<string, Promise<EssayPdf>>();
/** One book at a time: each takes tens of MB, and the server hasn't many spare */
let line: Promise<unknown> = Promise.resolve();

function render(hash: string, source: PdfSource) {
  const running = rendering.get(hash);
  if (running) return running;
  const job = line.then(() => renderEssayPdf(source)).finally(() => rendering.delete(hash));
  line = job.catch(() => {});
  rendering.set(hash, job);
  return job;
}

/** The copy in storage, or null if it's gone (it can always be made again) */
async function fromStorage(url: string) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    return res.ok ? res.body : null;
  } catch {
    return null;
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPostBySlug(slug);
  if (post?.status !== "published" || post.contentType !== "essay")
    return new Response("Not found", { status: 404 });
  const essay = await getEssay(post.id);
  if (!essay) return new Response("Not found", { status: 404 });

  const isPublic = post.visibility === "public";
  if (!isPublic) {
    const user = await getCurrentUser();
    if (!canAccessTier(user?.tier, post.visibility))
      return new Response("This essay is for supporters", {
        status: 403,
        headers: { "cache-control": "private, no-store" },
      });
  }

  const source: PdfSource = {
    slug: post.slug,
    title: post.title,
    subtitle: essay.subtitle,
    author: post.author?.displayName ?? "Nevulo",
    dedication: essay.dedication?.trim() || null,
    published: post.publishedAt
      ? post.publishedAt.toLocaleDateString("en-AU", {
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "Australia/Melbourne",
        })
      : null,
    coverColor: essay.coverColor,
    coverArt: essay.coverStyle === "art" ? post.coverImage : null,
    pages: essay.pages,
  };
  const hash = pdfHash(source);
  const etag = `"${hash.slice(0, 32)}"`;
  const headers = {
    "content-type": "application/pdf",
    // slugs are only ever a-z, 0-9 and dashes
    "content-disposition": `attachment; filename="${post.slug}.pdf"`,
    "cache-control": isPublic ? "public, max-age=0, must-revalidate" : "private, no-store",
    etag,
  };
  if (isPublic && req.headers.get("if-none-match")?.includes(etag))
    return new Response(null, { status: 304, headers });

  if (isPublic && essay.pdfUrl && essay.pdfHash === hash) {
    const stored = await fromStorage(essay.pdfUrl);
    if (stored) return new Response(stored, { headers });
  }

  let made: EssayPdf;
  try {
    made = await render(hash, source);
  } catch (e) {
    console.error("[essay pdf]", slug, e);
    return new Response("The PDF couldn't be made. Try again in a minute.", { status: 500 });
  }

  // Storage is public, so only public essays are kept there
  if (isPublic && made.complete) {
    try {
      const key = `essays/${post.id}/${hash.slice(0, 16)}.pdf`;
      const { url } = await uploadFile(key, made.pdf, "application/pdf");
      await db.update(essays).set({ pdfUrl: url, pdfHash: hash }).where(eq(essays.postId, post.id));
    } catch (e) {
      console.warn("[essay pdf] not cached:", e instanceof Error ? e.message : e);
    }
  }
  if (!made.complete) headers["cache-control"] = "private, no-store";
  return new Response(new Uint8Array(made.pdf), { headers });
}
