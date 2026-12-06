import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { books, chapters, concepts, costLedger, ragChunks, sources } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { parseStyle } from "@/lib/providers/llm";
import { embed } from "@/lib/providers/voyage";
import { getText } from "@/lib/storage/s3";
import { chunkText } from "./chunk";

/** Voyage list price for voyage-4, USD per million tokens; only for the cost ledger. */
const VOYAGE_USD_PER_MTOK = 0.06;

/** The source row for a book, created on first use. */
export async function bookSource(bookId: string) {
  const db = getDb();
  const [book] = await db.select().from(books).where(eq(books.id, bookId));
  if (!book) return null;
  await db
    .insert(sources)
    .values({ userId: book.userId, kind: "book", bookId, title: book.title, author: book.author, language: book.language })
    .onConflictDoUpdate({ target: sources.bookId, set: { title: book.title, author: book.author, language: book.language } });
  const [source] = await db.select().from(sources).where(eq(sources.bookId, bookId));
  return { book, source };
}

/**
 * Splits a book into searchable fragments (by chapter) plus one card about the whole book, and
 * embeds them. The text embedded carries a short context line (book, chapter) that the stored
 * fragment does not, which in Integra's measurements found the right passage more often.
 */
export async function indexBook(bookId: string): Promise<void> {
  const found = await bookSource(bookId);
  if (!found) return;
  const { book, source } = found;
  const { VOYAGE_EMBED_MODEL } = env();
  if (source.indexedAt && source.embeddingModel === VOYAGE_EMBED_MODEL) return;

  const db = getDb();
  const rows = await db.select().from(chapters).where(eq(chapters.bookId, bookId)).orderBy(asc(chapters.index));
  const fragments: { chapterId: string | null; sectionIndex: number; sectionTitle: string; chunkIndex: number; kind: "text" | "card"; content: string; context: string }[] = [];
  const head = `Libro: ${book.title}${book.author ? ` (${book.author})` : ""}`;
  for (const chapter of rows) {
    const text = await getText(chapter.textKey);
    if (!text) continue;
    for (const [i, content] of chunkText(text).entries()) {
      fragments.push({
        chapterId: chapter.id,
        sectionIndex: chapter.index,
        sectionTitle: chapter.title,
        chunkIndex: i,
        kind: "text",
        content,
        context: `${head} | Capítulo ${chapter.index}: ${chapter.title}`,
      });
    }
  }
  const style = parseStyle(book.style);
  const known = await db
    .select({ name: concepts.name, chapter: chapters.index })
    .from(concepts)
    .innerJoin(chapters, eq(chapters.id, concepts.chapterId))
    .where(eq(chapters.bookId, bookId));
  const card = [
    `${head}.`,
    style ? `Género: ${style.genre}. Tono: ${style.tone_keywords.join(", ")}.` : null,
    `Capítulos: ${rows.map((c) => `${c.index}. ${c.title}`).join("; ")}.`,
    known.length ? `Ideas clave: ${known.map((k) => `${k.name} (cap. ${k.chapter})`).join("; ")}.` : null,
  ]
    .filter(Boolean)
    .join("\n");
  fragments.push({ chapterId: null, sectionIndex: 0, sectionTitle: "Ficha del libro", chunkIndex: 0, kind: "card", content: card, context: head });

  const { vectors, tokens, model } = await embed(fragments.map((f) => `${f.context}\n${f.content}`), "document");
  await db.transaction(async (tx) => {
    // Re-indexing replaces everything for the source, so a new model never mixes with the old.
    await tx.delete(ragChunks).where(eq(ragChunks.sourceId, source.id));
    for (let i = 0; i < fragments.length; i += 200) {
      await tx.insert(ragChunks).values(
        fragments.slice(i, i + 200).map((f, j) => ({
          userId: book.userId,
          sourceId: source.id,
          chapterId: f.chapterId,
          sectionIndex: f.sectionIndex,
          sectionTitle: f.sectionTitle,
          chunkIndex: f.chunkIndex,
          kind: f.kind,
          content: f.content,
          embedding: vectors[i + j],
          embeddingModel: model,
        })),
      );
    }
    await tx.update(sources).set({ indexedAt: new Date(), embeddingModel: model }).where(eq(sources.id, source.id));
  });
  await db.insert(costLedger).values({
    bookId,
    provider: "voyage",
    unit: "tokens",
    amount: tokens,
    estimatedUsd: ((tokens / 1_000_000) * VOYAGE_USD_PER_MTOK).toFixed(4),
  });
}

/** Books whose fragments are missing or were embedded with another model. */
export async function booksToIndex(): Promise<string[]> {
  const db = getDb();
  const { VOYAGE_EMBED_MODEL } = env();
  const all = await db.select({ id: books.id, status: books.status }).from(books);
  const indexed = await db.select({ bookId: sources.bookId, model: sources.embeddingModel, at: sources.indexedAt }).from(sources);
  return all
    .filter((b) => b.status !== "uploaded" && b.status !== "rejected")
    .filter((b) => !indexed.some((s) => s.bookId === b.id && s.at && s.model === VOYAGE_EMBED_MODEL))
    .map((b) => b.id);
}
