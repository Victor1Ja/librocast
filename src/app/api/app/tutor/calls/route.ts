import { and, desc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { authenticateFeed } from "@/lib/auth/feed";
import { getDb } from "@/lib/db/client";
import { concepts, tutorCalls } from "@/lib/db/schema";
import { MIN_CALL_SECONDS } from "@/lib/learning/tutor";

/** Past tutor calls with their summary and topics, for the app; only calls already processed. */
export async function GET(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const calls = await db
    .select()
    .from(tutorCalls)
    .where(
      and(
        eq(tutorCalls.userId, auth.userId),
        isNotNull(tutorCalls.processedAt),
        isNotNull(tutorCalls.summary),
        gte(tutorCalls.durationS, MIN_CALL_SECONDS),
      ),
    )
    .orderBy(desc(tutorCalls.startedAt))
    .limit(30);
  const ids = [...new Set(calls.flatMap((c) => c.results.map((r) => r.conceptId)))];
  const names = ids.length ? await db.select({ id: concepts.id, name: concepts.name }).from(concepts).where(inArray(concepts.id, ids)) : [];
  const body = calls.map((c) => ({
    id: c.id,
    startedAt: c.startedAt.toISOString(),
    durationS: c.durationS ?? 0,
    summary: c.summary,
    pending: c.memory?.pending ?? [],
    ideas: c.memory?.ideas ?? [],
    interests: c.memory?.interests ?? [],
    // The last result per topic: a topic can be revisited in the same call.
    topics: [...new Map(c.results.map((r) => [r.conceptId, r])).values()].map((r) => ({
      name: names.find((n) => n.id === r.conceptId)?.name ?? "",
      rating: r.rating,
    })),
  }));
  return Response.json({ calls: body }, { headers: { "Cache-Control": "private, no-store" } });
}
