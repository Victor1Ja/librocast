import { authenticateFeed } from "@/lib/auth/feed";
import { startTutorCall } from "@/lib/learning/tutor";

/** Starts a tutor call: picks the questions and returns a one-call token for the app. */
export async function POST(request: Request) {
  const auth = await authenticateFeed(request);
  if (auth instanceof Response) return auth;
  try {
    const call = await startTutorCall(auth.userId);
    if (!call) return Response.json({ error: "Nothing to review yet: finish an episode that has questions." }, { status: 409 });
    return Response.json(call, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("tutor start:", error);
    return Response.json({ error: error instanceof Error ? error.message : "Could not start the call." }, { status: 502 });
  }
}
