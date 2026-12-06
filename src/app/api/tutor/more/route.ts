import { z } from "zod";
import { moreTopics } from "@/lib/learning/tutor";

const Body = z.object({ call_id: z.uuid() });

/** The tutor's more_topics tool (ElevenLabs webhook): extends the call with four more topics. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const result = await moreTopics(parsed.data.call_id);
  return result ? Response.json({ topics: result.brief, count: result.count }) : Response.json({ error: "Call not found." }, { status: 404 });
}
