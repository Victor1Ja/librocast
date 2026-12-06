import { z } from "zod";
import { toolHistory } from "@/lib/learning/tutor-tools";

const Body = z.object({ call_id: z.uuid(), concept_id: z.uuid() });

/** The tutor's concept_history tool (ElevenLabs webhook). Authorised by the open call's id. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const result = await toolHistory(parsed.data.call_id, parsed.data.concept_id);
  return result ? Response.json(result) : Response.json({ error: "Call not found." }, { status: 404 });
}
