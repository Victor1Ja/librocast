/**
 * Retrieval check on El Príncipe (run inside the worker: npx tsx eval/rag-el-principe.ts).
 * A question counts as found when one of the top results comes from the chapter that answers
 * it. Compares dense-only (no reranker) with dense + reranker, as Integra did before choosing.
 */
import { and, cosineDistance, eq } from "drizzle-orm";
import { getDb } from "../src/lib/db/client";
import { books, ragChunks, sources } from "../src/lib/db/schema";
import { embed } from "../src/lib/providers/voyage";
import { searchSources } from "../src/lib/rag/search";

const QUESTIONS: [string, RegExp][] = [
  ["¿Qué regalo le ofrece Maquiavelo a Lorenzo de Médicis?", /Lorenzo|^I\./],
  ["¿Por qué es fácil conservar un principado hereditario?", /^II\./],
  ["¿Qué conviene hacer al conquistar una provincia con lengua y costumbres distintas?", /^III\./],
  ["¿Por qué los sucesores de Alejandro conservaron el reino de Darío?", /^IV\./],
  ["¿Cómo se gobiernan ciudades que vivían bajo sus propias leyes antes de ser conquistadas?", /^V\./],
  ["Moisés, Ciro, Rómulo y Teseo como príncipes que llegaron por su propia virtud", /^VI\./],
  ["La historia de César Borgia y cómo perdió su estado", /^VII\./],
  ["Agátocles y los que llegan al poder por crímenes", /^VIII\./],
  ["¿Qué es el principado civil y cómo se apoya en el pueblo o en los grandes?", /^IX\./],
  ["¿Por qué las tropas mercenarias son inútiles y peligrosas?", /^XII\./],
  ["¿Es mejor ser amado que temido?", /^XVII\./],
  ["El príncipe debe ser zorra y león; ¿deben cumplir su palabra?", /^XVIII\./],
  ["¿Cómo debe evitar el príncipe ser despreciado y odiado?", /^XIX\./],
  ["¿Son útiles las fortalezas?", /^XX\./],
  ["¿Cómo elegir a los ministros o secretarios?", /^XXII\./],
  ["¿Cómo huir de los aduladores?", /^XXIII\./],
  ["¿Por qué los príncipes de Italia perdieron sus estados?", /^XXIV\./],
  ["¿Cuánto poder tiene la fortuna en las cosas humanas?", /^XXV\./],
  ["Exhortación a liberar Italia de los bárbaros", /^XXVI\./],
];

(async () => {
  const db = getDb();
  const [book] = await db.select().from(books).where(eq(books.slug, "el-principe-89616b"));
  const [source] = await db.select().from(sources).where(eq(sources.bookId, book.id));
  if (!source?.indexedAt) throw new Error("El Príncipe is not indexed yet.");
  let dense = 0;
  let reranked = 0;
  for (const [q, expected] of QUESTIONS) {
    const { vectors } = await embed([q], "query");
    const top = await db
      .select({ title: ragChunks.sectionTitle })
      .from(ragChunks)
      .where(and(eq(ragChunks.userId, book.userId), eq(ragChunks.sourceId, source.id)))
      .orderBy(cosineDistance(ragChunks.embedding, vectors[0]))
      .limit(3);
    const withRerank = await searchSources(book.userId, q, { sourceId: source.id, topK: 3 });
    const d = top.some((t) => expected.test(t.title));
    const r = withRerank.some((t) => expected.test(t.sectionTitle));
    dense += d ? 1 : 0;
    reranked += r ? 1 : 0;
    console.log(`${d ? "✓" : "✗"} ${r ? "✓" : "✗"}  ${q}  → ${withRerank[0]?.sectionTitle.slice(0, 40)}`);
  }
  console.log(`recall@3 dense ${(dense / QUESTIONS.length).toFixed(2)} | dense+rerank ${(reranked / QUESTIONS.length).toFixed(2)} (${QUESTIONS.length} questions)`);
  process.exit(0);
})();
