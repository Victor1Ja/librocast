---
title: Architecture — librocast
last_reviewed: 2026-12-02
description: Components, processing pipeline, data model, feed delivery, UI and deployment of librocast v1 (Next.js, Postgres, S3, Railway).
topics: [docs, architecture, pipeline, rss, deployment]
---

# Architecture

librocast turns DRM-free ebooks you own into a private podcast: an LLM writes a two-host
dialogue per chapter, a TTS engine voices it, and the episodes are published as a
password-protected RSS feed that any podcast app can subscribe to. It is **self-hosted
only** — every install belongs to one person or household, with their own API keys. See
[business rules](../project-memory/business-rules/overview.md) for the legal guardrails and
[ADR 0004](../project-memory/decisions/0004-nextjs-postgres-s3.md) for the stack.

## Goals and non-goals

| Goals (v1) | Non-goals |
|---|---|
| Upload an EPUB or PDF, get one dialogue episode per chapter | Native mobile/desktop apps (podcast apps do the listening) |
| Private feed, HTTP Basic auth over HTTPS | Any public/hosted instance, multi-tenant SaaS |
| Deploys to the user's own Railway project (`.railway/railway.ts`) | Sharing, public feeds, discovery, social features |
| Pluggable LLM and TTS (cloud or local) | DRM removal of any kind |
| Cost estimate before spending credits; resumable jobs | Summary or narration styles (v1 is dialogue only) |

## Components

```mermaid
flowchart LR
  subgraph Deploy["Your Railway project"]
    Web["web (Next.js)<br/>UI · API · feed · audio"]
    Worker["worker (Node)<br/>pipeline jobs"]
    PG[("Postgres<br/>data + job queue")]
    S3[("S3 bucket<br/>books · scripts · audio")]
  end
  Browser["Browser<br/>(upload, status)"] -->|HTTPS + session| Web
  Podcasts["Podcast app<br/>(Apple Podcasts, AntennaPod…)"] -->|HTTPS + Basic auth| Web
  Podcasts -.->|presigned audio URL| S3
  Web --> PG
  Web --> S3
  Worker --> PG
  Worker --> S3
  Worker -->|script| LLM["LLM<br/>Claude · OpenAI-compatible · Ollama"]
  Worker -->|dialogue audio| TTS["TTS<br/>ElevenLabs · Kokoro (local)"]
```

| Component | Responsibility |
|---|---|
| **web** | Next.js (App Router, TypeScript): server-rendered UI, route handlers for the API, the RSS feeds and the audio endpoint, auth. Never calls LLM/TTS itself. |
| **worker** | Node process from the same codebase and image, started with a different command. On start it applies Drizzle migrations, then consumes jobs with `pg-boss` (a Postgres-backed queue) and runs the pipeline. Concurrency 1 by default. |
| **Postgres** | All metadata (Drizzle ORM + migrations), the job queue (pg-boss schema) and the cost ledger. |
| **S3 bucket** | Private, S3-compatible object storage: a Railway Bucket. Never public; audio is served through short-lived presigned URLs. |
| **Providers** | Adapters behind `LLMProvider` and `TTSProvider`. Users bring their own keys or run local models. |

There is no Tailscale and no tunnel: the only protection is HTTPS plus Basic auth
([ADR 0003](../project-memory/decisions/0003-private-rss-basic-auth.md)), so the deployment
must have a public HTTPS address, which Railway provides.

## Processing pipeline

Each chapter is processed independently, so one failure never blocks the rest. Every stage is
**idempotent and resumable**: outputs are written to S3 under deterministic keys and checked
before re-running.

```mermaid
stateDiagram-v2
  [*] --> uploaded
  uploaded --> rejected: DRM / invalid file
  uploaded --> extracted
  extracted --> awaiting_approval: cost estimate shown
  awaiting_approval --> scripting: user confirms
  scripting --> synthesizing
  synthesizing --> assembling
  assembling --> published
  scripting --> failed
  synthesizing --> failed
  failed --> scripting: retry
```

