import { z } from "zod";
import { toolSearch } from "@/lib/learning/tutor-tools";

const Body = z.object({ call_id: z.uuid(), query: z.string().min(2).max(500) });

/** The tutor's search_book tool (ElevenLabs webhook). Authorised by the open call's id. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid search." }, { status: 400 });
  const result = await toolSearch(parsed.data.call_id, parsed.data.query).catch((error) => {
    console.error("tutor search:", error);
    return { error: "Search is unavailable right now; continue without quoting." };
  });
  return result ? Response.json(result) : Response.json({ error: "Call not found." }, { status: 404 });
}
