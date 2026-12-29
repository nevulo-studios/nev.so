-- One Discord / Fluxer account per member, now that /account can link them.
-- Fails (and rolls back) if two rows already share an id; see DEPLOY.md.

ALTER TABLE "users" ADD CONSTRAINT "users_discord_id_unique" UNIQUE("discord_id");
ALTER TABLE "users" ADD CONSTRAINT "users_fluxer_id_unique" UNIQUE("fluxer_id");
DROP INDEX "users_discord_id_idx";
DROP INDEX "users_fluxer_id_idx";