1. **Validate.** The format comes from the magic bytes (EPUB or PDF,
   [ADR 0008](../project-memory/decisions/0008-epub-and-pdf-input.md)). EPUBs with DRM are
   rejected: Adobe ADEPT (`META-INF/rights.xml`), Apple FairPlay (`META-INF/sinf.xml`), Readium
   LCP (`META-INF/license.lcpl`), or any `encryption.xml` entry that is not IDPF/Adobe *font
   obfuscation* (not DRM, allowed). PDFs with an encryption dictionary (even owner-password
   only) and PDFs without a text layer are rejected. No decryption code exists anywhere.
2. **Extract** (job `book.ingest`, `src/lib/pipeline/epub.ts` and `pdf.ts`).
   - EPUB: unzip with limits, parse the OPF spine and nav/NCX TOC; spine items without a TOC
     entry continue the previous chapter; XHTML to plain text; cover and metadata.
   - PDF: text per page with pdf.js (`unpdf`); running heads and page numbers removed; chapters
     from the bookmarks, or ~25,000-character parts at page boundaries without them.
   - Both: chapters under 1,500 characters are folded into a neighbour.
3. **Estimate** (`estimate.ts`). Dialogue ≈ 60% of the chapter (3,000–14,000 characters) →
   LLM tokens, voice credits (1 per character) and up to the book's cap of 3-second sound
   effects (40 credits per second) → USD per chapter. The book's first episode also carries
   the style analysis and the 90-second theme (about 900 credits per minute). Credits are
   converted with `ELEVENLABS_USD_PER_1K_CREDITS`. Nothing is spent until the user selects
   chapters and confirms. Actual spend is written to `cost_ledger`.
4. **Script** (job `chapter.generate`). Once per book, Claude reads excerpts from up to five
   chapters and records how the book tells its story (`books.style`: genre, register,
   narrative voice, emotional range, pace, delivery direction, emphasis moments, a palette of
   ElevenLabs audio tags) with `prompts/style.md`. Then it writes the dialogue as
   structured output (zod schema) with `prompts/dialogue.md`, which turns that style plus
   oratory techniques (pauses, emphasis, signposting, vocal variety) into tags and
   punctuation v3 performs ([plan 004](../project-memory/plans/004-expressive-scripts.md)). Chapters over 120,000 characters are
   scripted in sections with a running summary. Requests opt into server-side refusal
   fallbacks.
5. **Synthesize.** Sound-effect lines (`speaker: "sfx"`) become 3-second ElevenLabs sound
   effects cached by description. The host lines between them are cut into blocks of at most 2,000 characters (ElevenLabs'
   limit for `POST /v1/text-to-dialogue/with-timestamps`), each sent with the two host voices. Block audio is
   stored in S3 under `sha256(provider, model, language, lines)`, so retries never pay twice,
   with the start and end of each line beside it (`.timings.json`).
6. **Assemble.** `ffmpeg` concatenates speech and effects, adds the book's theme (composed
   once with ElevenLabs Music from `style.music_brief`) as a 6 s intro, a ducked bed under
   the voices and an 8 s outro, loudness-normalizes to −16 LUFS, encodes MP3 stereo 128 kbps,
   writes ID3 tags and cover art. The probed length of each segment, scaled to the joined
   speech and shifted by the intro, places every line in the episode: the transcript
   (`{n}.transcript.json`: speaker, name, text, start, end) that the app shows as lyrics.
7. **Publish.** The episode is stored with its show notes. A chapter's first episode goes in
   the feed; later versions wait until the user picks "Put in feed" on the book page
   (`chapters.feed_episode_id`).

### Dialogue script

```json
{
  "chapter_id": "…",
  "language": "es",
  "hosts": { "host_a": "Ana", "host_b": "Leo" },
  "prompt_version": "2",
  "style": { "genre": "…", "pace": "measured", "tag_palette": ["[thoughtful]", "…"] },
  "lines": [
    { "speaker": "host_a", "text": "…" },
    { "speaker": "host_b", "text": "…" }
  ]
}
```

