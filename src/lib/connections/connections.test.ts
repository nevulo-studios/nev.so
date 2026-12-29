/**
 * The whole trip against a real (in-process) Postgres: /api/{provider}/connect,
 * the provider's redirect to /callback, and the lookup Nevi's /link connect
 * makes at /api/{provider}/link. Only the provider's HTTP API and the WorkOS
 * session are faked.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import type { NextApiHandler, NextApiRequest, NextApiResponse } from "next";
import * as schema from "@/src/db/schema";

const { users } = schema;
const db = drizzle(new PGlite(), { schema });

let signedInAs: number | null = null;
mock.module("@/src/db", () => ({ db }));
mock.module("@/src/db/api-auth", () => ({
  getCurrentUserApi: async () =>
    signedInAs === null
      ? null
      : ((await db.query.users.findFirst({ where: eq(users.id, signedInAs) })) ?? null),
}));

const ENV = {
  NEXT_PUBLIC_URL: "https://nev.test",
  DISCORD_BOT_LINK_SECRET: "bot-secret",
  DISCORD_OAUTH_CLIENT_ID: "discord-client",
  DISCORD_OAUTH_CLIENT_SECRET: "discord-secret",
  FLUXER_OAUTH_CLIENT_ID: "fluxer-client",
  FLUXER_OAUTH_CLIENT_SECRET: "fluxer-secret",
};
const savedEnv = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
const savedFetch = globalThis.fetch;

type Provider = "discord" | "fluxer";
type Handlers = Record<"connect" | "callback" | "disconnect" | "link", NextApiHandler>;
let api: Record<Provider, Handlers>;

/** What the provider says each callback code belongs to. */
const accounts: Record<string, unknown> = {};
let tokenRequests: URLSearchParams[] = [];

const fakeProvider = async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (url.endsWith("/oauth2/token")) {
    const form = new URLSearchParams(String(init?.body));
    tokenRequests.push(form);
    const code = form.get("code") ?? "";
    return code in accounts
      ? Response.json({ access_token: `token-${code}` })
      : Response.json({ error: "invalid_grant" }, { status: 400 });
  }
  const token = new Headers(init?.headers).get("authorization")?.replace("Bearer token-", "") ?? "";
  return Response.json(accounts[token]);
};

beforeAll(async () => {
  Object.assign(process.env, ENV);
  globalThis.fetch = fakeProvider as typeof fetch;
  const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
  for (const statement of statements) await db.execute(statement);

  const load = async (provider: Provider): Promise<Handlers> => ({
    connect: (await import(`@/pages/api/${provider}/connect`)).default,
    callback: (await import(`@/pages/api/${provider}/callback`)).default,
    disconnect: (await import(`@/pages/api/${provider}/disconnect`)).default,
    link: (await import(`@/pages/api/${provider}/link`)).default,
  });
  api = { discord: await load("discord"), fluxer: await load("fluxer") };
});

afterAll(() => {
  globalThis.fetch = savedFetch;
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) Reflect.deleteProperty(process.env, key);
    else process.env[key] = value;
  }
});

beforeEach(async () => {
  await db.delete(users);
  signedInAs = null;
  tokenRequests = [];
  for (const key of Object.keys(accounts)) Reflect.deleteProperty(accounts, key);
});

async function call(handler: NextApiHandler, request: Partial<NextApiRequest>) {
  const out = { status: 200, body: undefined as unknown, location: "", cookie: "" };
  const res = {
    setHeader(name: string, value: string) {
      if (name === "Set-Cookie") out.cookie = value;
      return res;
    },
    status(code: number) {
      out.status = code;
      return res;
    },
    json(body: unknown) {
      out.body = body;
    },
    redirect(code: number, url: string) {
      out.status = code;
      out.location = url;
    },
  };
  const req = { method: "GET", headers: {}, cookies: {}, query: {}, body: {}, ...request };
  await handler(req as NextApiRequest, res as unknown as NextApiResponse);
  return out;
}

async function member(values: Partial<typeof users.$inferInsert> = {}) {
  const [row] = await db
    .insert(users)
    .values({ displayName: "Member", workosId: `user_${Math.random()}`, ...values })
    .returning();
  if (!row) throw new Error("no row");
  return row;
}

const rowOf = async (id: number) => (await db.select().from(users).where(eq(users.id, id)))[0];

