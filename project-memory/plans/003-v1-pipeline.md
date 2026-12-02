---
title: Plan 003 — Functional v1 — upload to private podcast feed
last_reviewed: 2026-12-02
description: Web login, EPUB and PDF ingestion, cost estimate, dialogue script with Claude, ElevenLabs dialogue synthesis, ffmpeg assembly, private RSS feed and audio endpoint.
topics: [plans, pipeline, auth, rss, pdf]
status: done
date: 2026-12-02
author: agent
---

# Plan 003 — Functional v1 — upload to private podcast feed

Goal set by the author on 2026-12-02: "continue until there is a functional version", and
accept **PDF as well as EPUB** ([ADR 0008](../decisions/0008-epub-and-pdf-input.md)). Done
means: on the Railway deployment, log in, upload a book, see the estimate, approve, and
subscribe to the feed in a podcast app that plays the generated episodes.

Follows the pipeline in [ARCHITECTURE](../../docs/ARCHITECTURE.md#processing-pipeline),
[ADR 0003](../decisions/0003-private-rss-basic-auth.md) (feed auth),
[ADR 0005](../decisions/0005-dialogue-only.md) (dialogue only) and the
[business rules](../business-rules/overview.md) (DRM rejected, `itunes:block`, AI label).

## Proposed Changes

### Auth

- `[NEW] src/lib/auth/password.ts` — scrypt hashing (Node `crypto`, no native module) and
  constant-time verify.
- `[NEW] src/lib/auth/session.ts` — HMAC-signed session cookie (`AUTH_SECRET`), `Secure`,
  `HttpOnly`, `SameSite=Lax`; `requireUser()` for pages and route handlers. Mutations go
  through server actions (Next.js checks `Origin`) or same-origin route handlers.
- `[NEW] src/lib/auth/bootstrap.ts` — first user from `ADMIN_USERNAME`/`ADMIN_PASSWORD`.
- `[NEW] src/lib/auth/feed.ts` — Basic auth for feed/audio: random per-device credentials,
  SHA-256 of a 32-byte secret, rate limit + lockout in `auth_failures`.

### Ingestion

- `[NEW] src/lib/pipeline/epub.ts` — zip limits (size, entries, uncompressed total, no `..`),
  DRM detection, OPF spine + nav/NCX titles, XHTML to text, merge tiny items, cover.
- `[NEW] src/lib/pipeline/pdf.ts` — reject encrypted PDFs and PDFs without a text layer;
  chapters from the outline (bookmarks) mapped to page ranges, else fixed-size page groups.
- `[NEW] src/lib/pipeline/estimate.ts` — characters and tokens per chapter → cost.
- Upload `POST /api/books` streams the file to the bucket; job `book.ingest` extracts.

### Generation

- `[NEW] src/lib/providers/llm.ts` — Anthropic SDK, structured output (zod) for the dialogue
  JSON; long chapters split into sections with a running summary.
- `[NEW] src/lib/providers/tts.ts` — ElevenLabs `POST /v1/text-to-dialogue`, blocks of at
  most 2,000 characters, cached in S3 by content hash.
- `[NEW] src/lib/pipeline/assemble.ts` — ffmpeg concat, loudness −16 LUFS, MP3 mono 96 kbps,
  ID3 + cover, duration via ffprobe.
- Job `chapter.generate` per approved chapter: script → synthesize → assemble → publish.

### Delivery and UI

- `[NEW] src/app/feeds/[slug]/route.ts` — RSS 2.0 + iTunes tags, `itunes:block=Yes`,
  AI-generated label.
- `[NEW] src/app/audio/[episodeId]/route.ts` — Basic auth → 302 to presigned URL.
- Pages: login, library + upload, book (chapters, estimate, approve, progress, feed URL),
  settings (feed credentials, hosts and voices).

### Tests

- `vitest` for EPUB/PDF extraction (fixtures built in the test), DRM detection, feed XML,
  password and feed-credential hashing, dialogue block splitting.

Out of scope for this plan: OpenAI-compatible/Ollama LLMs and Kokoro TTS (documented as
alternatives; `LLM_PROVIDER`/`TTS_PROVIDER` accept only `anthropic`/`elevenlabs` for now),
OCR for scanned PDFs.

---

## Verification Plan

### Automated tests

- `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

### Manual verification

- On Railway with the author's own API keys: upload a short DRM-free EPUB and a PDF,
  approve one chapter each, confirm the episode plays from the feed in a podcast app.

---

## Documentation Compliance Checklist (Required)

- [x] **Glossary:** "Book" now covers PDF; added "Section" and "Device".
- [x] **Decisions (ADR):** [ADR 0008](../decisions/0008-epub-and-pdf-input.md).
- [x] **Business Rules:** DRM rule extended to encrypted PDFs.
- [x] **Navigable links:** ARCHITECTURE (pipeline, data model, UI), ENV_VARS updated.

## Progress (2026-12-02)

- Built as planned. Web passwords use scrypt instead of argon2 (Node standard library, no
  native module); UI follows research on NotebookLM, ElevenLabs Studio, Audiobookshelf and
  private-podcast hosts (see [ARCHITECTURE](../../docs/ARCHITECTURE.md#web-ui)).
- `npm test` (20 tests), typecheck, lint and build pass. Deployed to Railway: health 200,
  feed and audio answer 401 without credentials, and ingestion inside the worker container
  produced the expected chapters for a sample EPUB (TOC titles, cover) and PDF (bookmarks).
- First real chapter (El Príncipe, EPUB, chapter 1) published end to end on Railway: 3 min 39 s
  episode, feed lists it, audio route redirects to the stored MP3. The first try failed because
  the default host voice was not available to the author's ElevenLabs account; defaults are now
  premade voices (Sarah, George) and a missing voice points the user to Settings → Hosts.
- 2026-12-02: the author subscribed to the feed from Apple Podcasts. Plan done; voice quality
  continues in [plan 004](./004-expressive-scripts.md).
