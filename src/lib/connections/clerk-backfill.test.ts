import { describe, expect, test } from "bun:test";
import { type BackfillRow, type ClerkUser, planBackfill } from "./clerk-backfill";

const row = (id: number, values: Partial<BackfillRow> = {}): BackfillRow => ({
  id,
  clerkId: `clerk_${id}`,
  workosId: null,
  discordId: null,
  fluxerId: null,
  ...values,
});

const account = (provider: string, id: string, status = "verified") => ({
  provider,
  provider_user_id: id,
  username: "nev",
  verification: { status },
});

const clerk = (n: number, ...external_accounts: ReturnType<typeof account>[]): ClerkUser => ({
  id: `clerk_${n}`,
  external_accounts,
});

describe("planBackfill", () => {
  test("fills empty columns from verified Discord and Fluxer connections", () => {
    const plan = planBackfill(
      [clerk(1, account("oauth_discord", "11"), account("oauth_custom_fluxer", "22"))],
      [row(1, { workosId: "user_1" })],
    );
    expect(plan.fills).toEqual([
      { userId: 1, provider: "discord", accountId: "11", username: "nev", canSignIn: true },
      { userId: 1, provider: "fluxer", accountId: "22", username: "nev", canSignIn: true },
    ]);
  });

  test("ignores unverified, other and malformed connections, and unknown users", () => {
    const plan = planBackfill(
      [
        clerk(
          1,
          account("oauth_discord", "11", "unverified"),
          account("oauth_google", "12"),
          account("oauth_discord", "not-an-id"),
        ),
        clerk(9, account("oauth_discord", "13")),
      ],
      [row(1)],
    );
    expect(plan).toEqual({ fills: [], alreadyLinked: 0, skipped: [] });
  });

  test("never overwrites an id or takes one from another row", () => {
    const plan = planBackfill(
      [
        clerk(1, account("oauth_discord", "11")),
        clerk(2, account("oauth_discord", "99")),
        clerk(3, account("oauth_discord", "44")),
      ],
      [
        row(1, { discordId: "11" }),
        row(2, { discordId: "22" }),
        row(3),
        row(4, { discordId: "44" }),
      ],
    );
    expect(plan.fills).toEqual([]);
    expect(plan.alreadyLinked).toBe(1);
    expect(plan.skipped.map((s) => [s.userId, s.reason])).toEqual([
      [2, "already has a different id"],
      [3, "id is on another row"],
    ]);
  });

  test("leaves ambiguous connections for a person", () => {
    const plan = planBackfill(
      [
        clerk(1, account("oauth_discord", "11")),
        clerk(2, account("oauth_discord", "11")),
        clerk(3, account("oauth_discord", "31"), account("oauth_discord", "32")),
      ],
      [row(1), row(2), row(3)],
    );
    expect(plan.fills).toEqual([]);
    expect(plan.skipped).toHaveLength(4);
  });
});
