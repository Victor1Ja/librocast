---
title: Project Memory — librocast
last_reviewed: 2026-12-03
description: Durable business-context store ("why") for the librocast workspace.
topics: [project-memory, business-context]
---

# Project Memory — librocast

> **Important notice (2026-12-07):** this project must move to post-quantum cryptography. Before touching encryption, signatures or TLS, read [the decision](./decisions/0011-post-quantum-transition.md).

Why the code does what it does for **librocast**. Captures what code cannot: business
rules, decisions, flow diagrams, plans, glossary. Follows `../AGENTS_STANDARD.md`.

## Main rule

Before planning or coding: review this folder; check the request against existing rules,
decisions, diagrams, plans; if it contradicts, **stop and surface it**; save the plan in
[`plans/`](./plans/README.md) before touching code.

## Structure

- [`business-rules/`](./business-rules/README.md) — product, legal/UX, data handling.
- [`decisions/`](./decisions/README.md) — technical/product decisions (ADR format).
- [`diagrams/`](./diagrams/README.md) — flows, architecture, integrations.
- [`plans/`](./plans/README.md) — plans per feature/sprint (link PRs/commits).
- [`glossary/`](./glossary/README.md) — domain terms.

## Origin and status (2026-12-02)

- Designed in a Claude Code conversation on 2026-12-01/02; everything decided there lives in
  this folder and in [`../docs/`](../docs/README.md).
- 2026-12-02: git repository initialized (nothing committed yet) and the app skeleton built
  ([plan 001](./plans/001-app-skeleton.md)): Next.js, Drizzle schema, S3, pg-boss worker,
  Dockerfile and docker compose, verified with `docker compose up`.
- 2026-12-02: docker compose dropped; Railway is the only deployment target
  ([ADR 0007](./decisions/0007-railway-only-deployment.md),
  [plan 002](./plans/002-railway-only.md)). Project defined in `.railway/railway.ts`,
  created in the author's Railway account and deployed; web and worker healthy.
- Slide deck summarizing architecture and decisions (private):
  https://claude.ai/artifact/CKz2mS2EEDjzrdFCxhreAW
- 2026-12-02: functional v1 built ([plan 003](./plans/003-v1-pipeline.md)): login, EPUB and
  PDF upload ([ADR 0008](./decisions/0008-epub-and-pdf-input.md)), cost estimate, dialogue with
  Claude, ElevenLabs voices, private feed, settings. First real episode published and
  subscribed from Apple Podcasts.
- 2026-12-02: expressive scripts, sound design and episode versions in progress
  ([plan 004](./plans/004-expressive-scripts.md)): per-book style analysis, oratory-based
  voice direction, Eleven v4, theme music, sound effects, show notes, version picker.
- 2026-12-02: code on GitHub (`Victor1Ja/librocast`, `main`); Railway web and worker deploy
  from it on every push (`.railway/railway.ts`), replacing `railway up` of the working tree.
- 2026-12-03: pivot recorded from the author's self-note: from "books as podcasts" to a
  personal audio learning platform for dead time (tutor call, quizzes, spaced repetition,
  daily briefing) — [vision](./business-rules/learning-platform-vision.md),
  [ADR 0010](./decisions/0010-native-app-for-learning.md) (proposed),
  [plan 007](./plans/007-offline-learning-app.md). Hard date: offline iOS version before the
  Cuba trip (~2026-12-24).
- Next steps: listen to *El Príncipe* chapter 1 v2 and generate with prompt v3
  ([ADR 0006](./decisions/0006-railway-template-distribution.md) is still proposed).

## Conventions

One topic per file; explain the why; date decisions; relative Markdown links; update in
the same change when business info surfaces.
