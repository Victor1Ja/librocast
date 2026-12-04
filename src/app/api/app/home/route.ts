import { authenticateFeed } from "@/lib/auth/feed";
import { suggestions } from "@/lib/schedule/tick";

/** "Para ti" on the app's home and what autoplay continues with when a queue ends. */
export async function GET(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const { episodeIds, flaggedBookIds } = await suggestions(auth.userId);
  return Response.json({ suggestions: episodeIds, flaggedBooks: flaggedBookIds }, { headers: { "Cache-Control": "private, no-store" } });
}
