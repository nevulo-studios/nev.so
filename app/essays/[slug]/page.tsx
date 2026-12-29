import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Essay } from "@/components/essays/Essay";
import { essayForReader } from "@/lib/essays/reader";
import { getPostBySlug, getPublishedSlugs } from "@/src/db/queries/blog";
import { getEssay } from "@/src/db/queries/essays";

// ISR: regenerate every 60s, render on-demand if not pre-built
export const revalidate = 60;
export const dynamicParams = true;

export async function generateStaticParams() {
  try {
    return (await getPublishedSlugs("essays")).map((slug) => ({ slug }));
  } catch {
    // DB unreachable at build time (e.g. local builds): render on demand
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPostBySlug(slug);
  if (post?.status !== "published") return { title: "Not Found" };

  // Art covers are shared as they are; a cloth one is drawn (pages/api/og.tsx)
  const essay = await getEssay(post.id);
  const art = essay?.coverStyle === "art" ? post.coverImage : null;
  const image = art
    ? { url: art }
    : {
        url: `https://nev.so/api/og?${new URLSearchParams({
          type: "essay",
          title: post.title,
          subtitle: essay?.subtitle ?? "",
          author: post.author?.displayName ?? "Nevulo",
          color: essay?.coverColor ?? "",
          blurb: clip(post.description, 150),
        })}`,
        width: 1200,
        height: 630,
      };

  return {
    title: post.title,
    description: post.description,
    alternates: { canonical: `/essays/${slug}` },
    openGraph: {
      siteName: "Nevulo",
      title: post.title,
      description: post.description,
      url: `https://nev.so/essays/${slug}`,
      type: "article",
      publishedTime: post.publishedAt?.toISOString(),
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.description,
      images: [image.url],
    },
  };
}

/** Whole words only, with an ellipsis when some were left off */
const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, "")}…`;

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPostBySlug(slug);
  if (post?.status !== "published") notFound();
  if (post.contentType !== "essay") permanentRedirect(`/learn/${slug}`);
  const essay = await getEssay(post.id);
  if (!essay) notFound();

  // This page is cached and the same for everyone, so it never asks who's
  // reading (Next refuses to: a cached page that reads cookies is a 500). A
  // supporter essay goes out closed, without its text, and ./open/route.ts
  // hands the rest to readers who can have it.
  return <Essay {...(await essayForReader(post, essay, post.visibility === "public"))} />;
}
