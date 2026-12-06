import { authenticateFeed } from "@/lib/auth/feed";
import { masteryView } from "@/lib/learning/progress-view";

/** How well each learned concept is held, for the app's Repaso tab. */
export async function GET(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  return Response.json({ concepts: await masteryView(auth.userId) }, { headers: { "Cache-Control": "private, no-store" } });
}
