import type { NextApiRequest, NextApiResponse } from "next";
import { getCurrentUserApi } from "@/src/db/api-auth";
import { isConnectionConfigured } from "@/src/lib/connections/providers";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  res.setHeader("Cache-Control", "private, no-store");

  // Signed out → null. First request after sign-in creates the row if needed.
  const user = await getCurrentUserApi(req);
  if (!user) {
    return res.status(200).json(null);
  }

  return res.status(200).json({
    id: user.id,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    username: user.username,
    isCreator: user.isCreator,
    role: user.role,
    email: user.email,
    showConnections: user.showConnections,
    // Linked accounts (app-owned; no longer login providers)
    connections: {
      discord: user.discordId ? { id: user.discordId, username: user.discordUsername } : null,
      twitch: user.twitchUsername ? { username: user.twitchUsername } : null,
      roblox: user.robloxUserId ? { id: user.robloxUserId, username: user.robloxUsername } : null,
      fluxer: user.fluxerId ? { id: user.fluxerId } : null,
    },
    // Which of them can be linked right now (their OAuth client is configured)
    connectable: {
      discord: isConnectionConfigured("discord"),
      fluxer: isConnectionConfigured("fluxer"),
    },
  });
}
