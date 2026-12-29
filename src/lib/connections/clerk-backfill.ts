/**
 * Works out which pre-WorkOS rows are missing a Discord or Fluxer id that the
 * old Clerk account had verified. Pure: scripts/backfill-connections.ts does
 * the reading and writing.
 */
import type { ConnectionProvider } from "./providers";

/** The parts of a Clerk Backend API user we read. */
export interface ClerkUser {
  id: string;
  external_accounts?: Array<{
    provider?: string;
    provider_user_id?: string;
    username?: string | null;
    verification?: { status?: string } | null;
  }>;
}

export interface BackfillRow {
  id: number;
  clerkId: string | null;
  workosId: string | null;
  discordId: string | null;
  fluxerId: string | null;
}

export interface BackfillFill {
  userId: number;
  provider: ConnectionProvider;
  accountId: string;
  username: string | null;
  /** False for a row that predates WorkOS: its owner signs in to a different one now */
  canSignIn: boolean;
}

export interface BackfillPlan {
  fills: BackfillFill[];
  alreadyLinked: number;
  /** Left alone, for a person to look at */
  skipped: Array<{ userId: number; provider: ConnectionProvider; reason: string }>;
}

/** Clerk has called these oauth_discord, discord, oauth_custom_fluxer and custom_fluxer. */
function providerOf(name: string | undefined): ConnectionProvider | null {
  const bare = name?.replace(/^oauth_/, "").replace(/^custom_/, "");
  return bare === "discord" || bare === "fluxer" ? bare : null;
}

export function planBackfill(clerkUsers: ClerkUser[], rows: BackfillRow[]): BackfillPlan {
  const plan: BackfillPlan = { fills: [], alreadyLinked: 0, skipped: [] };
  const rowByClerkId = new Map(rows.filter((r) => r.clerkId).map((r) => [r.clerkId, r]));

  const verified = clerkUsers.flatMap((user) =>
    (user.external_accounts ?? []).flatMap((account) => {
      const provider = providerOf(account.provider);
      const accountId = account.provider_user_id;
      if (!provider || !accountId || !/^\d{1,20}$/.test(accountId)) return [];
      if (account.verification?.status !== "verified") return [];
      return [{ clerkId: user.id, provider, accountId, username: account.username ?? null }];
    }),
  );

  // Two ways to be ambiguous: one id on two Clerk users, or two ids on one
  const count = (key: (v: (typeof verified)[number]) => string) => {
    const seen = new Map<string, Set<string>>();
    for (const v of verified) {
      seen.set(key(v), (seen.get(key(v)) ?? new Set()).add(`${v.clerkId}:${v.accountId}`));
    }
    return (v: (typeof verified)[number]) => seen.get(key(v))?.size ?? 0;
  };
  const ownersOf = count((v) => `${v.provider}:${v.accountId}`);
  const accountsOf = count((v) => `${v.provider}:${v.clerkId}`);

  for (const v of verified) {
    const row = rowByClerkId.get(v.clerkId);
    if (!row) continue;
    const column = v.provider === "discord" ? "discordId" : "fluxerId";
    const skip = (reason: string) =>
      plan.skipped.push({ userId: row.id, provider: v.provider, reason });

    if (row[column] === v.accountId) plan.alreadyLinked++;
    else if (row[column]) skip("already has a different id");
    else if (rows.some((r) => r[column] === v.accountId)) skip("id is on another row");
    else if (ownersOf(v) > 1) skip("id is on two Clerk users");
    else if (accountsOf(v) > 1) skip("two accounts on one Clerk user");
    else {
      plan.fills.push({
        userId: row.id,
        provider: v.provider,
        accountId: v.accountId,
        username: v.username,
        canSignIn: row.workosId !== null,
      });
    }
  }
  return plan;
}
