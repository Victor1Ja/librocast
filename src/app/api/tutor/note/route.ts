import { z } from "zod";
import { toolNote } from "@/lib/learning/tutor-tools";

const Body = z.object({ call_id: z.uuid(), text: z.string().min(1).max(2000) });

/** The tutor's save_note tool (ElevenLabs webhook): a note the listener asked to keep. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid note." }, { status: 400 });
  const result = await toolNote(parsed.data.call_id, parsed.data.text);
  return result ? Response.json(result) : Response.json({ error: "Call not found." }, { status: 404 });
}
