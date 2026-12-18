import { bookChapters } from "@/lib/agent/books";
import { authenticateAgent } from "@/lib/auth/agent";

/** A book's chapters with status and estimated cost. */
export async function GET(request: Request, ctx: RouteContext<"/api/agent/books/[id]">) {
  const auth = await authenticateAgent(request);
  if (auth instanceof Response) return auth;
  const listing = await bookChapters(auth.userId, (await ctx.params).id);
  if (!listing) return Response.json({ error: "Book not found" }, { status: 404 });
  return Response.json(listing, { headers: { "Cache-Control": "no-store" } });
}
