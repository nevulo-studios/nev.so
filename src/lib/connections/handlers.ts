import { randomBytes, timingSafeEqual } from "node:crypto";
import type { NextApiHandler, NextApiRequest, NextApiResponse } from "next";
import { deleteDiscordToClerkMapping } from "@/lib/redis";
import { getCurrentUserApi } from "@/src/db/api-auth";
import {
  authorizeUrl,
  type ConnectionProvider,
  type ConnectionResult,
  fetchVerifiedAccount,
} from "./providers";
import { connectAccount, disconnectAccount } from "./store";

const STATE_MAX_AGE_S = 600;
const SIGN_IN = "/auth/sign-in?returnTo=/account";

// __Host- stops another nev.so subdomain from planting a state of its own. It
// needs Secure, which plain-http localhost can't set.
const secure = process.env.NODE_ENV === "production";

function stateCookieName(provider: ConnectionProvider) {
  return `${secure ? "__Host-" : ""}connect_${provider}`;
}

function setStateCookie(
  res: NextApiResponse,
  provider: ConnectionProvider,
  value: string,
  maxAge: number,
) {
  res.setHeader(
    "Set-Cookie",
    `${stateCookieName(provider)}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
  );
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function backToAccount(
  res: NextApiResponse,
  provider: ConnectionProvider,
  result: ConnectionResult,
): void {
  res.redirect(303, `/account?connection=${provider}&result=${result}`);
}

function allowOnly(method: "GET" | "POST", req: NextApiRequest, res: NextApiResponse): boolean {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method === method) return true;
  res.setHeader("Allow", method);
  res.status(405).json({ error: "Method not allowed" });
  return false;
}

/** GET /api/{provider}/connect: send the signed-in member to the provider. */
export function connectHandler(provider: ConnectionProvider): NextApiHandler {
  return async (req, res) => {
    if (!allowOnly("GET", req, res)) return;
    const user = await getCurrentUserApi(req);
    if (!user) return void res.redirect(303, SIGN_IN);

    // Bound to this browser (cookie) and this member (id), so nobody can finish
    // a flow someone else started and end up with their account on this one.
    const state = `${user.id}.${randomBytes(32).toString("hex")}`;
    const url = authorizeUrl(provider, state);
    if (!url) return backToAccount(res, provider, "unavailable");

    setStateCookie(res, provider, state, STATE_MAX_AGE_S);
    res.redirect(303, url);
  };
}

/** GET /api/{provider}/callback: the provider sends the member back here. */
export function callbackHandler(provider: ConnectionProvider): NextApiHandler {
  return async (req, res) => {
    if (!allowOnly("GET", req, res)) return;
    const user = await getCurrentUserApi(req);
    if (!user) return void res.redirect(303, SIGN_IN);

    const expected = req.cookies[stateCookieName(provider)];
    setStateCookie(res, provider, "", 0);

    const { code, state, error } = req.query;
    if (
      !expected ||
      typeof state !== "string" ||
      !sameText(expected, state) ||
      !state.startsWith(`${user.id}.`)
    ) {
      return backToAccount(res, provider, "expired");
    }
    if (error === "access_denied") return backToAccount(res, provider, "cancelled");
    if (typeof code !== "string" || !code) return backToAccount(res, provider, "failed");

    try {
      const account = await fetchVerifiedAccount(provider, code);
      return backToAccount(res, provider, await connectAccount(user.id, provider, account));
    } catch (e) {
      console.error(`[${provider}/callback] Could not connect:`, e);
      return backToAccount(res, provider, "failed");
    }
  };
}

/** POST /api/{provider}/disconnect: forget the signed-in member's own link. */
export function disconnectHandler(provider: ConnectionProvider): NextApiHandler {
  return async (req, res) => {
    if (!allowOnly("POST", req, res)) return;
    const user = await getCurrentUserApi(req);
    if (!user) return res.status(401).json({ error: "Unauthorized" });

    try {
      const id = await disconnectAccount(user.id, provider);
      if (id && provider === "discord") {
        // A cache with a 7 day expiry; Postgres already has the answer
        await deleteDiscordToClerkMapping(id).catch((e) =>
          console.error("[discord/disconnect] Could not clear the Redis mapping:", e),
        );
      }
      return res.status(200).json({ success: true });
    } catch (e) {
      console.error(`[${provider}/disconnect] Failed:`, e);
      return res.status(500).json({ error: "Could not disconnect" });
    }
  };
}
