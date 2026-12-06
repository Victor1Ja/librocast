import {
  type AnyPgColumn,
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const bookStatus = pgEnum("book_status", [
  "uploaded",
  "rejected",
  "extracted",
  "awaiting_approval",
  "processing",
  "published",
  "failed",
]);

export const chapterStatus = pgEnum("chapter_status", [
  "extracted",
  "queued",
  "scripting",
  "synthesizing",
  "assembling",
  "published",
  "failed",
]);

export const users = pgTable("users", {
  id: id(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

export const feedCredentials = pgTable(
  "feed_credentials",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    username: text("username").notNull().unique(),
    secretHash: text("secret_hash").notNull(),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [index("feed_credentials_user_idx").on(t.userId)],
);

export const voiceProfiles = pgTable("voice_profiles", {
  id: id(),
  name: text("name").notNull(),
  ttsProvider: text("tts_provider").notNull(),
  hostAName: text("host_a_name").notNull(),
  hostAVoice: text("host_a_voice").notNull(),
  hostBName: text("host_b_name").notNull(),
  hostBVoice: text("host_b_voice").notNull(),
  settings: jsonb("settings").notNull().default({}),
  createdAt: createdAt(),
});

export const books = pgTable(
  "books",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    author: text("author"),
    language: text("language"),
    coverKey: text("cover_key"),
    format: text("format", { enum: ["epub", "pdf"] }),
    sourceSha256: text("source_sha256").notNull(),
    status: bookStatus("status").notNull().default("uploaded"),
    statusDetail: text("status_detail"),
    voiceProfileId: uuid("voice_profile_id").references(() => voiceProfiles.id),
    // Narrative style analysed once per book and fed to every chapter's script prompt.
    style: jsonb("style"),
    // Off gives a plain audiobook feel: no theme music, or no narrative sound effects.
    musicEnabled: boolean("music_enabled").notNull().default(true),
    sfxEnabled: boolean("sfx_enabled").notNull().default(true),
    // Voices designed for this book from its style (ElevenLabs Voice Design); null uses Settings → Hosts.
    hostAVoice: text("host_a_voice"),
    hostBVoice: text("host_b_voice"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("books_user_slug_idx").on(t.userId, t.slug),
    uniqueIndex("books_user_source_idx").on(t.userId, t.sourceSha256),
  ],
);

export const chapters = pgTable(
  "chapters",
  {
    id: id(),
    bookId: uuid("book_id")
      .notNull()
      .references(() => books.id, { onDelete: "cascade" }),
    index: integer("index").notNull(),
    title: text("title").notNull(),
    textKey: text("text_key").notNull(),
    charCount: integer("char_count").notNull(),
    status: chapterStatus("status").notNull().default("extracted"),
    error: text("error"),
    // Episode version the next or current generation produces; earlier versions are kept.
    version: integer("version").notNull().default(1),
    // The one version podcast apps get; chosen on the book page, first episode by default.
    feedEpisodeId: uuid("feed_episode_id").references((): AnyPgColumn => episodes.id, {
      onDelete: "set null",
    }),
    // Set by the release schedule; the episode stays hidden from feeds and the app until then.
    releaseAt: timestamp("release_at", { withTimezone: true }),
    // Front matter, index and the like: never scheduled.
    skipped: boolean("skipped").notNull().default(false),
    // Dialogue length chosen by the adaptive queue; null uses the chapter's default.
    targetChars: integer("target_chars"),
    // Quiz bank for spaced review (plan 007): none → queued → ready | failed.
    quizStatus: text("quiz_status", { enum: ["none", "queued", "ready", "failed"] }).notNull().default("none"),
    quizError: text("quiz_error"),
  },
  (t) => [uniqueIndex("chapters_book_index_idx").on(t.bookId, t.index)],
);

export const episodes = pgTable(
  "episodes",
  {
    id: id(),
    chapterId: uuid("chapter_id")
      .notNull()
      .references(() => chapters.id, { onDelete: "cascade" }),
    version: integer("version").notNull().default(1),
    scriptKey: text("script_key").notNull(),
    audioKey: text("audio_key").notNull(),
    durationS: integer("duration_s").notNull(),
    bytes: bigint("bytes", { mode: "number" }).notNull(),
    promptVersion: text("prompt_version").notNull(),
    // Show notes written with the script, shown as the episode description in podcast apps.
    description: text("description"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("episodes_chapter_version_idx").on(t.chapterId, t.version),
  ],
);

export const costLedger = pgTable(
  "cost_ledger",
  {
    id: id(),
    bookId: uuid("book_id")
      .notNull()
      .references(() => books.id, { onDelete: "cascade" }),
    chapterId: uuid("chapter_id").references(() => chapters.id, {
      onDelete: "cascade",
    }),
    provider: text("provider").notNull(),
    unit: text("unit", { enum: ["chars", "tokens", "seconds"] }).notNull(),
    amount: bigint("amount", { mode: "number" }).notNull(),
    estimatedUsd: numeric("estimated_usd", { precision: 10, scale: 4 }),
    createdAt: createdAt(),
  },
  (t) => [index("cost_ledger_book_idx").on(t.bookId)],
);

export const authFailures = pgTable(
  "auth_failures",
  {
    ip: text("ip").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.ip, t.windowStart] })],
);

/** How the user listens and what the release schedule may do (plan 005). */
export const listeningSettings = pgTable("listening_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  // generic: a podcast app gets a fixed calendar; librocast: the iPhone app gets the adaptive queue.
  mode: text("mode", { enum: ["generic", "librocast"] }).notNull().default("generic"),
  timeZone: text("time_zone").notNull().default("UTC"),
  monthlyBudgetUsd: numeric("monthly_budget_usd", { precision: 8, scale: 2 }).notNull().default("20"),
  releaseTime: text("release_time").notNull().default("07:00"),
  // 0 = Sunday … 6 = Saturday.
  releaseDays: integer("release_days").array().notNull().default([0, 1, 2, 3, 4, 5, 6]),
  episodesPerRelease: integer("episodes_per_release").notNull().default(2),
  waitingCap: integer("waiting_cap").notNull().default(6),
  paused: boolean("paused").notNull().default(false),
  // What the last tick decided and why, shown on the queue page.
  scheduleNote: text("schedule_note"),
  lastTickAt: timestamp("last_tick_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Books in rotation, in priority order (lower first). */
export const queueBooks = pgTable(
  "queue_books",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    bookId: uuid("book_id")
      .notNull()
      .references(() => books.id, { onDelete: "cascade" }),
    priority: integer("priority").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.bookId] })],
);

