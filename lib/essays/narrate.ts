import { and, eq, lt, lte, or, type SQL, sql } from "drizzle-orm";
import { db } from "@/src/db";
import { blogPosts, essays, users } from "@/src/db/schema";
import { uploadFile } from "@/src/lib/storage";
import { type Alignment, buildSpeech, type SpeechSegment, toCues } from "./speech";
import type { Narration, NarrationSegment } from "./types";

/**
 * Records essays. nevadmin marks one "queued" when it's published or changed;
 * this turns its text into speech a stretch at a time and stores the files.
 *
 * It's built to be interrupted. Each finished stretch is saved as it arrives,
 * keyed by its words, so a restart (or a later edit) only records what's
 * missing. A run that stops reporting in is picked up by the ten-minute cron.
 */

const MODEL = "eleven_multilingual_v2";
/** "Beth - Western Female Narrator", used until ELEVENLABS_VOICE_ID names another */
const DEFAULT_VOICE = "y3UNfL9XC5Bb5htg8B0q";
/** Constant 128 kbps, so a file's size gives its length: 16 bytes a millisecond */
const FORMAT = "mp3_44100_128";
const BYTES_PER_MS = 16;
/** How much of the neighbouring text goes along, so joins keep their tone */
const CONTEXT_CHARS = 400;

const MAX_ATTEMPTS = 3;
const HEARTBEAT_MS = 30_000;
/** No word from a run for this long means it's gone */
const STALE_MS = 3 * 60_000;
const REQUEST_TIMEOUT_MS = 8 * 60_000;
const retryDelay = (attempt: number) => attempt * 2 * 60_000;

/** Something only a person can fix. Trying again would fail the same way. */
class CantRecord extends Error {}

export interface Claim {
  postId: number;
  /** Doubles as the run's number: a newer run, or a new edit, changes it */
  attempt: number;
}

const ago = (ms: number) => new Date(Date.now() - ms);

/**
 * Takes one waiting essay, or one whose run died. A single UPDATE, with the
 * row locked while it's chosen, so two servers can't take the same one.
 */
export async function claimNarration(): Promise<Claim | null> {
  const waiting = or(
    and(eq(essays.narrationStatus, "queued"), lte(essays.narrationRunAfter, new Date())),
    and(eq(essays.narrationStatus, "recording"), lt(essays.narrationHeartbeatAt, ago(STALE_MS))),
  );
  const next = db
    .select({ id: essays.postId })
    .from(essays)
    .where(waiting)
    .orderBy(essays.narrationRunAfter)
    .limit(1)
    .for("update", { skipLocked: true });
  const [claimed] = await db
    .update(essays)
    .set({
      narrationStatus: "recording",
      narrationAttempts: sql`${essays.narrationAttempts} + 1`,
      narrationHeartbeatAt: new Date(),
    })
    // Checked again on the row itself: while waiting for its lock another
    // server may have finished with it
    .where(and(eq(essays.postId, sql`(${next})`), waiting))
    .returning({ postId: essays.postId, attempt: essays.narrationAttempts });
  return claimed ?? null;
}

type Outcome = Partial<
  Pick<
    typeof essays.$inferInsert,
    | "narration"
    | "narrationStatus"
    | "narrationError"
    | "narrationRunAfter"
    | "narrationHeartbeatAt"
    | "narrationAttempts"
  >
>;

/** Writes only while the run is still the current one. False means it isn't. */
async function report({ postId, attempt }: Claim, values: Outcome): Promise<boolean> {
  const mine: (SQL | undefined)[] = [
    eq(essays.postId, postId),
    eq(essays.narrationStatus, "recording"),
    eq(essays.narrationAttempts, attempt),
  ];
  const rows = await db
    .update(essays)
    .set(values)
    .where(and(...mine))
    .returning({ postId: essays.postId });
  return rows.length > 0;
}

/** Kept whatever has happened since: it's paid for, and the words may be back */
async function keepSegment(postId: number, hash: string, segment: NarrationSegment) {
  const empty: Narration = { voice: "", model: "", order: [], segments: {} };
  await db
    .update(essays)
    .set({
      narration: sql`jsonb_set(
        coalesce(${essays.narration}, ${JSON.stringify(empty)}::jsonb),
        '{segments}',
        coalesce(${essays.narration} -> 'segments', '{}'::jsonb) || ${JSON.stringify({ [hash]: segment })}::jsonb
      )`,
    })
    .where(eq(essays.postId, postId));
}