/** Start connecting as `userId`; returns the state the provider would send back. */
async function start(provider: Provider, userId: number) {
  signedInAs = userId;
  const out = await call(api[provider].connect, {});
  const [name = "", value = ""] = (out.cookie.split(";")[0] ?? "").split("=");
  const state = new URL(out.location).searchParams.get("state") ?? "";
  return { out, state, cookies: { [name]: value } };
}

/** The whole flow, approved at the provider as `account`; returns the result code. */
async function connect(provider: Provider, userId: number, account: unknown) {
  const { state, cookies } = await start(provider, userId);
  accounts.ok = account;
  const out = await call(api[provider].callback, { query: { code: "ok", state }, cookies });
  return new URL(out.location, ENV.NEXT_PUBLIC_URL).searchParams.get("result");
}

/** What Nevi does for /link connect. */
const lookup = (provider: Provider, id: string) =>
  call(api[provider].link, {
    method: "POST",
    headers: { "x-bot-secret": ENV.DISCORD_BOT_LINK_SECRET },
    body: provider === "discord" ? { discordId: id } : { fluxerId: id },
  });

const DISCORD_ID = "111111111111111111";
const OTHER_ID = "222222222222222222";

for (const provider of ["discord", "fluxer"] as const) {
  const idColumn = provider === "discord" ? "discordId" : "fluxerId";

  describe(provider, () => {
    test("a new member connects and Nevi's lookup finds their plan", async () => {
      const user = await member({ clerkPlan: "super_legend_2", clerkPlanStatus: "active" });
      expect((await lookup(provider, DISCORD_ID)).status).toBe(404);

      expect(await connect(provider, user.id, { id: DISCORD_ID, username: "nev" })).toBe(
        "connected",
      );

      const found = await lookup(provider, DISCORD_ID);
      expect(found.status).toBe(200);
      expect(found.body).toMatchObject({
        success: true,
        data: { displayName: "Member", clerkPlan: "super_legend_2", clerkPlanStatus: "active" },
      });
    });

    test("asks only for identify, on the public origin", async () => {
      const { out } = await start(provider, (await member()).id);
      const url = new URL(out.location);
      expect(url.searchParams.get("scope")).toBe("identify");
      expect(url.searchParams.get("client_id")).toBe(`${provider}-client`);
      expect(url.searchParams.get("redirect_uri")).toBe(
        `https://nev.test/api/${provider}/callback`,
      );
      expect(out.cookie).toContain("HttpOnly");
      expect(out.location).not.toContain("secret");
    });

    test("disconnecting clears it, and only for the member who asked", async () => {
      const user = await member({
        linkedServices: [
          { slug: "nevi", serviceUserId: DISCORD_ID, linkedAt: 1 },
          { slug: "golfquest", serviceUserId: "9", linkedAt: 1 },
        ],
      });
      const other = await member();
      await connect(provider, user.id, { id: DISCORD_ID, username: "nev" });
      await connect(provider, other.id, { id: OTHER_ID, username: "else" });

      signedInAs = user.id;
      const out = await call(api[provider].disconnect, { method: "POST" });

      expect(out.status).toBe(200);
      expect((await lookup(provider, DISCORD_ID)).status).toBe(404);
      expect((await lookup(provider, OTHER_ID)).status).toBe(200);
      const row = await rowOf(user.id);
      expect(row?.discordUsername).toBeNull();
      expect(row?.linkedServices).toEqual([{ slug: "golfquest", serviceUserId: "9", linkedAt: 1 }]);
    });

    test("an id someone else has is refused until they disconnect it", async () => {
      const first = await member();
      const second = await member();
      await connect(provider, first.id, { id: DISCORD_ID });

      expect(await connect(provider, second.id, { id: DISCORD_ID })).toBe("taken");
      expect((await rowOf(first.id))?.[idColumn]).toBe(DISCORD_ID);
      expect((await rowOf(second.id))?.[idColumn]).toBeNull();

      signedInAs = first.id;
      await call(api[provider].disconnect, { method: "POST" });
      expect(await connect(provider, second.id, { id: DISCORD_ID })).toBe("connected");
    });

    test("the database refuses a second row with the same id", async () => {
      await member({ [idColumn]: DISCORD_ID });
      expect(member({ [idColumn]: DISCORD_ID })).rejects.toThrow();
    });

    test("an id on a pre-WorkOS row moves to the member who proves it is theirs", async () => {
      const old = await member({ workosId: null, clerkId: "user_old", [idColumn]: DISCORD_ID });
      const user = await member();

      expect(await connect(provider, user.id, { id: DISCORD_ID })).toBe("connected");
      expect((await rowOf(old.id))?.[idColumn]).toBeNull();
      expect((await rowOf(user.id))?.[idColumn]).toBe(DISCORD_ID);
    });

    test("it stays on a pre-WorkOS row whose plan would be lost by moving", async () => {
      const old = await member({
        workosId: null,
        clerkId: "user_old",
        clerkPlan: "super_legend_2",
        clerkPlanStatus: "active",
        [idColumn]: DISCORD_ID,
      });
      const user = await member({ clerkPlan: "super_legend", clerkPlanStatus: "active" });

      expect(await connect(provider, user.id, { id: DISCORD_ID })).toBe("old_account");
      expect((await rowOf(old.id))?.[idColumn]).toBe(DISCORD_ID);
      expect((await rowOf(user.id))?.[idColumn]).toBeNull();
    });

    test("an id typed into the callback is ignored", async () => {
      const user = await member();
      const { state, cookies } = await start(provider, user.id);
      accounts.ok = { id: DISCORD_ID };
      await call(api[provider].callback, {
        query: { code: "ok", state, id: OTHER_ID, [idColumn]: OTHER_ID },
        cookies,
      });
      expect((await rowOf(user.id))?.[idColumn]).toBe(DISCORD_ID);
    });

    test("a callback this browser and member did not start stores nothing", async () => {
      const attacker = await member();
      const victim = await member();
      const theirs = await start(provider, attacker.id);
      accounts.ok = { id: DISCORD_ID };
      const query = { code: "ok", state: theirs.state };

      signedInAs = victim.id;
      const noCookie = await call(api[provider].callback, { query });
      const otherMember = await call(api[provider].callback, { query, cookies: theirs.cookies });
      const own = await start(provider, victim.id);
      const wrongState = await call(api[provider].callback, { query, cookies: own.cookies });

      for (const out of [noCookie, otherMember, wrongState]) {
        expect(out.location).toContain("result=expired");
      }
      expect(tokenRequests).toHaveLength(0);
      expect((await rowOf(victim.id))?.[idColumn]).toBeNull();
    });

    test("cancelling, a refused code or an answer without an id stores nothing", async () => {
      const user = await member();
      const { state, cookies } = await start(provider, user.id);
      const back = (query: Record<string, string>) =>
        call(api[provider].callback, { query: { state, ...query }, cookies });

      expect((await back({ error: "access_denied" })).location).toContain("result=cancelled");
      expect((await back({ code: "bad" })).location).toContain("result=failed");
      accounts.odd = { username: "no id" };
      expect((await back({ code: "odd" })).location).toContain("result=failed");
      expect((await rowOf(user.id))?.[idColumn]).toBeNull();
    });

    test("signed out: connect and callback go to sign-in, disconnect is a 401", async () => {
      expect((await call(api[provider].connect, {})).location).toStartWith("/auth/sign-in");
      expect((await call(api[provider].callback, {})).location).toStartWith("/auth/sign-in");
      expect((await call(api[provider].disconnect, { method: "POST" })).status).toBe(401);
      expect((await call(api[provider].disconnect, {})).status).toBe(405);
    });
  });
}

test("Discord: reconnecting keeps badge data, another account drops the old account's", async () => {
  const user = await member();
  await connect("discord", user.id, { id: DISCORD_ID, username: "old-name" });
  await db.update(users).set({ discordBooster: true }).where(eq(users.id, user.id));

  await connect("discord", user.id, { id: DISCORD_ID, username: "new-name" });
  expect(await rowOf(user.id)).toMatchObject({ discordUsername: "new-name", discordBooster: true });

  await connect("discord", user.id, { id: OTHER_ID, username: "second" });
  expect(await rowOf(user.id)).toMatchObject({
    discordId: OTHER_ID,
    discordUsername: "second",
    discordBooster: false,
  });
});

test("without OAuth credentials connect goes back to /account", async () => {
  signedInAs = (await member()).id;
  process.env.FLUXER_OAUTH_CLIENT_SECRET = "";
  const out = await call(api.fluxer.connect, {});
  process.env.FLUXER_OAUTH_CLIENT_SECRET = ENV.FLUXER_OAUTH_CLIENT_SECRET;
  expect(out.location).toBe("/account?connection=fluxer&result=unavailable");
});
