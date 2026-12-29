/**
 * Fill empty users.discord_id / users.fluxer_id from the verified connections
 * members had in Clerk, before the move to WorkOS.
 *
 *   bun scripts/backfill-connections.ts            dry run: prints what it would fill
 *   bun scripts/backfill-connections.ts --apply    writes it
 *
 * Needs CLERK_SECRET_KEY (the live instance; only GET /v1/users is called) and
 * DATABASE_URL. Never overwrites an id, and is safe to run again.
 */
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { users } from "../src/db/schema";
import { type ClerkUser, planBackfill } from "../src/lib/connections/clerk-backfill";

const PAGE = 500;

async function fetchClerkUsers(secretKey: string): Promise<ClerkUser[]> {
  const all: ClerkUser[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const response = await fetch(
      `https://api.clerk.com/v1/users?limit=${PAGE}&offset=${offset}&order_by=%2Bcreated_at`,
      {
        headers: { Authorization: `Bearer ${secretKey}` },
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (!response.ok) throw new Error(`Clerk returned HTTP ${response.status}`);
    const page = (await response.json()) as ClerkUser[];
    if (!Array.isArray(page)) throw new Error("Clerk sent something other than a list of users");
    all.push(...page);
    if (page.length < PAGE) return all;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== "--apply");
  if (unknown.length > 0) throw new Error(`Unknown option: ${unknown.join(" ")}`);
  const apply = args.includes("--apply");

  const { CLERK_SECRET_KEY, DATABASE_URL } = process.env;
  if (!CLERK_SECRET_KEY || !DATABASE_URL) {
    throw new Error("Set CLERK_SECRET_KEY and DATABASE_URL");
  }
  const target = new URL(DATABASE_URL);
  console.log(`Database: ${target.host}${target.pathname}`);
  console.log(`Clerk:    ${CLERK_SECRET_KEY.startsWith("sk_live_") ? "live" : "test"} instance`);

  const sql = postgres(DATABASE_URL, { max: 1 });
  try {
    const db = drizzle(sql);
    const [clerkUsers, rows] = await Promise.all([
      fetchClerkUsers(CLERK_SECRET_KEY),
      db
        .select({
          id: users.id,
          clerkId: users.clerkId,
          workosId: users.workosId,
          discordId: users.discordId,
          fluxerId: users.fluxerId,
        })
        .from(users),
    ]);
    const plan = planBackfill(clerkUsers, rows);

    console.log(`\n${clerkUsers.length} Clerk users, ${rows.length} rows`);
    console.log(`${plan.alreadyLinked} connections already stored`);
    for (const s of plan.skipped)
      console.log(`  skip  user ${s.userId} ${s.provider}: ${s.reason}`);
    for (const f of plan.fills) {
      const note = f.canSignIn ? "" : "  (pre-WorkOS row)";
      console.log(`  fill  user ${f.userId} ${f.provider} ${f.accountId}${note}`);
    }
    if (!apply) {
      console.log(
        `\nDry run: ${plan.fills.length} to fill, nothing written. Add --apply to write.`,
      );
      return;
    }

    const written = await db.transaction(async (tx) => {
      let count = 0;
      for (const f of plan.fills) {
        const column = f.provider === "discord" ? users.discordId : users.fluxerId;
        const updated = await tx
          .update(users)
          .set(
            f.provider === "discord"
              ? { discordId: f.accountId, discordUsername: f.username }
              : { fluxerId: f.accountId },
          )
          // Still empty: the member may have connected since the rows were read
          .where(and(eq(users.id, f.userId), isNull(column)))
          .returning({ id: users.id });
        count += updated.length;
      }
      return count;
    });
    console.log(`\nFilled ${written} of ${plan.fills.length}.`);
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
