import { after } from "next/server";
import { recordWaiting } from "@/lib/essays/narrate";
import { hasBearerKey } from "@/src/lib/auth/shared-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Starts recording any essays that are waiting (see lib/essays/narrate.ts).
 * Answers straight away; the recording carries on after the response.
 *
 *   POST  nevadmin, when an essay is published (INTERNAL_API_KEY)
 *   GET   the ten-minute cron, for edits that have settled and runs that were
 *         cut short (CRON_SECRET)
 */
function start(req: Request, envName: string) {
  const authorization = req.headers.get("authorization") ?? undefined;
  if (!hasBearerKey({ authorization }, envName))
    return new Response("Unauthorized", { status: 401 });
  after(() => recordWaiting().catch((e: unknown) => console.error("[narrate]", e)));
  return Response.json({ ok: true }, { status: 202 });
}

export const POST = (req: Request) => start(req, "INTERNAL_API_KEY");
export const GET = (req: Request) => start(req, "CRON_SECRET");
