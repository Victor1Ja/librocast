---
title: Terms — librocast
last_reviewed: 2026-12-03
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
| Dead time | Commutes, walks and other moments the platform is designed to use. See [vision](../business-rules/learning-platform-vision.md). |
| Podcast mode | The AI teaches material as pre-generated audio (the v1 episodes). |
| Conversation mode | A live "tutor call": the tutor explains, asks for the listener's opinion and follows up by voice. See [ADR 0009](../decisions/0009-native-app-for-learning.md). |
| Concept | A key idea extracted from a chapter; the unit that quizzes and spaced repetition track. |
| Quiz item | A question with its expected answer about one concept. |
| Review | Answering due quiz items; scheduled locally with FSRS spaced repetition. |
| Offline pack | Episodes, quiz items and concepts downloaded to the phone for use without a connection. |
| Daily briefing | A short daily episode on followed topics, presenting several viewpoints. |
| Segment | Audio for one block of dialogue, stored in S3 by content hash so it is never paid twice. |
