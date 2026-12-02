---
title: ADR 0007 — Railway is the only deployment target
last_reviewed: 2026-12-02
description: Drop docker compose, Caddy and the Dockerfile; librocast deploys only to the user's own Railway project, built with Railpack and defined in .railway/railway.ts.
topics: [decisions, deployment, railway]
status: Accepted
date: 2026-12-02
---

# ADR 0007 — Railway is the only deployment target

## Context

[ADR 0004](./0004-nextjs-postgres-s3.md) offered two targets: docker compose (web, worker,
Postgres, a local S3 server and Caddy) and Railway. The compose path was built and verified
in [plan 001](../plans/001-app-skeleton.md), but it carries its own upkeep: a local S3 server
(MinIO stopped publishing images, so it became SeaweedFS), Caddy and certificates, open
ports on a home network, and a second set of docs. The author decided on 2026-12-02 to keep
only Railway.

## Decision

- Railway is the only supported deployment target. Each user deploys into **their own**
  Railway project and account; the [self-hosted rule](../business-rules/overview.md) is
  unchanged.
- Infrastructure is defined in `.railway/railway.ts` (Railway IaC): services `web` and
  `worker`, a Postgres database and a Bucket, with variables wired by reference.
- Builds use Railpack (Railway's default builder) from the repository; no Dockerfile.
  `ffmpeg` is installed at runtime in `worker` through `RAILPACK_DEPLOY_APT_PACKAGES`.
- `docker-compose.yml`, `Caddyfile`, `Dockerfile` and `.dockerignore` are removed.
- Local development runs `next dev` and the worker on the host against a Railway
  environment's Postgres (public URL) and Bucket; there is no local stack.

## Consequences

- One deployment path to document and test; HTTPS and the public domain come from Railway.
- Users who want to run librocast on their own hardware are not supported. The app still
  only needs Postgres and an S3 API, so a community-maintained setup remains possible, but
  the project does not ship or document one.
- Development needs a Railway account and network access; costs of the development
  environment are the developer's.
- Fits [ADR 0006](./0006-railway-template-distribution.md) (template), still proposed.

## Rejected alternatives

- Keep docker compose as a second target: double the docs and maintenance for a path the
  author does not use.
- Keep a Dockerfile on Railway: more control over the image, but Railpack already detects
  Next.js and installs apt packages, with less to maintain.
