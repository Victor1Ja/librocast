import { and, cosineDistance, eq, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { ragChunks, sources } from "@/lib/db/schema";
import { embed, rerank } from "@/lib/providers/voyage";

/**
 * Searches the listener's sources: dense retrieval of a wide pool, then a reranker keeps the
 * best few. Integra measured this pair at 0.92 recall@6 against 0.62 for dense alone; mixing in
 * Postgres full-text made it worse, so there is no lexical branch.
 */
export async function searchSources(userId: string, query: string, options: { sourceId?: string; topK?: number; pool?: number } = {}) {
  const topK = options.topK ?? 4;
  const pool = options.pool ?? Math.max(topK * 4, 20);
  const { vectors } = await embed([query], "query");
  const filters: SQL[] = [eq(ragChunks.userId, userId)];
  if (options.sourceId) filters.push(eq(ragChunks.sourceId, options.sourceId));
  const candidates = await getDb()
    .select({
      id: ragChunks.id,
      content: ragChunks.content,
      kind: ragChunks.kind,
      sectionIndex: ragChunks.sectionIndex,
      sectionTitle: ragChunks.sectionTitle,
      chapterId: ragChunks.chapterId,
      sourceId: ragChunks.sourceId,
      source: sources.title,
      distance: cosineDistance(ragChunks.embedding, vectors[0]),
    })
    .from(ragChunks)
    .innerJoin(sources, eq(sources.id, ragChunks.sourceId))
    .where(and(...filters))
    .orderBy(cosineDistance(ragChunks.embedding, vectors[0]))
    .limit(pool);
  const ranked = await rerank(
    query,
    candidates.map((c) => `${c.source} — ${c.sectionTitle}\n${c.content}`),
    topK,
  );
  return ranked.map((r) => ({ ...candidates[r.index], score: r.score }));
}
