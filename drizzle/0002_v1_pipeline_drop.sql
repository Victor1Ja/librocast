DROP INDEX "books_user_epub_idx";--> statement-breakpoint
ALTER TABLE "books" DROP COLUMN "epub_sha256";--> statement-breakpoint
ALTER TABLE "cost_ledger" DROP COLUMN "estimated_eur";