Two hosts debate the chapter in ~10–15 minutes: each defends an opposite reading of its
central question and they rarely agree, while the facts stay faithful to the text. The prompt (`prompts/dialogue.md`) is
versioned and its version is stored with each script, so episodes can be regenerated
deliberately ([ADR 0005](../project-memory/decisions/0005-dialogue-only.md)). "New version" on a
published chapter bumps `chapters.version` and produces a fresh script and episode; earlier
versions are kept; the feed carries the one the user chose, titled "Chapter (v2)" and so on.

### Storage layout (S3 keys)

```
books/{bookId}/source              # original upload, EPUB or PDF
books/{bookId}/cover.{jpg|png}
books/{bookId}/chapters/{n}/text.txt
books/{bookId}/chapters/{n}/script.v{prompt}.json      # episode version 1
books/{bookId}/chapters/{n}/script.v{prompt}.e{v}.json # episode version v > 1
segments/{sha256}.mp3                                  # dialogue blocks and sound effects
segments/{sha256}.timings.json                         # when each line of a block is spoken
books/{bookId}/music/theme.mp3                         # the book's theme
books/{bookId}/episodes/{n}.mp3                        # version 1
books/{bookId}/episodes/{n}.v{v}.mp3                   # version v > 1
books/{bookId}/episodes/{n}[.v{v}].transcript.json     # lines with start and end, for lyrics
```

## Feed delivery

- **One feed per book.** The book is the show; each chapter is an episode.
- `GET /feeds/{bookSlug}.xml` — RSS 2.0 with the `itunes` namespace: `itunes:type=serial`,
  `itunes:episode`, stable `guid`, `itunes:block=Yes`, cover, enclosure `length`. Episode
  descriptions state the audio is AI-generated.
- `GET /covers/{bookId}.{jpg|png}` — artwork, same auth (or the web session).
- `GET /audio/{episodeId}.mp3?k=…` — checks the `k` token (or Basic auth, or the web session
  for the in-page player), then answers `302` to a presigned S3 URL. Apple Podcasts does not
  send Basic auth for enclosures, so the feed signs each audio URL with an HMAC
  (`AUTH_SECRET`) bound to the device credential and the episode; revoking the device
  invalidates it. The redirect goes to a presigned S3 URL
  valid for a short time. S3 handles `Range` requests (seeking, resumable downloads) and the
  web process never streams audio.
- **iPhone app** ([plan 006](../project-memory/plans/006-iphone-app.md)):
  `POST /api/app/sign-in` exchanges the web username and password for a new feed credential
  (rate-limited like the web login); `GET /api/library` lists the device's books (feed and
  cover URLs, episode count, newest first) with the same Basic auth as the feeds.
- **Release schedule** ([plan 005](../project-memory/plans/005-listening-schedule.md)): a
  worker tick every 15 minutes queues chapters with a `release_at`; `published_at` is the
  release time and every reader (feeds, `/api/library`, the app) filters on it.
  `/feeds/my-queue.xml` combines the books in rotation.
- **Learning (plan 007):** after each episode a `chapter.quiz` job writes and voices the
  chapter's questions; `GET /api/app/pack` hands them to the app with signed
  `/quiz-audio/{item}-{q|a}.mp3` URLs; `POST /api/app/reviews` stores answers;
  `POST /api/app/notes` takes voice notes, transcribed by a `note.transcribe` job.
