---
title: Terms — librocast
last_reviewed: 2026-12-02
description: Canonical definitions of librocast domain terms.
topics: [glossary, terms]
---

# Terms

One entry per term. Keep definitions short and link to the rule or decision that gives the
term meaning.

| Term | Definition |
|------|------------|
| Book | An uploaded DRM-free EPUB or text-based PDF ([ADR 0008](../decisions/0008-epub-and-pdf-input.md)); becomes one podcast show with its own feed. See [ARCHITECTURE](../../docs/ARCHITECTURE.md). |
| Chapter | A unit of the book's text from the EPUB TOC/spine or the PDF bookmarks (or size-based "parts"); becomes one episode. |
| Section | A slice of a very long chapter scripted separately with a running summary. |
| Device | A named feed credential for one podcast app or phone. |
| Episode | The final MP3 for a chapter, published in the book's feed. |
| Script | The two-host dialogue the LLM writes for a chapter: JSON of speaker-tagged lines. See [ADR 0005](../decisions/0005-dialogue-only.md). |
| Host | One of the two speakers in a dialogue (`host_a`, `host_b`), each with a name and a voice. |
| Voice profile | The TTS provider plus the name and voice of each host. |
| Feed credential | A revocable username/password a podcast app uses for HTTP Basic auth; separate from the web login. See [ADR 0003](../decisions/0003-private-rss-basic-auth.md). |
| Segment | Audio for one block of dialogue, stored in S3 by content hash so it is never paid twice. |
