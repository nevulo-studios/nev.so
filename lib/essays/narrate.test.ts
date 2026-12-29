/** The narration job against a real (in-process) Postgres. Only ElevenLabs and storage are faked. */
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "@/src/db/schema";

const { blogPosts, essays, users } = schema;
const db = drizzle(new PGlite(), { schema });
const uploads: string[] = [];
mock.module("@/src/db", () => ({ db }));
mock.module("@/src/lib/storage", () => ({
  uploadFile: async (path: string) => {
    uploads.push(path);
    return { url: `https://files.test/${path}` };
  },
}));

const ENV = {
  ELEVENLABS_API_KEY: "key",
  ELEVENLABS_API_URL: "https://voice.test",
  ELEVENLABS_VOICE_ID: "voice",
};
const savedEnv = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
const savedFetch = globalThis.fetch;
const savedError = console.error;

let spoken: string[] = [];
/** What the service does with the next request, instead of answering it */
let trouble: (() => Response | Promise<Response>) | null = null;

let narrate: typeof import("./narrate");
let postId = 0;

const text = (id: string, body: string, chapter?: string) => ({
  id,
  kind: "text" as const,
  body,
  chapter,
});
const PAGES = [
  text("a", "One. Two.", "First"),
  text("b", "Three.", "Second"),
  text("c", "Four.", "Third"),
];
const read = async () => {
  const row = await db.query.essays.findFirst({ where: eq(essays.postId, postId) });
  if (!row) throw new Error("no essay");
  return row;
};
const queue = (values: Partial<typeof essays.$inferInsert> = {}) =>
  db
    .update(essays)
    .set({
      narrationStatus: "queued",
      narrationRunAfter: new Date(Date.now() - 1000),
      narrationAttempts: 0,
      ...values,
    })
    .where(eq(essays.postId, postId));

beforeAll(async () => {
  Object.assign(process.env, ENV);
  console.error = () => {};
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    if (trouble) return trouble();
    const body = JSON.parse(String(init.body)) as { text: string };
    spoken.push(body.text);
    const characters = [...body.text];
    return Response.json({
      audio_base64: Buffer.alloc(16 * 100 * characters.length).toString("base64"),
      alignment: { characters, character_start_times_seconds: characters.map((_, i) => i / 10) },
    });
  }) as unknown as typeof fetch;
  const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
  for (const statement of statements) await db.execute(statement);
  narrate = await import("./narrate");
});

