/** Where a post is read. Essays are books with their own reader; the rest live under /learn. */
export const postPath = (post: { slug: string; contentType?: string | null }) =>
  `/${post.contentType === "essay" ? "essays" : "learn"}/${post.slug}`;
