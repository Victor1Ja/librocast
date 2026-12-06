/** Fragment size and overlap measured in Integra's RAG (plan 019.1 there): good recall for prose. */
export const MAX_CHARS = 1800;
export const OVERLAP_CHARS = 180;

/**
 * Splits a section into fragments of at most `max` characters along paragraph, then sentence,
 * boundaries; each fragment after the first starts with the end of the previous one so an idea
 * cut at the border is still whole in one of them.
 */
export function chunkText(text: string, max = MAX_CHARS, overlap = OVERLAP_CHARS): string[] {
  const pieces: string[] = [];
  for (const paragraph of text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean)) {
    if (paragraph.length <= max) {
      pieces.push(paragraph);
      continue;
    }
    // A paragraph longer than a fragment is cut at sentence ends, or at spaces as a last resort.
    let current = "";
    for (const sentence of paragraph.match(/[^.!?…]+[.!?…]*\s*/g) ?? [paragraph]) {
      if (current && current.length + sentence.length > max) {
        pieces.push(current.trim());
        current = "";
      }
      let s = sentence;
      while (s.length > max) {
        const cut = s.lastIndexOf(" ", max) > 0 ? s.lastIndexOf(" ", max) : max;
        pieces.push(s.slice(0, cut).trim());
        s = s.slice(cut);
      }
      current += s;
    }
    if (current.trim()) pieces.push(current.trim());
  }

  const chunks: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (current && current.length + piece.length + 2 > max) {
      chunks.push(current);
      const tail = current.slice(-overlap);
      const space = tail.indexOf(" ");
      current = `${space >= 0 ? tail.slice(space + 1) : tail}\n\n${piece}`;
    } else {
      current = current ? `${current}\n\n${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
