ALTER TABLE "chapters" ADD COLUMN "target_chars" integer;--> statement-breakpoint
ALTER TABLE "listening_settings" ADD COLUMN "schedule_note" text;--> statement-breakpoint
ALTER TABLE "listening_settings" ADD COLUMN "last_tick_at" timestamp with time zone;