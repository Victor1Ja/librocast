---
title: Learning platform vision — librocast
last_reviewed: 2026-12-04
description: The author's 2026-12-03 pivot from "books as podcasts" to a personal audio learning platform for dead time, with a tutor conversation mode, quizzes, spaced repetition and offline use.
topics: [business-rules, vision, product, learning, offline]
---

# Learning platform vision (2026-12-03)

Source: a voice self-note the author recorded in Granola on 2026-12-03 (Spanish, partly
mis-transcribed; interpreted here, not quoted). Status: **direction, not yet decided** — the
decisions it implies are proposed in [ADR 0010](../decisions/0010-native-app-for-learning.md)
and scheduled in [plan 007](../plans/007-offline-learning-app.md).

## Why the pivot

After listening to two or three chapters of *El Príncipe* in the background, the author
remembered little of it. Passive listening while the brain is elsewhere does not build
long-term memory. The goal was never "a podcast" but **learning by ear**: a platform that
optimizes the author's own learning process using **dead time** — metro, bus, walking.

The name *librocast* no longer fits once the content is not only books; renaming is open.

## Who it is for

Still the author alone ([overview](./overview.md) stays in force: personal use, self-hosted,
own keys, open source under GPL). Selling it is explicitly "later, maybe"; if that ever
happens, the target markets would be **Spain or the US**. Cuba is only where the author will
be travelling, not a market (clarified by the author on 2026-12-04).

## Core modes

| Mode | What happens | Needs |
|------|--------------|-------|
| **Podcast mode** | The AI teaches the material (what v1 already produces). | Pre-generated audio; works offline. |
| **Conversation mode** ("tutor call") | Like a phone call: the tutor explains, then asks "what do you think about…?"; the author answers out loud, asks questions, digs into gaps (e.g. European history behind Machiavelli). | Microphone, real-time speech in and out (ElevenLabs real-time voice is the candidate); a native app. |

Active recall and giving opinions are the point: they are what should turn listening into
long-term memory.

## Features named in the note

- **Daily quiz** on what was learned ("Spotify meets Duolingo"): focus on weak or uncertain
  topics, not strong ones; failed items trigger reminders and dedicated review episodes
  (**spaced repetition**).
- **Daily personal briefing**: one short episode a day on topics the author follows, with
  **several viewpoints** — no single ideological slant, neither left- nor right-only.
- **Short sessions** to use the reward of finishing something, then **gradually lengthen
  attention span** as a design goal. Research found no evidence that attention can be
  trained this way; longer sessions stay as a habit feature
  ([learning research](./learning-research.md)).
- **Quick capture**: start a note or a topic by voice without unlocking the phone; ideally
  instead of Siri, with a custom wake word ("Hey Arthur" was floated). See constraints below.

## Product constraints

- **Audio and the app are the tools.** Avoid screen time.
- **Video deprioritized.** If ever added: widescreen, old-YouTube style, personal content
  only. **Never Reels/vertical short-form.**
- **Offline is required.** The author travels to Cuba around 2026-12-24 for about three weeks
  with very limited connectivity, so a usable offline version is needed by then, including a
  small **local recommendation module** (choose what to play or review next without the
  server).
- Research done on 2026-12-04: [learning research](./learning-research.md) (design
  principles) and [market landscape](./market-landscape.md#learning-platforms-researched-2026-12-04).

## Known limits to design around

- iOS does not let third-party apps replace Siri or listen for a custom wake word in the
  background. Realistic routes: App Shortcuts invoked through Siri, the Action Button, Lock
  Screen / Control Center controls, Back Tap.
- Real-time conversation needs a network connection unless it runs on-device (see
  [ADR 0010](../decisions/0010-native-app-for-learning.md)).
- The daily briefing uses third-party news text: summaries for personal listening only, never
  republished ([private libraries](./overview.md#rule-private-libraries)).
