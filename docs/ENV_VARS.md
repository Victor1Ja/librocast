---
title: Environment Variables — librocast
last_reviewed: 2026-12-18
description: Environment variables used across librocast.
topics: [docs, env]
---

# Environment Variables

Never commit real values. On Railway, [`.railway/railway.ts`](../.railway/railway.ts) wires
the database and bucket variables into these names by reference; secrets are set as Railway
variables. For local development copy `.env.example` to `.env`. See
[ARCHITECTURE.md](./ARCHITECTURE.md) for how each component uses them.

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `LIBROCAST_BASE_URL` | yes | — | Public HTTPS origin used in feed and enclosure URLs; on Railway `https://${{web.RAILWAY_PUBLIC_DOMAIN}}` |
| `AUTH_SECRET` | yes | — | Signs session cookies and CSRF tokens |
| `ADMIN_USERNAME` | first login | — | Creates the first web user if none exists |
| `ADMIN_PASSWORD` | first run | — | Password for that user (hashed on first run) |
| `DATABASE_URL` | yes | — | Postgres connection string |
| `S3_ENDPOINT` | yes | — | Bucket S3 endpoint (Railway: `media.ENDPOINT`) |
| `S3_REGION` | no | `auto` | Bucket region |
| `S3_BUCKET` | yes | — | Bucket name |
| `S3_ACCESS_KEY_ID` | yes | — | Bucket credentials |
| `S3_SECRET_ACCESS_KEY` | yes | — | Bucket credentials |
| `S3_FORCE_PATH_STYLE` | no | `false` | Railway Buckets use virtual-hosted URLs; only older buckets need `true` |
| `AUDIO_URL_TTL_SECONDS` | no | `3600` | Lifetime of presigned audio URLs |
| `LLM_PROVIDER` | no | `anthropic` | Only `anthropic` is implemented |
| `LLM_MODEL` | no | `claude-sonnet-5-5` | Model id for the chosen provider |
| `ANTHROPIC_API_KEY` | worker | — | User's own key; set on the `worker` service |
| `TTS_PROVIDER` | no | `elevenlabs` | Only `elevenlabs` is implemented |
| `ELEVENLABS_API_KEY` | worker | — | User's own key; set on the `worker` service |
| `VOYAGE_API_KEY` | worker | — | User's own key for embeddings and rerank (source search); set on the `worker` service, referenced by `web`. Without it nothing is indexed and the tutor's `search_book` says search is unavailable |
| `VOYAGE_EMBED_MODEL` | no | `voyage-4` | Embedding model (1024 dimensions); stored per chunk, so a change re-indexes |
| `VOYAGE_RERANK_MODEL` | no | `rerank-2.5` | Reranker applied to the nearest fragments |
| `ELEVENLABS_MODEL` | no | `eleven_v4` | Model for `text-to-dialogue` (ElevenLabs recommends v4 for dialogue; `eleven_v3` still works) |
| `ELEVENLABS_USD_PER_1K_CREDITS` | no | `0.20` | Price of 1,000 ElevenLabs credits on your plan (about $0.165–0.20). Turns voice (1 credit/character), sound effects (40/second) and music (about 900/minute) into the dollar estimate and the cost ledger |
| `WORKER_CONCURRENCY` | no | `1` | Parallel pipeline jobs |
| `MAX_UPLOAD_MB` | no | `100` | Upload size limit |
| `AGENT_API_KEY` | no | — | Bearer key (32+ characters) for `/api/agent/*`, so scripts and coding agents can list books and queue chapters; set on `web`. Unset turns the API off (404) |
| `RAILPACK_NODE_VERSION` | Railway | `22` | Node version Railpack builds with |
| `RAILPACK_DEPLOY_APT_PACKAGES` | worker | `ffmpeg` | Runtime apt packages for the worker |
