import { desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { books, chapters } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { Cover, StatusBadge } from "./ui";
import { UploadForm } from "./upload-form";

export default async function LibraryPage({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const { error } = (await searchParams) as { error?: string };
  const rows = await getDb()
    .select({
      book: books,
      total: sql<number>`count(${chapters.id})::int`,
      published: sql<number>`count(${chapters.id}) filter (where ${chapters.status} = 'published')::int`,
    })
    .from(books)
    .leftJoin(chapters, eq(chapters.bookId, books.id))
    .where(eq(books.userId, user.id))
    .groupBy(books.id)
    .orderBy(desc(books.createdAt));

  return (
    <>
      <div className="page-head">
        <h1>Library</h1>
      </div>
      {error && <p className="alert alert-bad">{error}</p>}
      <UploadForm maxMb={env().MAX_UPLOAD_MB} />

      {rows.length === 0 ? (
        <div className="card empty">
          <div className="icon" aria-hidden>
            📚
          </div>
          <h2>No books yet</h2>
          <p className="muted">
            Upload a DRM-free EPUB or PDF you own. librocast splits it into chapters and shows the cost before
            anything is generated.
          </p>
        </div>
      ) : (
        <div className="grid">
          {rows.map(({ book, total, published }) => (
            <Link key={book.id} href={`/books/${book.id}`} className="book-card">
              <Cover bookId={book.id} coverKey={book.coverKey} title={book.title} />
              <span className="title">{book.title}</span>
              {book.author && <span className="small muted">{book.author}</span>}
              <span className="small muted">
                {total} chapters · {published} published
              </span>
              {["uploaded", "processing", "rejected", "failed"].includes(book.status) && (
                <span>
                  <StatusBadge status={book.status} />
                </span>
              )}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
