import { listBooks } from "@/lib/agent/books";
import { authenticateAgent } from "@/lib/auth/agent";

/** Books of the instance owner, for scripts and coding agents. */
export async function GET(request: Request) {
  const auth = await authenticateAgent(request);
  if (auth instanceof Response) return auth;
  return Response.json({ books: await listBooks(auth.userId) }, { headers: { "Cache-Control": "no-store" } });
}
