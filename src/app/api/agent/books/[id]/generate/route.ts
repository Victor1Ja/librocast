import { z } from "zod";
import { generateChapters } from "@/lib/agent/books";
import { authenticateAgent } from "@/lib/auth/agent";

const body = z.object({
  chapters: z.array(z.number().int().nonnegative()).min(1).max(50),
  mode: z.enum(["generate", "new-version"]).default("generate"),
  maxUsd: z.number().positive(),
});

/** Queues chapters by index: the API twin of "Generate", "Retry" and "New version". */
export async function POST(request: Request, ctx: RouteContext<"/api/agent/books/[id]/generate">) {
  const auth = await authenticateAgent(request);
  if (auth instanceof Response) return auth;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: z.prettifyError(parsed.error) }, { status: 400 });
  const { chapters, mode, maxUsd } = parsed.data;
  const result = await generateChapters(auth.userId, (await ctx.params).id, chapters, mode, maxUsd);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ queued: result.queued, usd: result.usd }, { status: 202 });
}
