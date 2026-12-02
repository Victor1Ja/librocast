---
title: ADR 0005 — Dialogue is the only episode format in v1
last_reviewed: 2026-12-01
description: Every chapter becomes a two-host dialogue voiced with two voices.
topics: [decisions, product, tts]
status: Accepted
date: 2026-12-01
---

# ADR 0005 — Dialogue is the only episode format in v1

## Context

Three formats were considered: two-host dialogue, single-host summary and faithful narration.

## Decision

- v1 produces only **two-host dialogue**: the LLM writes a conversation about each chapter
  and the TTS voices it with two distinct voices.
- ElevenLabs' multi-speaker dialogue endpoint is the default synthesizer; Kokoro (local)
  voices line by line.

## Consequences

- One prompt and one synthesis path to build and tune.
- Faithful narration is out, which also avoids reproducing the full text as audio.
- Summary or narration can return later as new styles without changing the data model much
  (`episodes.prompt_version` already tracks which prompt produced each script).

## Rejected alternatives

- Single-host summary and faithful narration in v1: more surface, less distinctive.
