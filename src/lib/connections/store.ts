import { eq } from "drizzle-orm";
import { db } from "@/src/db";
import { users } from "@/src/db/schema";
import { higherPlan, isSupporterPlan, type SupporterPlan } from "@/src/lib/stripe/plans";
import type { ConnectionProvider, VerifiedAccount } from "./providers";

type UserRow = typeof users.$inferSelect;
type UserUpdate = Partial<typeof users.$inferInsert>;

const ID_COLUMN = { discord: users.discordId, fluxer: users.fluxerId } as const;

function linkedId(user: UserRow, provider: ConnectionProvider): string | null {
  return provider === "discord" ? user.discordId : user.fluxerId;
}

/** Everything that was true because of the old link, and is not once it is gone. */
function clearedLink(user: UserRow, provider: ConnectionProvider): UserUpdate {
  const id = linkedId(user, provider);
  const services = user.linkedServices as Array<{ slug: string; serviceUserId?: string }> | null;
  // The Nevi service link is a copy of whichever id was linked at the time
  const linkedServices =
    services?.filter((s) => !(s.slug === "nevi" && s.serviceUserId === id)) ?? null;
  return provider === "discord"
    ? {
        discordId: null,
        discordUsername: null,
        discordBooster: false,
        discordHighestRole: null,
        linkedServices,
      }
    : { fluxerId: null, linkedServices };
}

function currentPlan(user: UserRow): SupporterPlan | null {
  const live = user.clerkPlanStatus === "active" || user.clerkPlanStatus === "past_due";
  return live && isSupporterPlan(user.clerkPlan) ? user.clerkPlan : null;
}

function isUniqueViolation(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if ((e as { code?: unknown }).code === "23505") return true;
  }
  return false;
}

/**
 * Put a provider-verified account on a member's row. One account belongs to one
 * member at a time (also a unique constraint in the database), so:
 *  - held by a member who can sign in: "taken"; they have to disconnect it first
 *  - held by a pre-WorkOS row nobody can sign in to: it moves here, unless that
 *    row has a better plan than this one, which moving would quietly take away
 *    ("old_account")
 */
export async function connectAccount(
  userId: number,
  provider: ConnectionProvider,
  account: VerifiedAccount,
): Promise<"connected" | "taken" | "old_account"> {
  try {
    return await db.transaction(async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
      if (!user) throw new Error(`User ${userId} not found`);
      const [holder] = await tx
        .select()
        .from(users)
        .where(eq(ID_COLUMN[provider], account.id))
        .for("update");

      if (holder && holder.id !== user.id) {
        if (holder.workosId) return "taken";
        const plan = currentPlan(user);
        if (higherPlan(plan, currentPlan(holder)) !== plan) return "old_account";
        await tx.update(users).set(clearedLink(holder, provider)).where(eq(users.id, holder.id));
      }

      const changed = linkedId(user, provider) !== account.id;
      await tx
        .update(users)
        .set({
          ...(changed ? clearedLink(user, provider) : {}),
          ...(provider === "discord"
            ? { discordId: account.id, discordUsername: account.username }
            : { fluxerId: account.id }),
        })
        .where(eq(users.id, user.id));
      return "connected";
    });
  } catch (error) {
    // Two members finishing with the same account at once: the constraint picks one
    if (isUniqueViolation(error)) return "taken";
    throw error;
  }
}

/** Forget a member's linked account. Returns the id that was linked, if any. */
export async function disconnectAccount(
  userId: number,
  provider: ConnectionProvider,
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    const id = user ? linkedId(user, provider) : null;
    if (!user || !id) return null;
    await tx.update(users).set(clearedLink(user, provider)).where(eq(users.id, user.id));
    return id;
  });
}