- **Tutor call (plan 007):** `POST /api/app/tutor/start` creates the ElevenLabs agent on
  first use and returns a one-call token; the agent reports each answer to
  `POST /api/tutor/answer`; `POST /api/app/tutor/end` closes the call. During the call the
  agent can also read: `/api/tutor/search` (book passages), `/api/tutor/history` (how a concept
  went before), `/api/tutor/more` (more topics) and write `/api/tutor/note`. Every tool is
  authorised by the call id, valid two hours. Calls last at most 20 minutes. After every call a
  `tutor.process` job reads the transcript (a minute after hang-up, or from the 15-minute tick
  for calls the app never closed): it rates topics discussed but not saved, and writes the
  summary, length and cost, plus what the next calls should remember. The next call's prompt
  gets the last three calls' summaries and memory; `GET /api/app/tutor/calls` lists them for
  the app. Needs `ELEVENLABS_API_KEY` and `VOYAGE_API_KEY`
  on the web service as well.
- **Source search (RAG):** after ingest a `source.index` job splits each chapter into
  fragments (1,800 characters, 180 overlap), adds one card per source, embeds them with
  Voyage and stores them in `rag_chunks` (pgvector, HNSW cosine). A search takes the 20 nearest
  fragments of the user's sources and reranks them. Sources are not tied to books, so
  articles or transcripts can be added later as other kinds.
- **App listening API:** `POST /api/app/events`, `GET /api/app/state`, `PUT /api/app/likes`,
  `GET /api/app/home` (suggestions), all with the device's Basic auth.
- **Transcript (lyrics):** `GET /api/app/episodes/{id}/transcript` returns the episode's lines
  with start and end times. Episodes made before transcripts answer `202` the first time and
  enqueue `episode.transcript`, which rebuilds the voicing plan from the stored script and
  times it with the cached segments (no new TTS). Blocks voiced before timings were stored
  get their lines spread by text length and snapped to the block's silences; since sentence
  pauses are as long as turn changes, the job then hears the episode once with ElevenLabs
  Scribe (word timestamps, about $0.04 for 6 minutes, in the cost ledger as `elevenlabs-stt`)
  and starts each line at its first words. Measured on two real episodes: every line matched,
  where the estimate alone was off by up to 5 s. Lines not found keep the estimate and the
  transcript says `exact: false`.
- **Agent API:** for scripts and coding agents, with `Authorization: Bearer $AGENT_API_KEY`
  (off while the variable is unset). `GET /api/agent/books` lists books;
  `GET /api/agent/books/{id}` lists chapters with status and estimated cost;
  `POST /api/agent/books/{id}/generate` with `{"chapters": [8], "mode": "generate" |
  "new-version", "maxUsd": 2}` queues chapters by index and refuses when the estimate exceeds
  `maxUsd`. The key acts as the first user (v1 has one) and failures share the login rate limit.
- **Auth:** both endpoints require HTTP Basic auth over HTTPS. Feed credentials are separate
  from the web login: random passwords, one per device, stored hashed, revocable in the UI.
  Failed attempts (feed, audio and web login) are rate-limited per client IP with lockout
  (counters in Postgres). The IP comes from Railway's `X-Real-IP`, never from the
  client-controlled `X-Forwarded-For`.

## Data model (v1, Postgres)

