ALTER TABLE "tutor_calls" ADD COLUMN "results" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tutor_calls" ADD COLUMN "memory" jsonb;