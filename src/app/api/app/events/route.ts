import { z } from "zod";
import { authenticateFeed } from "@/lib/auth/feed";
import { recordEvents } from "@/lib/listening/progress";

const Body = z.object({
  device: z.string().max(60).optional(),
  events: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        episodeId: z.uuid(),
        kind: z.enum(["started", "progress", "paused", "completed", "downloaded"]),
        position: z.number().min(0).max(86_400),
        at: z.iso.datetime({ offset: true }),
      }),
    )
    .max(500),
});

/** Batched listening events from the iPhone app; resending a batch is harmless. */
export async function POST(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid events." }, { status: 400 });

  const stored = await recordEvents(
    auth.userId,
    "player",
    parsed.data.device ?? null,
    parsed.data.events.map((e) => ({
      clientEventId: e.id,
      episodeId: e.episodeId,
      kind: e.kind,
      positionS: e.position,
      occurredAt: new Date(e.at),
    })),
  );
  return Response.json({ stored });
}