/** Raw listening history from the player, audio requests and "Mark as listened". */
export const listeningEvents = pgTable(
  "listening_events",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    episodeId: uuid("episode_id")
      .notNull()
      .references(() => episodes.id, { onDelete: "cascade" }),
    source: text("source", { enum: ["player", "audio_request", "manual"] }).notNull(),
    kind: text("kind", { enum: ["started", "progress", "paused", "completed", "downloaded"] }).notNull(),
    positionS: integer("position_s").notNull().default(0),
    device: text("device"),
    // Lets the app resend a batch after a dropped connection without double counting.
    clientEventId: text("client_event_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("listening_events_user_time_idx").on(t.userId, t.occurredAt),
    uniqueIndex("listening_events_client_idx").on(t.userId, t.clientEventId),
  ],
);

/** Where each episode was left and whether it counts as heard; derived from the events. */
export const episodeProgress = pgTable(
  "episode_progress",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    episodeId: uuid("episode_id")
      .notNull()
      .references(() => episodes.id, { onDelete: "cascade" }),
    positionS: integer("position_s").notNull().default(0),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.episodeId] })],
);

export const likes = pgTable(
  "likes",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    episodeId: uuid("episode_id")
      .notNull()
      .references(() => episodes.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.episodeId] })],
);

/** Key ideas of a chapter; spaced review schedules what you know per concept (plan 007). */
export const concepts = pgTable(
  "concepts",
  {
    id: id(),
    chapterId: uuid("chapter_id")
      .notNull()
      .references(() => chapters.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    summary: text("summary").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("concepts_chapter_idx").on(t.chapterId)],
);

/** A spoken question with its reference answer; both are voiced so the phone only plays audio. */
export const quizItems = pgTable(
  "quiz_items",
  {
    id: id(),
    chapterId: uuid("chapter_id")
      .notNull()
      .references(() => chapters.id, { onDelete: "cascade" }),
    conceptId: uuid("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    // What a good answer must contain; used to grade spoken answers.
    rubric: text("rubric").notNull(),
    difficulty: integer("difficulty").notNull(),
    questionAudioKey: text("question_audio_key"),
    answerAudioKey: text("answer_audio_key"),
    promptVersion: text("prompt_version").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("quiz_items_chapter_idx").on(t.chapterId)],
);

/** One answered question: the rating (1 again … 4 easy) is what spaced repetition learns from. */
export const reviewLogs = pgTable(
  "review_logs",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    quizItemId: uuid("quiz_item_id")
      .notNull()
      .references(() => quizItems.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    // The phone's scheduler state after this review, so the web shows the same due dates.
    stability: numeric("stability", { precision: 10, scale: 4 }),
    difficulty: numeric("difficulty", { precision: 6, scale: 4 }),
    dueAt: timestamp("due_at", { withTimezone: true }),
    clientId: text("client_id").notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("review_logs_client_idx").on(t.userId, t.clientId),
    index("review_logs_user_time_idx").on(t.userId, t.reviewedAt),
  ],
);

/** A thought recorded while listening; the server transcribes it once it is uploaded. */
export const voiceNotes = pgTable(
  "voice_notes",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    episodeId: uuid("episode_id").references(() => episodes.id, { onDelete: "set null" }),
    positionS: integer("position_s"),
    // Null for notes the tutor saved from a call: they are text only.
    audioKey: text("audio_key"),
    durationS: integer("duration_s").notNull().default(0),
    transcript: text("transcript"),
    status: text("status", { enum: ["uploaded", "transcribed", "failed"] }).notNull().default("uploaded"),
    clientId: text("client_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("voice_notes_client_idx").on(t.userId, t.clientId)],
);

/** Small settings the server keeps for itself, such as the tutor agent's id. */
export const appConfig = pgTable("app_config", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A tutor call (plan 007): the questions it covers, and the ElevenLabs conversation. The id is
 * handed to the agent and back to the answer webhook, so it works as the call's secret.
 */
export type TutorCallResult = { conceptId: string; rating: number; note: string | null; by: "tutor" | "review" };
export type TutorCallMemory = { pending: string[]; ideas: string[]; interests: string[] };

export const tutorCalls = pgTable(
  "tutor_calls",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    quizItemIds: jsonb("quiz_item_ids").$type<string[]>().notNull(),
    // The concepts this call covers; results for any other concept are refused.
    conceptIds: jsonb("concept_ids").$type<string[]>().notNull().default([]),
    conversationId: text("conversation_id"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    durationS: integer("duration_s"),
    costUsd: numeric("cost_usd", { precision: 10, scale: 4 }),
    summary: text("summary"),
    // Set once the transcript has been read after the call, however the call ended.
    processedAt: timestamp("processed_at", { withTimezone: true }),
    // Each topic's result, in order: saved by the tutor during the call or by the review after it.
    results: jsonb("results").$type<TutorCallResult[]>().notNull().default([]),
    // What the next calls should remember: open threads, the listener's ideas, their interests.
    memory: jsonb("memory").$type<TutorCallMemory>(),
  },
  (t) => [index("tutor_calls_user_idx").on(t.userId, t.startedAt)],
);

/**
 * How well the listener holds each concept: one FSRS card per concept, moved by every quiz
 * answer and every tutor result about it. Drives what the tutor talks about next.
 */
export const conceptMastery = pgTable(
  "concept_mastery",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conceptId: uuid("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    stability: numeric("stability", { precision: 10, scale: 4 }).notNull(),
    difficulty: numeric("difficulty", { precision: 6, scale: 4 }).notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    lastReviewedAt: timestamp("last_reviewed_at", { withTimezone: true }).notNull(),
    reviews: integer("reviews").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    // What the tutor noticed last time (a gap, a confusion), so the next call can start there.
    lastNote: text("last_note"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.conceptId] })],
);

/**
 * Anything the listener learns from (plan 008): a book today; articles, news, videos or a free
 * topic later. Its fragments are what the tutor searches.
 */
export const sources = pgTable(
  "sources",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["book", "article", "news", "video", "topic"] }).notNull(),
    bookId: uuid("book_id").references(() => books.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    author: text("author"),
    language: text("language"),
    url: text("url"),
    // Set when every fragment is embedded with `embeddingModel`; changing the model re-indexes.
    indexedAt: timestamp("indexed_at", { withTimezone: true }),
    embeddingModel: text("embedding_model"),
    createdAt: createdAt(),
  },
  (t) => [index("sources_user_idx").on(t.userId), uniqueIndex("sources_book_idx").on(t.bookId)],
);

export const EMBEDDING_DIMENSIONS = 1024;

/** Searchable fragments of a source, each in its section (chapter, article section, video segment). */
export const ragChunks = pgTable(
  "rag_chunks",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    chapterId: uuid("chapter_id").references(() => chapters.id, { onDelete: "cascade" }),
    sectionIndex: integer("section_index").notNull(),
    sectionTitle: text("section_title").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    // "card": one per source, a summary that answers "what is this book about" questions.
    kind: text("kind", { enum: ["text", "card"] }).notNull().default("text"),
    content: text("content").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }).notNull(),
    embeddingModel: text("embedding_model").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("rag_chunks_user_source_idx").on(t.userId, t.sourceId),
    index("rag_chunks_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);
