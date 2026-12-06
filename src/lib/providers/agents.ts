import { readFileSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { appConfig } from "@/lib/db/schema";
import { env } from "@/lib/env";

/** Bump when prompts/tutor.md or the agent's settings change; the next call recreates the agent. */
export const TUTOR_AGENT_VERSION = "4";

/** ElevenLabs cuts the call here; the prompt has the agent close a few minutes before. */
export const TUTOR_MAX_SECONDS = 20 * 60;

const API = "https://api.elevenlabs.io";

function key(): string {
  const { ELEVENLABS_API_KEY } = env();
  if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set on this service.");
  return ELEVENLABS_API_KEY;
}

async function call<T>(method: string, apiPath: string, body?: object): Promise<T> {
  const response = await fetch(`${API}${apiPath}`, {
    method,
    headers: { "xi-api-key": key(), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const text = (await response.text()).slice(0, 500);
    if (response.status === 401 && text.includes("permission")) {
      throw new Error(`The ElevenLabs API key needs the Agents permissions (read and write) under ElevenLabs → API keys. ${text}`);
    }
    throw new Error(`ElevenLabs ${method} ${apiPath} ${response.status}: ${text}`);
  }
  return (await response.json()) as T;
}

async function config(name: string): Promise<string | null> {
  const [row] = await getDb().select().from(appConfig).where(eq(appConfig.key, name));
  return row?.value ?? null;
}

async function setConfig(name: string, value: string): Promise<void> {
  await getDb()
    .insert(appConfig)
    .values({ key: name, value })
    .onConflictDoUpdate({ target: appConfig.key, set: { value, updatedAt: new Date() } });
}

/**
 * The tutor agent, created once in the user's ElevenLabs account with its two tools: a webhook
 * that saves each answer on this server and a client tool that lets the agent hang up.
 */
export async function ensureTutorAgent(voiceId: string): Promise<string> {
  const existing = await config("tutor_agent_id");
  if (existing && (await config("tutor_agent_version")) === TUTOR_AGENT_VERSION) return existing;

  const base = env().LIBROCAST_BASE_URL;
  // Every webhook gets the call id from the conversation's dynamic variable, never from the model.
  const webhook = (name: string, description: string, path: string, required: string[], properties: Record<string, object>) =>
    call<{ id: string }>("POST", "/v1/convai/tools", {
      tool_config: {
        type: "webhook",
        name,
        description,
        api_schema: {
          url: `${base}${path}`,
          method: "POST",
          request_body_schema: {
            type: "object",
            required: ["call_id", ...required],
            // ElevenLabs allows no description on a property filled from a dynamic variable.
            properties: { call_id: { type: "string", dynamic_variable: "call_id" }, ...properties },
          },
        },
      },
    });
  const recordTool = await webhook("record_result", "Save how the listener did on one topic, right after it is settled.", "/api/tutor/answer", ["concept_id", "rating"], {
    concept_id: { type: "string", description: "The concept id of the topic just settled" },
    rating: { type: "integer", description: "1 could not recall, 2 with hints or partial, 3 correct, 4 easy and could apply or connect" },
    note: { type: "string", description: "What the listener missed or confused, a few words in English; empty if nothing" },
    quiz_item_id: { type: "string", description: "The guide question's quiz item id, if one was used" },
  });
  const searchTool = await webhook(
    "search_book",
    "Search the text of the listener's books for a passage: to quote the author, check a detail, or answer a question about the book.",
    "/api/tutor/search",
    ["query"],
    { query: { type: "string", description: "What to look for, in the book's language, as a short phrase or question" } },
  );
  const historyTool = await webhook(
    "concept_history",
    "How the listener has done on a concept before: level, past answers and the last mistake.",
    "/api/tutor/history",
    ["concept_id"],
    { concept_id: { type: "string", description: "The concept id from the topic list" } },
  );
  const moreTool = await webhook(
    "more_topics",
    "Get more topics when the listener wants to keep going after the planned ones.",
    "/api/tutor/more",
    [],
    {},
  );
  const noteTool = await webhook(
    "save_note",
    "Save a note the listener asks to keep, or an idea of theirs worth keeping, in their words.",
    "/api/tutor/note",
    ["text"],
    { text: { type: "string", description: "The note, in the listener's language" } },
  );
  const endTool = await call<{ id: string }>("POST", "/v1/convai/tools", {
    tool_config: {
      type: "client",
      name: "end_call",
      description: "Hang up after the goodbye, when the review is done or the listener wants to stop.",
      expects_response: false,
      parameters: { type: "object", properties: {} },
    },
  });
  const prompt = readFileSync(path.join(process.cwd(), "prompts", "tutor.md"), "utf8");
  const agent = await call<{ agent_id: string }>("POST", "/v1/convai/agents/create", {
    name: "librocast tutor",
    conversation_config: {
      agent: {
        first_message: "{{first_message}}",
        language: "es",
        prompt: {
          prompt,
          llm: "claude-sonnet-5-5",
          tool_ids: [recordTool.id, searchTool.id, historyTool.id, moreTool.id, noteTool.id, endTool.id],
        },
      },
      tts: { voice_id: voiceId, model_id: "eleven_v4_turbo" },
      conversation: { max_duration_seconds: TUTOR_MAX_SECONDS },
    },
    // Only this server can start a call: the app gets a short-lived token per call.
    platform_settings: { auth: { enable_auth: true } },
  });
  await setConfig("tutor_agent_id", agent.agent_id);
  await setConfig("tutor_agent_version", TUTOR_AGENT_VERSION);
  return agent.agent_id;
}

/** A one-call WebRTC token for the app; the API key never leaves the server. */
export async function conversationToken(agentId: string): Promise<string> {
  const result = await call<{ token: string }>("GET", `/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`);
  return result.token;
}

export type ConversationDetails = {
  status: string;
  metadata?: { call_duration_secs?: number; cost_fiat?: number; termination_reason?: string };
  analysis?: { transcript_summary?: string };
  transcript?: {
    role: "agent" | "user";
    message: string | null;
    time_in_call_secs?: number;
    tool_calls?: { tool_name: string; params_as_json: string }[];
    tool_results?: { tool_name: string; is_error: boolean }[];
  }[];
  conversation_initiation_client_data?: { dynamic_variables?: Record<string, unknown> };
};

export async function conversationDetails(conversationId: string) {
  return call<ConversationDetails>("GET", `/v1/convai/conversations/${encodeURIComponent(conversationId)}`);
}

/** Conversations of the tutor agent started after a time, newest first (one page is plenty). */
export async function recentConversations(since: Date): Promise<{ conversation_id: string }[]> {
  const agentId = await config("tutor_agent_id");
  if (!agentId) return [];
  const query = new URLSearchParams({
    agent_id: agentId,
    call_start_after_unix: String(Math.floor(since.getTime() / 1000) - 60),
    page_size: "30",
  });
  const result = await call<{ conversations: { conversation_id: string }[] }>("GET", `/v1/convai/conversations?${query}`);
  return result.conversations;
}
