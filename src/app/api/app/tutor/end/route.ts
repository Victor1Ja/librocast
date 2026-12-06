import { z } from "zod";
import { authenticateFeed } from "@/lib/auth/feed";
import { endTutorCall } from "@/lib/learning/tutor";

const Body = z.object({ callId: z.uuid(), conversationId: z.string().max(200).nullable().optional() });

export async function POST(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid call." }, { status: 400 });
  await endTutorCall(auth.userId, parsed.data.callId, parsed.data.conversationId ?? null);
  return new Response(null, { status: 204 });
}