afterAll(() => {
  globalThis.fetch = savedFetch;
  console.error = savedError;
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

beforeEach(async () => {
  await db.delete(blogPosts);
  await db.delete(users);
  spoken = [];
  uploads.length = 0;
  trouble = null;
  process.env.ELEVENLABS_API_KEY = "key";
  const [user] = await db.insert(users).values({ displayName: "Me" }).returning();
  const [post] = await db
    .insert(blogPosts)
    .values({
      slug: "s",
      title: "Title",
      description: "",
      contentType: "essay",
      status: "published",
      authorId: user?.id ?? 0,
    })
    .returning();
  postId = post?.id ?? 0;
  await db.insert(essays).values({ postId, pages: PAGES });
});

describe("claiming", () => {
  test("one queued essay is only ever taken once", async () => {
    await queue();
    const claims = await Promise.all([narrate.claimNarration(), narrate.claimNarration()]);
    expect(claims.filter(Boolean)).toEqual([{ postId, attempt: 1 }]);
  });
  test("waits for edits to settle", async () => {
    await queue({ narrationRunAfter: new Date(Date.now() + 60_000) });
    expect(await narrate.claimNarration()).toBeNull();
  });
  test("a run is left alone while it reports in, and taken over once it stops", async () => {
    await queue({ narrationStatus: "recording", narrationHeartbeatAt: new Date() });
    expect(await narrate.claimNarration()).toBeNull();
    await queue({
      narrationStatus: "recording",
      narrationAttempts: 1,
      narrationHeartbeatAt: new Date(Date.now() - 10 * 60_000),
    });
    expect(await narrate.claimNarration()).toEqual({ postId, attempt: 2 });
  });
});

describe("recording", () => {
  test("records every part, in order, with cues", async () => {
    await queue();
    expect(await narrate.recordWaiting()).toBe(1);
    const row = await read();
    expect(row.narrationStatus).toBe("ready");
    expect(spoken).toEqual([
      "Title.\n\nBy Me.",
      "First.\n\nOne. Two.",
      "Second.\n\nThree.",
      "Third.\n\nFour.",
    ]);
    const order = row.narration?.order ?? [];
    expect(order).toHaveLength(4);
    const first = row.narration?.segments[order[1] ?? ""];
    expect(first?.durationMs).toBe(1700);
    expect(first?.cues).toEqual([
      { page: "a", s: -1, t: 0 },
      { page: "a", s: 0, t: 800 },
      { page: "a", s: 1, t: 1300 },
    ]);
  });

  test("an edit records only what changed, and undoing it records nothing", async () => {
    await queue();
    await narrate.recordWaiting();
    spoken = [];
    await queue({ pages: [PAGES[0], text("b", "Changed.", "Second"), PAGES[2]] as typeof PAGES });
    await narrate.recordWaiting();
    expect(spoken).toEqual(["Second.\n\nChanged."]);
    spoken = [];
    await queue({ pages: PAGES });
    await narrate.recordWaiting();
    expect(spoken).toEqual([]);
    expect((await read()).narration?.order).toHaveLength(4);
  });

  test("a busy service means another go later, keeping what's done", async () => {
    await queue();
    let calls = 0;
    trouble = () => {
      calls++;
      return new Response("busy", { status: 503 });
    };
    await narrate.recordWaiting();
    let row = await read();
    expect([row.narrationStatus, row.narrationAttempts, calls]).toEqual(["queued", 1, 1]);
    expect(row.narrationRunAfter?.getTime()).toBeGreaterThan(Date.now() + 60_000);

    for (let i = 0; i < 2; i++) {
      await db.update(essays).set({ narrationRunAfter: new Date(0) });
      await narrate.recordWaiting();
    }
    row = await read();
    expect(row.narrationStatus).toBe("failed");
    expect(row.narrationError).toContain("503");
  });

  test("no credits or no key fails once, and says why", async () => {
    await queue();
    trouble = () => Response.json({ detail: { status: "quota_exceeded" } }, { status: 401 });
    await narrate.recordWaiting();
    expect(await read()).toMatchObject({ narrationStatus: "failed", narrationAttempts: 1 });
    expect((await read()).narrationError).toContain("out of credits");

    process.env.ELEVENLABS_API_KEY = "";
    await queue();
    await narrate.recordWaiting();
    expect((await read()).narrationError).toContain("ELEVENLABS_API_KEY");
  });

  test("a failed re-recording leaves the old one playable", async () => {
    await queue();
    await narrate.recordWaiting();
    const { order } = (await read()).narration ?? { order: [] };
    trouble = () => Response.json({ detail: { status: "quota_exceeded" } }, { status: 401 });
    await queue({ pages: [text("a", "New.")] });
    await narrate.recordWaiting();
    const row = await read();
    expect(row.narrationStatus).toBe("failed");
    expect(row.narration?.order).toEqual(order);
  });

  test("an edit partway stops the run, and what was recorded is kept", async () => {
    await queue();
    const answer = globalThis.fetch;
    let n = 0;
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      if (++n === 2) await queue({ narrationRunAfter: new Date(Date.now() + 60_000) });
      return answer(...args);
    }) as typeof fetch;
    await narrate.recordWaiting();
    globalThis.fetch = answer;
    const row = await read();
    expect(row.narrationStatus).toBe("queued");
    expect(spoken).toHaveLength(2);
    expect(Object.keys(row.narration?.segments ?? {})).toHaveLength(2);
    expect(row.narration?.order).toEqual([]);
  });

  test("an essay taken down before its turn isn't recorded", async () => {
    await queue();
    await db.update(blogPosts).set({ status: "draft" });
    await narrate.recordWaiting();
    expect(spoken).toEqual([]);
    expect((await read()).narrationStatus).toBe("none");
  });
});
