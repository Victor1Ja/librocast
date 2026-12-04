import { z } from "zod";
import { authenticateFeed } from "@/lib/auth/feed";
import { setLiked } from "@/lib/listening/progress";

const Body = z.object({ episodeId: z.uuid(), liked: z.boolean() });

export async function PUT(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid like." }, { status: 400 });
  try {
    await setLiked(auth.userId, parsed.data.episodeId, parsed.data.liked);
  } catch {
    return Response.json({ error: "Episode not found." }, { status: 404 });
  }
  return new Response(null, { status: 204 });
}