| Table | Key fields |
|---|---|
| `users` | id, username, password_hash (scrypt) — web login; v1 expects one user, created from `ADMIN_*` on first login |
| `feed_credentials` | id, user_id, label ("iPhone"), username, secret_hash (SHA-256 of 32 random bytes), created_at, revoked_at, last_used_at |
| `books` | id, user_id, slug, title, author, language, format (epub/pdf), cover_key, source_sha256, status, status_detail, voice_profile_id, style (jsonb), music_enabled, sfx_enabled, host_a_voice, host_b_voice (designed for the book) |
| `chapters` | id, book_id, index, title, text_key, char_count, status, error, version, feed_episode_id, release_at, skipped, target_chars, quiz_status, quiz_error |
| `episodes` | id, chapter_id, version (unique per chapter), script_key, audio_key, duration_s, bytes, prompt_version, description (show notes), published_at |
| `voice_profiles` | id, name, tts_provider, host_a_name, host_a_voice, host_b_name, host_b_voice, settings |
| `cost_ledger` | id, book_id, chapter_id, provider, unit (chars/tokens), amount, estimated_usd, created_at |
| `auth_failures` | ip, window_start, count — rate limiting |
| `listening_settings` | user_id, mode (generic/librocast), time_zone, monthly_budget_usd, release_time, release_days, episodes_per_release, waiting_cap, paused, schedule_note, last_tick_at |
| `queue_books` | user_id, book_id, priority, active — books in rotation |
| `listening_events` | id, user_id, episode_id, source (player/audio_request/manual), kind, position_s, device, client_event_id, occurred_at |
| `episode_progress` | user_id, episode_id, position_s, completed_at (heard at 95%), updated_at |
| `likes` | user_id, episode_id, created_at |
| `concepts` | id, chapter_id, name, summary |
| `quiz_items` | id, chapter_id, concept_id, question, answer, rubric, difficulty, question_audio_key, answer_audio_key, prompt_version |
| `review_logs` | id, user_id, quiz_item_id, rating (1–4), stability, difficulty, due_at, client_id, reviewed_at |
| `concept_mastery` | user_id, concept_id, stability, difficulty, due_at, last_reviewed_at, reviews, lapses, last_note |
| `tutor_calls` | id (the call's secret), user_id, quiz_item_ids, concept_ids, conversation_id, started_at, ended_at, duration_s, cost_usd, summary, processed_at, results (each topic's rating), memory (left open, the listener's ideas, interests) |
| `app_config` | key, value — e.g. the tutor agent's id and version |
| `voice_notes` | id, user_id, episode_id, position_s, audio_key (null for notes the tutor saved), duration_s, transcript, status, client_id, recorded_at |
| `sources` | id, user_id, kind (book for now), book_id, title, author, language, url, indexed_at, embedding_model |
| `rag_chunks` | id, user_id, source_id, chapter_id, section_index, section_title, chunk_index, kind (text/card), content, embedding vector(1024), embedding_model |

Jobs live in pg-boss's own schema.

## Providers

| Interface | Default | Alternatives |
|---|---|---|
| `writeDialogue` (`src/lib/providers/llm.ts`) | Anthropic Claude (`claude-sonnet-5-5`) | Planned, not built: OpenAI-compatible endpoints, Ollama |
| `synthesizeBlock` (`src/lib/providers/tts.ts`) | ElevenLabs `text-to-dialogue` (`eleven_v4`) | Planned, not built: Kokoro (local) |
| `embed`, `rerank` (`src/lib/providers/voyage.ts`) | Voyage `voyage-4`, `rerank-2.5` | — |

Default voices are two premade ElevenLabs voices; Settings changes host names and voice IDs.

## Deployment

Railway is the only target ([ADR 0007](../project-memory/decisions/0007-railway-only-deployment.md)).
`.railway/railway.ts` (Railway Infrastructure as Code) defines the whole project in the
user's own Railway account:

| Resource | Build / start | Notes |
|---|---|---|
| `web` | GitHub `main`; Railpack, `npm run build` / `npm start` | Healthcheck `/api/health`; Railway domain gives HTTPS (custom domain optional) |
| `worker` | GitHub `main`; Railpack, `npm run typecheck` / `npm run worker` | `ffmpeg` installed via `RAILPACK_DEPLOY_APT_PACKAGES`; no public domain |
| `postgres` | Railway Postgres | `DATABASE_URL` referenced by both services |
| `media` | Railway Bucket (`ams`) | S3 credentials referenced as `S3_*` variables |

Secrets (`AUTH_SECRET`, admin credentials, provider keys) are never in source: the IaC file
marks them `preserve()` and the user sets them as Railway variables. Configuration reference:
[ENV_VARS.md](./ENV_VARS.md). Each Railway project belongs to the user who deploys it — the
project never operates an instance.

Both services take their code from the GitHub repository named in `.railway/railway.ts`
(`github("Victor1Ja/librocast", { branch: "main" })`): every push to `main` redeploys web
and worker. The worker applies database migrations on start. Railway's GitHub app must have
access to the repository; a fork changes the repository name there. Watch paths skip the
deploy when a push only touches `project-memory/`, `docs/`, root Markdown files, `tests/`,
`.railway/` (applied with `railway config apply`, not by deploying) or `ios/`.

```bash
railway link                 # or: railway init --name librocast
railway config plan          # review
railway config apply         # create services, database and bucket
railway domain --service web # generated HTTPS domain (not managed by IaC)
railway variable set AUTH_SECRET=... ADMIN_USERNAME=... ADMIN_PASSWORD=... --service web
git push origin main         # web and worker deploy from GitHub
```

`railway up --service <name>` still uploads the local working tree for a one-off deploy, but
the next push to `main` replaces it.

## Security

- Secrets only via env (`.env` gitignored; `.env.example` documents them; Railway variables).
- Upload limits (size, entry count, total uncompressed size) against zip bombs; reject zip
  entries with absolute paths or `..`; XML parsed with entity expansion disabled.
- Bucket private; presigned URLs short-lived and only issued after Basic auth.
- Web UI: `Secure`/`HttpOnly`/`SameSite=Lax` session cookie, CSRF protection on mutations,
  login rate-limited, `frame-ancestors 'none'`, `nosniff`, `no-referrer` and HSTS headers.
- Feed/audio: constant-time credential comparison, rate limiting, no credentials in logs.

## Repository layout

Entries marked *(planned)* do not exist yet.

```
src/
  app/                 # Next.js App Router: UI pages, api/health, api/library, api/app/*; queue/; feeds/, covers/, audio/
  lib/
    env.ts             # validated configuration (zod), parsed on first use
    db/                # Drizzle schema + client
    storage/           # S3 client, key helpers, presigning
    auth/              # (planned) web session, feed Basic auth, rate limiting
    pipeline/          # (planned) validate, extract, estimate, script, synthesize, assemble, publish
    providers/         # (planned) llm/ and tts/ adapters
    feed/              # (planned) RSS rendering
worker/index.ts        # migrations, pg-boss consumer
drizzle/               # generated migrations (`npm run db:generate`)
prompts/dialogue.md    # (planned)
.railway/railway.ts    # Railway project: web, worker, postgres, bucket
```

### Local development

There is no local stack: the app runs on the host against a Railway development
environment's Postgres (its public URL) and bucket.

```bash
cp .env.example .env   # fill in from `railway variables` and `railway bucket credentials`
npm run worker         # applies migrations, processes jobs
npm run dev            # http://localhost:3000
```

`/api/health` answers `{"db":"ok","s3":"ok"}` once Postgres and the bucket are reachable.
Schema changes: edit `src/lib/db/schema.ts`, run `npm run db:generate`, and the worker
applies the new migration on its next start.

## Web UI

Server-rendered pages with server actions; plain CSS (`src/app/globals.css`), light and dark.
Patterns borrowed from NotebookLM, ElevenLabs Studio, Audiobookshelf and private-podcast hosts
(Castopod, Transistor): cost inside the action button, per-device feed credentials shown once.

- **Login** — single user.
- **Library** (`/`) — drop zone with upload progress; cover grid with chapter and published
  counts; badges only for books that need attention.
- **Book** (`/books/{id}`) — chapter table with words, estimated cost and status; sticky action
  bar "Generate N episodes ($X)" with a confirm; in-page player and retry; "Listen in your
  podcast app" box with the feed URL and app instructions; refreshes itself while jobs run.
- **Settings** — podcast-app devices (create shows the password once, revoke, last used) and
  the two hosts.

## Open questions

- Does Apple Podcasts send Basic-auth credentials (and follow the 302) when downloading
  enclosures? First spike verifies; fallback is a signed, expiring token in the enclosure URL.
- How 2,000-character ElevenLabs block seams sound in long episodes.
- Chapter detection quality across real-world EPUBs and PDFs (TOC vs. spine mismatches,
  PDFs without bookmarks).
