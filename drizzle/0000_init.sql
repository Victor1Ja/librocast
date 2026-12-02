CREATE TYPE "public"."book_status" AS ENUM('uploaded', 'rejected', 'extracted', 'awaiting_approval', 'processing', 'published', 'failed');--> statement-breakpoint
CREATE TYPE "public"."chapter_status" AS ENUM('extracted', 'scripting', 'synthesizing', 'assembling', 'published', 'failed');--> statement-breakpoint
CREATE TABLE "auth_failures" (
	"ip" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "auth_failures_ip_window_start_pk" PRIMARY KEY("ip","window_start")
);
--> statement-breakpoint
CREATE TABLE "books" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"author" text,
	"language" text,
	"cover_key" text,
	"epub_sha256" text NOT NULL,
	"status" "book_status" DEFAULT 'uploaded' NOT NULL,
	"voice_profile_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chapters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"index" integer NOT NULL,
	"title" text NOT NULL,
	"text_key" text NOT NULL,
	"char_count" integer NOT NULL,
	"status" "chapter_status" DEFAULT 'extracted' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cost_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"unit" text NOT NULL,
	"amount" bigint NOT NULL,
	"estimated_eur" numeric(10, 4),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "episodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chapter_id" uuid NOT NULL,
	"script_key" text NOT NULL,
	"audio_key" text NOT NULL,
	"duration_s" integer NOT NULL,
	"bytes" bigint NOT NULL,
	"prompt_version" text NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "episodes_chapter_id_unique" UNIQUE("chapter_id")
);
--> statement-breakpoint
CREATE TABLE "feed_credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"label" text NOT NULL,
	"username" text NOT NULL,
	"secret_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "feed_credentials_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE "voice_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"tts_provider" text NOT NULL,
	"host_a_name" text NOT NULL,
	"host_a_voice" text NOT NULL,
	"host_b_name" text NOT NULL,
	"host_b_voice" text NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_voice_profile_id_voice_profiles_id_fk" FOREIGN KEY ("voice_profile_id") REFERENCES "public"."voice_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chapters" ADD CONSTRAINT "chapters_book_id_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_ledger" ADD CONSTRAINT "cost_ledger_book_id_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."books"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_chapter_id_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."chapters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_credentials" ADD CONSTRAINT "feed_credentials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "books_user_slug_idx" ON "books" USING btree ("user_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "books_user_epub_idx" ON "books" USING btree ("user_id","epub_sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "chapters_book_index_idx" ON "chapters" USING btree ("book_id","index");--> statement-breakpoint
CREATE INDEX "cost_ledger_book_idx" ON "cost_ledger" USING btree ("book_id");--> statement-breakpoint
CREATE INDEX "feed_credentials_user_idx" ON "feed_credentials" USING btree ("user_id");