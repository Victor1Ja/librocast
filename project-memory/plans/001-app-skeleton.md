---
title: Plan 001 — Next.js skeleton with Postgres, S3 and worker
last_reviewed: 2026-12-02
description: First code in the repo: git init, Next.js app, Drizzle schema, S3 client, pg-boss worker, Dockerfile and docker compose.
topics: [plans, bootstrap, stack]
status: done
date: 2026-12-02
author: agent
---

# Plan 001 — Next.js skeleton with Postgres, S3 and worker

First step listed in the [project status](../README.md#origin-and-status-2026-12-02): put the
stack from [ADR 0004](../decisions/0004-nextjs-postgres-s3.md) in place, running end to end
with `docker compose up`, before any pipeline logic. No feature behavior yet: no auth, no
EPUB handling, no providers.

## Proposed Changes

### Repository

- `[NEW] .git` — `git init` on `main`. Nothing committed by the agent.
- `[NEW] package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs` — Next.js
  (App Router, TypeScript, `output: "standalone"` for a small image).
- `[NEW] .env.example` — every variable in [ENV_VARS](../../docs/ENV_VARS.md) with safe
  local defaults; no real secrets.

### App and libraries

- `[NEW] src/app/` — placeholder home page and `GET /api/health`, which checks Postgres and
  the bucket so compose and Railway health checks have something real to probe.
- `[NEW] src/lib/env.ts` — validated config (zod); fails fast on missing required vars.
- `[NEW] src/lib/db/` — Drizzle client and the v1 schema from
  [ARCHITECTURE](../../docs/ARCHITECTURE.md#data-model-v1-postgres).
- `[NEW] drizzle/` — generated initial migration.
- `[NEW] src/lib/storage/` — S3 client, key helpers matching the documented layout,
  presigned GET.
- `[NEW] worker/index.ts` — runs migrations, starts pg-boss, registers a `ping` job to prove
  the queue works. Pipeline jobs come in later plans.

### Runtime

- `[NEW] Dockerfile` — one image (Node 22 + `ffmpeg`) for `web` and `worker`, different
  commands.
- `[NEW] docker-compose.yml` — `web`, `worker`, `postgres`, `s3`. `caddy` sits behind the
  `https` profile so local runs need no domain.
- `[NEW] Caddyfile` — reverse proxy to `web` on `$LIBROCAST_DOMAIN`.

### Deviation found while implementing

MinIO no longer publishes container images, so the `s3` service runs SeaweedFS and the
worker creates the bucket on start instead of a one-shot `mc` container. Recorded as an
amendment to [ADR 0004](../decisions/0004-nextjs-postgres-s3.md).

## Result (2026-12-02)

`typecheck`, `lint` and `build` clean; `docker compose up --build` brings up all services,
`/api/health` returns `{"db":"ok","s3":"ok"}`, the worker logs migrations applied, bucket
ready and the `ping` job processed.

Out of scope: `railway/railway.ts`, auth, feeds, pipeline stages, providers.

---

## Verification Plan

### Automated tests

- `npm run typecheck` and `npm run lint` — clean.
- `npm run build` — Next.js production build succeeds.
- `docker compose up --build -d` then `curl localhost:3000/api/health` → `{"db":"ok","s3":"ok"}`.
- Worker logs show migrations applied and the `ping` job processed.
- `node scripts/lint-docs.js` — exit 0.

### Manual verification

- Open `http://localhost:3000` and see the placeholder page.

---

## Documentation Compliance Checklist (Required)

- [x] **Glossary:** no new domain terms.
- [x] **Decisions (ADR):** implements [ADR 0004](../decisions/0004-nextjs-postgres-s3.md);
  no new decision.
- [x] **Business Rules:** no change; no DRM, sharing or hosting code.
- [x] **Navigable links:** [ARCHITECTURE](../../docs/ARCHITECTURE.md) and
  [ENV_VARS](../../docs/ENV_VARS.md) updated with the real layout and commands.
