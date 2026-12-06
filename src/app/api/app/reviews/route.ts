import { z } from "zod";
import { authenticateFeed } from "@/lib/auth/feed";
import { recordReviews } from "@/lib/learning/reviews";

const Body = z.object({
  reviews: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        quizItemId: z.uuid(),
        rating: z.number().int().min(1).max(4),
        stability: z.number().min(0).max(100_000).optional(),
        difficulty: z.number().min(0).max(11).optional(),
        due: z.iso.datetime({ offset: true }).optional(),
        at: z.iso.datetime({ offset: true }),
      }),
    )
    .max(1000),
});

/** Answers from the app's daily review, sent in batches whenever there is a connection. */
export async function POST(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid reviews." }, { status: 400 });
  const stored = await recordReviews(auth.userId, parsed.data.reviews);
  return Response.json({ stored });
}
