ALTER TYPE "public"."chapter_status" ADD VALUE 'queued' BEFORE 'scripting';--> statement-breakpoint
ALTER TABLE "books" ALTER COLUMN "epub_sha256" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "format" text;--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "source_sha256" text NOT NULL;--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "status_detail" text;--> statement-breakpoint
ALTER TABLE "chapters" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "cost_ledger" ADD COLUMN "chapter_id" uuid;--> statement-breakpoint
ALTER TABLE "cost_ledger" ADD COLUMN "estimated_usd" numeric(10, 4);--> statement-breakpoint
ALTER TABLE "cost_ledger" ADD CONSTRAINT "cost_ledger_chapter_id_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."chapters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "books_user_source_idx" ON "books" USING btree ("user_id","source_sha256");