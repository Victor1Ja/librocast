import { eq } from "drizzle-orm";
import { authenticateFeed } from "@/lib/auth/feed";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { books } from "@/lib/db/schema";
import { presignGet } from "@/lib/storage/s3";

const UUID = /^[0-9a-f-]{36}$/;

// Covers are shown in the web UI (session) and in podcast apps (feed credentials).
export async function GET(request: Request, ctx: RouteContext<"/covers/[file]">) {
  const user = await currentUser();
  const auth = user ? { userId: user.id } : await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const { userId } = auth;

  const id = (await ctx.params).file.replace(/\.(jpg|png)$/, "");
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const [book] = await getDb().select().from(books).where(eq(books.id, id));
  if (!book?.coverKey || book.userId !== userId) return new Response("Not found", { status: 404 });

  return new Response(null, {
    status: 302,
    headers: { Location: await presignGet(book.coverKey), "Cache-Control": "private, max-age=300" },
  });
}
