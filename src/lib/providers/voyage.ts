import { env } from "@/lib/env";
import { EMBEDDING_DIMENSIONS } from "@/lib/db/schema";

const API = "https://api.voyageai.com/v1";
/** Voyage accepts up to 1,000 inputs a request; smaller batches keep each request well under its token cap. */
const BATCH = 64;

function key(): string {
  const { VOYAGE_API_KEY } = env();
  if (!VOYAGE_API_KEY) throw new Error("VOYAGE_API_KEY is not set on this service.");
  return VOYAGE_API_KEY;
}

async function post<T>(path: string, body: object): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    // Rate limits are short; a few patient retries beat failing a whole book.
    if (response.status === 429 && attempt < 4) {
      await new Promise((r) => setTimeout(r, 2_000 * (attempt + 1)));
      continue;
    }
    if (!response.ok) throw new Error(`Voyage ${path} ${response.status}: ${(await response.text()).slice(0, 300)}`);
    return (await response.json()) as T;
  }
}

/** Embeddings for stored fragments ("document") or for a search ("query"); Voyage tunes each side. */
export async function embed(texts: string[], inputType: "document" | "query"): Promise<{ vectors: number[][]; tokens: number; model: string }> {
  const { VOYAGE_EMBED_MODEL } = env();
  const vectors: number[][] = [];
  let tokens = 0;
  for (let i = 0; i < texts.length; i += BATCH) {
    const result = await post<{ data: { embedding: number[]; index: number }[]; usage: { total_tokens: number } }>("/embeddings", {
      input: texts.slice(i, i + BATCH),
      model: VOYAGE_EMBED_MODEL,
      input_type: inputType,
      output_dimension: EMBEDDING_DIMENSIONS,
    });
    for (const d of result.data.sort((a, b) => a.index - b.index)) vectors.push(d.embedding);
    tokens += result.usage.total_tokens;
  }
  return { vectors, tokens, model: VOYAGE_EMBED_MODEL };
}

/** Indices of `documents` ordered by relevance to `query`, best first. */
export async function rerank(query: string, documents: string[], topK: number): Promise<{ index: number; score: number }[]> {
  if (documents.length === 0) return [];
  const { VOYAGE_RERANK_MODEL } = env();
  const result = await post<{ data: { index: number; relevance_score: number }[] }>("/rerank", {
    query,
    documents,
    model: VOYAGE_RERANK_MODEL,
    top_k: Math.min(topK, documents.length),
    truncation: true,
  });
  return result.data.map((d) => ({ index: d.index, score: d.relevance_score }));
}
