import { authenticateFeed } from "@/lib/auth/feed";
import { latestReviews } from "@/lib/learning/reviews";
import { likedIds, progressFor } from "@/lib/listening/progress";

/** Bookmarks and likes, so a fresh install or a second device picks up where you are. */
export async function GET(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const [progress, liked, reviews] = await Promise.all([progressFor(auth.userId), likedIds(auth.userId), latestReviews(auth.userId)]);
  return Response.json(
    {
      progress: progress.map((p) => ({
        episodeId: p.episodeId,
        position: p.positionS,
        completed: p.completedAt !== null,
        updatedAt: p.updatedAt,
      })),
      likes: liked,
      // The review schedule as the phone last reported it, so a reinstall keeps due dates.
      reviews: reviews.map((r) => ({
        quizItemId: r.quizItemId,
        rating: r.rating,
        stability: r.stability === null ? null : Number(r.stability),
        difficulty: r.difficulty === null ? null : Number(r.difficulty),
        due: r.dueAt,
        at: r.reviewedAt,
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
