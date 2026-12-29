-- Essays: the cover, pages, narration job and cached PDF behind a blog_posts
-- row whose content_type is 'essay'. Additive only.

CREATE TABLE "essays" (
	"post_id" integer PRIMARY KEY NOT NULL,
	"subtitle" varchar(300),
	"dedication" text,
	"cover_color" varchar(20) DEFAULT 'plum' NOT NULL,
	"cover_style" varchar(10) DEFAULT 'cloth' NOT NULL,
	"pages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"narration_status" varchar(20) DEFAULT 'none' NOT NULL,
	"narration_error" text,
	"narration_attempts" integer DEFAULT 0 NOT NULL,
	"narration_run_after" timestamp,
	"narration_heartbeat_at" timestamp,
	"narration" jsonb,
	"pdf_url" text,
	"pdf_hash" varchar(64),
	"updated_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "essays" ADD CONSTRAINT "essays_post_id_blog_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_posts"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "essays_narration_status_idx" ON "essays" USING btree ("narration_status");
