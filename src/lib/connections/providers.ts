/**
 * Discord and Fluxer account linking (OAuth2 authorization code flow).
 *
 * These are not login providers: WorkOS signs people in, and this proves that
 * the signed-in member also owns a given Discord or Fluxer account. The id only
 * ever comes from the provider's own "who am I" endpoint, called with a token
 * we just exchanged. We keep the id and username and drop the token.
 */
import { publicOrigin } from "@/src/lib/auth/session";

export const CONNECTION_PROVIDERS = ["discord", "fluxer"] as const;
export type ConnectionProvider = (typeof CONNECTION_PROVIDERS)[number];

/** How a connect attempt ended; /account turns it into a sentence. */
export type ConnectionResult =
  | "connected"
  | "taken"
  | "old_account"
  | "cancelled"
  | "expired"
  | "failed"
  | "unavailable";

export interface VerifiedAccount {
  id: string;
  username: string | null;
}

const ENDPOINTS: Record<ConnectionProvider, { authorize: string; token: string; me: string }> = {
  discord: {
    authorize: "https://discord.com/oauth2/authorize",
    token: "https://discord.com/api/v10/oauth2/token",
    me: "https://discord.com/api/v10/users/@me",
  },
  fluxer: {
    authorize: "https://web.fluxer.app/oauth2/authorize",
    token: "https://api.fluxer.app/v1/oauth2/token",
    me: "https://api.fluxer.app/v1/oauth2/userinfo",
  },
};

const TIMEOUT_MS = 10_000;

function credentials(provider: ConnectionProvider) {
  const prefix = provider.toUpperCase();
  const clientId = process.env[`${prefix}_OAUTH_CLIENT_ID`]?.trim();
  const clientSecret = process.env[`${prefix}_OAUTH_CLIENT_SECRET`]?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** False until the provider's OAuth client id and secret are set. */
export function isConnectionConfigured(provider: ConnectionProvider): boolean {
  return credentials(provider) !== null && publicOrigin() !== undefined;
}

/** Must match a redirect registered with the provider, exactly. */
function redirectUri(provider: ConnectionProvider): string {
  return `${publicOrigin()}/api/${provider}/callback`;
}

/** Where to send the member to approve the link, or null when not configured. */
export function authorizeUrl(provider: ConnectionProvider, state: string): string | null {
  const client = credentials(provider);
  if (!client || !isConnectionConfigured(provider)) return null;
  const url = new URL(ENDPOINTS[provider].authorize);
  url.search = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri(provider),
    response_type: "code",
    scope: "identify",
    state,
  }).toString();
  return url.toString();
}

async function readJson(response: Response, what: string): Promise<Record<string, unknown>> {
  // The body can hold a token or echo the code, so only the status is reported.
  if (!response.ok) throw new Error(`${what} returned HTTP ${response.status}`);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null) throw new Error(`${what} sent an unexpected body`);
  return body as Record<string, unknown>;
}

/** Swap the callback code for the account it belongs to. Throws on any failure. */
export async function fetchVerifiedAccount(
  provider: ConnectionProvider,
  code: string,
): Promise<VerifiedAccount> {
  const client = credentials(provider);
  if (!client) throw new Error(`${provider} OAuth is not configured`);

  const token = await readJson(
    await fetch(ENDPOINTS[provider].token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri(provider),
        client_id: client.clientId,
        client_secret: client.clientSecret,
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }),
    `${provider} token exchange`,
  );
  if (typeof token.access_token !== "string") {
    throw new Error(`${provider} token exchange sent no access token`);
  }

  const me = await readJson(
    await fetch(ENDPOINTS[provider].me, {
      headers: { Authorization: `Bearer ${token.access_token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }),
    `${provider} user lookup`,
  );
  if (typeof me.id !== "string" || !/^\d{1,20}$/.test(me.id)) {
    throw new Error(`${provider} user lookup sent no valid id`);
  }
  return { id: me.id, username: typeof me.username === "string" ? me.username : null };
}
