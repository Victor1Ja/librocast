ALTER TABLE "episodes" DROP CONSTRAINT "episodes_chapter_id_unique";--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "style" jsonb;--> statement-breakpoint
ALTER TABLE "chapters" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "chapters" ADD COLUMN "feed_episode_id" uuid;--> statement-breakpoint
ALTER TABLE "episodes" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "episodes" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "chapters" ADD CONSTRAINT "chapters_feed_episode_id_episodes_id_fk" FOREIGN KEY ("feed_episode_id") REFERENCES "public"."episodes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "episodes_chapter_version_idx" ON "episodes" USING btree ("chapter_id","version");--> statement-breakpoint
-- Existing episodes are all version 1 and were already in the feed.
UPDATE "chapters" SET "feed_episode_id" = "episodes"."id" FROM "episodes" WHERE "episodes"."chapter_id" = "chapters"."id" AND "episodes"."version" = 1;
