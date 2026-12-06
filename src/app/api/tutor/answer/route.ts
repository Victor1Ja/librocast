import { z } from "zod";
import { recordTutorResult } from "@/lib/learning/tutor";

const Body = z.object({
  call_id: z.uuid(),
  concept_id: z.uuid(),
  rating: z.coerce.number().int().min(1).max(4),
  note: z.string().max(500).optional(),
  // The model may send an empty string when it used no guide question.
  quiz_item_id: z.union([z.uuid(), z.literal("")]).optional(),
});

/**
 * Webhook the ElevenLabs tutor calls after each topic. The call id (random, valid for two
 * hours, bound to that call's questions) is what authorises it; the agent fills it in from a
 * dynamic variable, not from the conversation.
 */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "Invalid answer." }, { status: 400 });
  const d = parsed.data;
  const saved = await recordTutorResult(d.call_id, d.concept_id, d.rating, d.note ?? null, d.quiz_item_id || null);
  if (!saved) return Response.json({ ok: false }, { status: 404 });
  // The agent also sees the time in its prompt; this is a second reminder after each topic.
  return Response.json({ ok: true, minutes_left: saved.minutesLeft });
}
