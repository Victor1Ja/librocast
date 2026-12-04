import { authenticateFeed } from "@/lib/auth/feed";
import { likedIds, progressFor } from "@/lib/listening/progress";

/** Bookmarks and likes, so a fresh install or a second device picks up where you are. */
export async function GET(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const [progress, liked] = await Promise.all([progressFor(auth.userId), likedIds(auth.userId)]);
  return Response.json(
    {
      progress: progress.map((p) => ({
        episodeId: p.episodeId,
        position: p.positionS,
        completed: p.completedAt !== null,
        updatedAt: p.updatedAt,
      })),
      likes: liked,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
