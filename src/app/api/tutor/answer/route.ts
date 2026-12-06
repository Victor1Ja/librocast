import { z } from "zod";
import { recordTutorAnswer } from "@/lib/learning/tutor";

const Body = z.object({
  call_id: z.uuid(),
  quiz_item_id: z.uuid(),
  rating: z.coerce.number().int().min(1).max(4),
  note: z.string().max(500).optional(),
});

/**
 * Webhook the ElevenLabs tutor calls after each question. The call id (random, valid for two
 * hours, bound to that call's questions) is what authorises it; the agent fills it in from a
 * dynamic variable, not from the conversation.
 */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "Invalid answer." }, { status: 400 });
  const ok = await recordTutorAnswer(parsed.data.call_id, parsed.data.quiz_item_id, parsed.data.rating);
  return Response.json({ ok }, { status: ok ? 200 : 404 });
}
