---
title: ADR 0004 — Next.js, Postgres and S3; docker compose or Railway (deployment superseded)
last_reviewed: 2026-12-02
description: Stack and deployment targets for librocast v1.
topics: [decisions, stack, deployment]
status: Accepted — deployment part superseded by ADR 0007
date: 2026-12-01
---

# ADR 0004 — Next.js, Postgres and S3; docker compose or Railway

> The deployment targets below are superseded by
> [ADR 0007 — Railway is the only deployment target](./0007-railway-only-deployment.md).
> The stack (Next.js, worker with pg-boss, Postgres, S3 bucket) still holds.

## Context

The first design used FastAPI, SQLite and the local filesystem on a single host. The author
wants a TypeScript stack that also deploys cleanly to Railway, where each user can run their
own instance in their own account.

## Decision

- **App:** Next.js (App Router, TypeScript) for UI, API, feed and audio routes.
- **Worker:** a Node process from the same codebase and Docker image, consuming jobs with
  `pg-boss` (queue in Postgres, no Redis).
- **Database:** Postgres with Drizzle ORM and migrations.
- **Storage:** S3-compatible bucket, always private (SeaweedFS locally, Railway Bucket on
  Railway; see the amendment below).
- **Deployment:** `docker compose up` (web, worker, postgres, s3, caddy) or Railway via
  `railway/railway.ts` (web, worker, Postgres, Bucket) in the user's own project.

## Consequences

- One language end to end; official TypeScript SDKs for Anthropic and ElevenLabs.
- EPUB parsing and `ffmpeg` run in Node (`ffmpeg` in the image).
- More moving parts than SQLite on disk, but every piece maps to a managed Railway service.
- Self-hosting at home needs a domain and open ports for HTTPS; otherwise use a VPS or Railway.

## Amendment 2026-12-02 — SeaweedFS instead of MinIO

While building the skeleton ([plan 001](../plans/001-app-skeleton.md)), every `minio/minio`
and `minio/mc` image on Docker Hub, including pinned release tags, returned "access denied":
MinIO no longer publishes container images. Local storage uses SeaweedFS
(`chrislusf/seaweedfs`, Apache-2.0, `weed mini`) instead. The app only speaks the S3 API, so
nothing else changes; any S3-compatible server can replace it. Garage and RustFS were also
available; SeaweedFS was picked for its single-command setup and license.

## Rejected alternatives

- FastAPI + SQLite + filesystem: simpler on one box, worse fit for Railway and the author's
  preferred stack.
- Redis/BullMQ queue: an extra service when Postgres can hold the queue.
