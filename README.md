# librocast

**Turn the DRM-free ebooks you own into a private, two-host podcast: one episode per
chapter, in your own podcast app.**

Upload an EPUB or PDF → Claude studies how the book tells its story and writes a
conversation for each chapter you approve → ElevenLabs performs it with two directed voices,
the book's own theme music and a few sound effects → episodes land in a password-protected
RSS feed in Apple Podcasts, AntennaPod or any podcast app.

I built it for myself, and I built it the way I like to work: **agentic development**. A
coding agent (Claude Code) wrote most of the code while I directed it. That meant
deciding what to build and what not to, setting the guardrails, keeping the project's memory
and checking every result against reality. Designed and shipped to production with real
episodes on 1–2 December 2026.

[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
![Next.js 16](https://img.shields.io/badge/Next.js-16-black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Claude](https://img.shields.io/badge/LLM-Claude-d97757)
![ElevenLabs](https://img.shields.io/badge/voices-ElevenLabs%20v4-111)
![Railway](https://img.shields.io/badge/deploy-Railway-8a05ff)

## Sample output

The app made this script for the Dedication of Machiavelli's *The Prince*, from W. K.
Marriott's public-domain translation. Here is an excerpt with the audio tags the two AI
voices perform (ElevenLabs Eleven v4):

```text
host_b: It's only five paragraphs, but there's a nice puzzle in it. Everyone brings a
        prince horses and jewels. What does a man bring when all he owns is what he knows?
host_a: [curious] Start with the custom, then. Why does he open with horses?
host_b: Because that's how courtiers won favor. [...] So you see horses, arms, cloth of
        gold, precious stones.
host_a: [dry] Basically a very expensive handshake.
host_b: [chuckles] Yes. And the prince here is Lorenzo de' Medici.
```

## See it

| Library | A book: chapters, cost estimate, versions |
|---|---|
| ![Library with an uploaded book](docs/media/screenshot-library.png) | ![Book page with chapter costs, a published episode and two chapters selected](docs/media/screenshot-book.png) |

<p align="center"><img src="docs/media/screenshot-feed.png" alt="Private feed box with podcast app instructions" width="600"></p>

The book page estimates the cost of each chapter before anything is spent. In the
screenshot, two chapters are selected for $2.78. Published episodes play in the page, and
"New version" regenerates a chapter. The feed box gives the private RSS address, which
podcast apps open with a username and password for each device.

---

## How it was built: agentic development

The interesting part of this repository is not only the app but how the work is organised
so that an AI agent can build it reliably and a human can review it.

### 1. A memory the agent reads before touching code

- **[`AGENTS.md`](AGENTS.md)** and **[`AGENTS_STANDARD.md`](AGENTS_STANDARD.md)** set the
  agent's ground rules:
  - the reading order before any change
  - no commits or deploys without my OK
  - comments that explain *why*
  - never any DRM-removal code
  - how to validate the docs
- **[`project-memory/`](project-memory/README.md)** keeps the *why* that code can't carry:
  - [business and legal rules](project-memory/business-rules/overview.md): personal use only, the private-copy exception, DRM-protected files rejected
  - [9 architecture decision records](project-memory/decisions/README.md)
  - a [glossary](project-memory/glossary/terms.md)
  - a [market scan](project-memory/business-rules/market-landscape.md)
- **Plan before code.** Every larger change starts as a plan in
  [`project-memory/plans/`](project-memory/plans/README.md), with its verification steps and
  a progress log. Examples: [plan 003, the v1 pipeline](project-memory/plans/003-v1-pipeline.md)
  and [plan 004, expressive scripts](project-memory/plans/004-expressive-scripts.md).
- Docs have front matter and relative links, and `node scripts/lint-docs.js` keeps them
  valid.

### 2. Research before prompts

The script prompts are not guesswork. For [plan 004](project-memory/plans/004-expressive-scripts.md)
parallel sub-agents researched two things:

- **ElevenLabs' current docs.** This found that Eleven v4 had replaced v3 for dialogue,
  which audio tags exist, and that SSML pauses don't work.
- **Oratory and audio storytelling** (Quintilian, NPR training, conversation research).

The findings became explicit, cited writing rules in [`prompts/dialogue.md`](prompts/dialogue.md):

- one idea per sentence and one stressed word per idea
- pauses before the key point
- reactions that answer the content instead of an echo host
- a tag budget

### 3. Two-stage generation with structured output

1. Once per book, [`prompts/style.md`](prompts/style.md) has Claude act as a producer and
   describe how the book sounds: register, narrative voice, pace, emotional peaks, which
   tags fit, the theme music brief and how much sound design suits it.
2. For each chapter, Claude writes the dialogue as **schema-validated JSON** (zod). Every
   script records the prompt version and the style it used, so episodes are reproducible
   and comparable.

### 4. Verification against reality, not "it compiles"

- 22 unit tests cover extraction, the feed, auth, the estimate and storage keys, alongside
  typecheck, lint and a production build.
- Ingestion was smoke-tested **inside the production container** with sample EPUB and PDF
  files.
- The first real chapter was generated end to end, played from the feed and subscribed in
  Apple Podcasts.
- Version 2 of that chapter got a **quality review**:
  - the script read against the source text
  - the audio transcribed with ElevenLabs Scribe, to confirm no tag was read aloud
  - loudness measured with ffmpeg EBU R128 (−17.2 LUFS, no silences over 1.2 s)

  The review found weak spots (generic "Exacto." reactions, a −0.8 dBFS peak). Each one
  became a prompt change or a limiter, and is documented in the plan.
- The music ducking was **tuned by measurement**: test audio put the bed about 18 dB under
  the voice.

### 5. Guardrails for an agent with production access

- Infrastructure as code in [`.railway/railway.ts`](.railway/railway.ts). The agent runs
  `railway config plan`, and applying or deploying needs my explicit OK.
- Secrets never live in the repository. The config marks them as preserved and they are
  set in Railway.
- AI-assisted commits carry an `Assisted-by:` trailer.

---

## What the app does

| | |
|---|---|
| **Ingest** | EPUB (OPF spine plus navigation titles, cover) and PDF (bookmarks to chapters, or size-based parts). Rejects DRM, encrypted PDFs, scans and zip bombs. |
| **Estimate first** | Cost per chapter for Claude tokens, voice credits and sound effects, plus a one-time cost per book for the style analysis and theme. Nothing is spent until you approve. |
| **Script** | Two hosts who both explain and both ask, faithful to the chapter, directed with ElevenLabs audio tags, pauses and emphasis. Long chapters are written in sections with a running summary. |
| **Voice and sound** | ElevenLabs text-to-dialogue (Eleven v4) in blocks of at most 2,000 characters, cached by content hash so a retry never pays twice. A 90-second theme per book (ElevenLabs Music) and a few three-second effects. |
| **Mix** | ffmpeg: theme intro and outro, sidechain-ducked bed, loudness at −16 LUFS, limiter, stereo MP3 with ID3 tags and cover art. |
| **Publish** | Private RSS 2.0 feed with iTunes tags and `itunes:block`, show notes and an AI-generated label. Credentials per device with rate limiting; the audio is served through presigned URLs. |
| **Versions** | Regenerate a chapter as v2 or v3, compare them in the browser and choose which one podcast apps get. |

## Architecture

```mermaid
flowchart LR
  subgraph Railway["Your Railway project"]
    Web["web · Next.js 16<br/>UI · API · feed · audio"]
    Worker["worker · Node<br/>pipeline jobs (pg-boss)"]
    PG[("Postgres<br/>data + queue")]
    S3[("Bucket<br/>books · scripts · audio")]
  end
  Browser -->|session| Web
  Podcasts["Podcast app"] -->|Basic auth| Web
  Podcasts -.->|presigned URL| S3
  Web --> PG & S3
  Worker --> PG & S3
  Worker -->|style + dialogue| Claude
  Worker -->|voices · music · SFX| ElevenLabs
  Worker -->|mix| ffmpeg
```

The job flow is upload → extract → estimate → approve → style (once per book) → script →
voice → mix → publish. It is idempotent at every step: each stage looks for its stored
output before paying for it again. The details are in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

**Stack:** TypeScript · Next.js 16 (App Router, server actions) · React 19 · Postgres with
Drizzle ORM and migrations · pg-boss · S3 (AWS SDK) · Anthropic SDK (structured output)
· ElevenLabs (dialogue, music, sound effects) · ffmpeg · zod · Vitest · Railway (Railpack,
infrastructure as code, deploys from GitHub).

## Repository map

| Path | What's there |
|---|---|
| [`project-memory/`](project-memory/README.md) | Rules, decisions, plans, glossary: the agent's memory |
| [`docs/`](docs/README.md) | Current technical state: architecture, environment variables |
| [`prompts/`](prompts) | The versioned LLM prompts |
| `src/lib/pipeline/` | Extraction, estimate, jobs, ffmpeg mix |
| `src/lib/providers/` | Claude, ElevenLabs voice, music and effects |
| `src/app/` | Web UI, feed, audio and API routes |
| `worker/` | The job runner, which applies migrations on start |
| `.railway/railway.ts` | The whole deployment as code |

## Run your own

librocast runs only in a [Railway](https://railway.com) project you own, with your own
Anthropic and ElevenLabs keys. Set up the project with `railway config plan` and
`railway config apply`, then set the secrets. After that, every push to `main` deploys.
The steps are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#deployment) and the variables
in [docs/ENV_VARS.md](docs/ENV_VARS.md).

```bash
npm install
npm test && npm run typecheck && npm run lint && npm run build
node scripts/lint-docs.js
```

## Principles

- **Self-hosted only.** Your own Railway project and your own API keys. There is no hosted
  instance and there never will be.
- **Personal use only.** It is for books you own and for your own listening. There are no
  public feeds and no sharing.
- **No DRM removal.** Protected files are rejected. Please don't open issues or pull
  requests about circumventing DRM.

These rules exist for legal reasons explained in
[project-memory/business-rules](project-memory/business-rules/overview.md).

## License

[GPL-3.0-or-later](LICENSE).
