import { z } from "zod";

const bool = z
  .enum(["true", "false"])
  .default("false")
  .transform((v) => v === "true");

const optional = z
  .string()
  .optional()
  .transform((v) => v || undefined);

const schema = z.object({
  LIBROCAST_BASE_URL: z.url(),
  AUTH_SECRET: z.string().min(32),
  ADMIN_USERNAME: optional,
  ADMIN_PASSWORD: optional,
  DATABASE_URL: z.string().min(1),
  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: bool,
  AUDIO_URL_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  // Other providers are documented alternatives, not implemented yet.
  LLM_PROVIDER: z.enum(["anthropic"]).default("anthropic"),
  LLM_MODEL: z.string().default("claude-sonnet-5-5"),
  ANTHROPIC_API_KEY: optional,
  TTS_PROVIDER: z.enum(["elevenlabs"]).default("elevenlabs"),
  ELEVENLABS_API_KEY: optional,
  ELEVENLABS_MODEL: z.string().default("eleven_v4"),
  ELEVENLABS_USD_PER_1K_CREDITS: z.coerce.number().nonnegative().default(0.2),
  // Book search for the tutor (RAG): Voyage embeddings and reranker.
  VOYAGE_API_KEY: optional,
  VOYAGE_EMBED_MODEL: z.string().default("voyage-4"),
  VOYAGE_RERANK_MODEL: z.string().default("rerank-2.5"),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(1),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(100),
  // Bearer key for /api/agent; the API answers 404 while it is unset.
  AGENT_API_KEY: z
    .string()
    .optional()
    .transform((v) => v || undefined)
    .pipe(z.string().min(32).optional()),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

// Parsed on first use, not at import, so `next build` works without runtime secrets.
export function env(): Env {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
    }
    cached = parsed.data;
  }
  return cached;
}