/** What the service said, in words worth showing in nevadmin */
async function explain(res: Response): Promise<Error> {
  const body = (await res.json().catch(() => null)) as {
    detail?: { status?: string; message?: string } | string;
  } | null;
  const detail = typeof body?.detail === "object" ? body.detail : undefined;
  const said = detail?.message ?? (typeof body?.detail === "string" ? body.detail : "");
  if (detail?.status === "quota_exceeded" || res.status === 402)
    return new CantRecord("ElevenLabs is out of credits. Top up, then try again.");
  if (res.status === 401 || res.status === 403)
    return new CantRecord(`ElevenLabs turned down the API key. ${said}`.trim());
  const error = `ElevenLabs answered ${res.status}. ${said}`.trim();
  // Busy or broken is worth another go; a refused request isn't
  return res.status === 408 || res.status === 429 || res.status >= 500
    ? new Error(error)
    : new CantRecord(error);
}

async function speak(segments: readonly SpeechSegment[], index: number, voice: string) {
  const segment = segments[index] as SpeechSegment;
  const base = process.env.ELEVENLABS_API_URL || "https://api.elevenlabs.io";
  const res = await fetch(
    `${base}/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=${FORMAT}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "",
      },
      body: JSON.stringify({
        text: segment.text,
        model_id: MODEL,
        previous_text: segments[index - 1]?.text.slice(-CONTEXT_CHARS),
        next_text: segments[index + 1]?.text.slice(0, CONTEXT_CHARS),
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  );
  if (!res.ok) throw await explain(res);
  const { audio_base64, alignment } = (await res.json()) as {
    audio_base64: string;
    alignment: Alignment | null;
  };
  const audio = Buffer.from(audio_base64 ?? "", "base64");
  if (audio.length === 0) throw new Error("ElevenLabs sent back no audio.");
  return { audio, alignment };
}

async function record(claim: Claim): Promise<void> {
  const [row] = await db
    .select({
      title: blogPosts.title,
      status: blogPosts.status,
      author: users.displayName,
      subtitle: essays.subtitle,
      pages: essays.pages,
      narration: essays.narration,
    })
    .from(essays)
    .innerJoin(blogPosts, eq(blogPosts.id, essays.postId))
    .leftJoin(users, eq(users.id, blogPosts.authorId))
    .where(eq(essays.postId, claim.postId));
  if (!row) return;

  const before = row.narration?.order ?? [];
  if (row.status !== "published") {
    await report(claim, { narrationStatus: before.length ? "ready" : "none" });
    return;
  }
  if (!process.env.ELEVENLABS_API_KEY)
    throw new CantRecord("nev.so has no ELEVENLABS_API_KEY, so it can't record.");

  const voice = process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE;
  const segments = buildSpeech(row, `${voice}/${MODEL}/${FORMAT}`);
  const recorded: Narration["segments"] = { ...row.narration?.segments };

  for (const [index, segment] of segments.entries()) {
    if (recorded[segment.hash]) continue;
    // Edited or taken down since? Then this run's words are out of date.
    if (!(await report(claim, { narrationHeartbeatAt: new Date() }))) return;
    const { audio, alignment } = await speak(segments, index, voice);
    const durationMs = Math.round(audio.length / BYTES_PER_MS);
    const { url } = await uploadFile(
      `essays/${claim.postId}/audio/${segment.hash.slice(0, 32)}.mp3`,
      audio,
      "audio/mpeg",
    );
    const done = { url, durationMs, cues: toCues(segment, alignment, durationMs) };
    recorded[segment.hash] = done;
    await keepSegment(claim.postId, segment.hash, done);
  }

  const order = segments.map((s) => s.hash);
  // The last recording's parts stay too, so undoing an edit costs nothing
  const keep = new Set([...order, ...before]);
  await report(claim, {
    narration: {
      voice,
      model: MODEL,
      order,
      segments: Object.fromEntries(Object.entries(recorded).filter(([hash]) => keep.has(hash))),
    },
    narrationStatus: "ready",
    narrationError: null,
    narrationRunAfter: null,
    narrationAttempts: 0,
  });
}

async function runClaim(claim: Claim) {
  const beat = setInterval(() => {
    report(claim, { narrationHeartbeatAt: new Date() }).catch(() => {});
  }, HEARTBEAT_MS);
  try {
    // A run that died still counts, or one that kills the server would go round forever
    if (claim.attempt > MAX_ATTEMPTS) throw new CantRecord("Stopped partway three times.");
    await record(claim);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[narrate] essay ${claim.postId}, attempt ${claim.attempt}:`, message);
    const over = e instanceof CantRecord || claim.attempt >= MAX_ATTEMPTS;
    await report(claim, {
      narrationStatus: over ? "failed" : "queued",
      narrationError: message.slice(0, 500),
      narrationRunAfter: over ? null : new Date(Date.now() + retryDelay(claim.attempt)),
    });
  } finally {
    clearInterval(beat);
  }
}

let working: Promise<number> | null = null;

/** Records everything that's waiting, one essay at a time. Safe to call often. */
export function recordWaiting(): Promise<number> {
  working ??= (async () => {
    let count = 0;
    for (let claim = await claimNarration(); claim; claim = await claimNarration()) {
      await runClaim(claim);
      count++;
    }
    return count;
  })().finally(() => {
    working = null;
  });
  return working;
}
