---
title: Plan 007 — Offline learning app by 2026-12-24
last_reviewed: 2026-12-06
description: Phased plan for the learning-platform pivot — an offline-first iOS app with quizzes and spaced repetition before the Cuba trip, then the tutor call, daily briefing and voice capture.
topics: [plans, ios, offline, learning, quiz, spaced-repetition]
status: in-progress
date: 2026-12-03
author: agent
---

# Plan 007 — Offline learning app by 2026-12-24

From the author's self-note of 2026-12-03
([vision](../business-rules/learning-platform-vision.md)). Hard date: a usable offline
version on the iPhone before leaving for Cuba (~2026-12-24, about three weeks, very limited
connectivity). Architecture proposed in
[ADR 0010](../decisions/0010-native-app-for-learning.md).

## Phase 0 — research (done 2026-12-04)

- Learning science → [learning research](../business-rules/learning-research.md): retrieval
  practice and spacing are the big levers; passive listening is the weakest mode; the tutor
  must make the listener produce answers. Its design principles apply to every phase below.
- Existing products → [market landscape](../business-rules/market-landscape.md#learning-platforms-researched-2026-12-04):
  NotebookLM is closest but has no spaced-repetition scheduler and is not self-hostable;
  nothing found closes the full loop.
- Services from Cuba (the author's own use while travelling, not a market): Anthropic and
  ElevenLabs block Cuba, Apple has no App Store or iCloud there, GitHub works, Railway is
  unverified. Everything must be on the phone before leaving.

## Phase 1 — must ship before 2026-12-24 (offline core)

### Server (existing Next.js + worker)

- `[NEW]` quiz generation step: for each chapter, the LLM extracts key concepts and writes
  quiz items (question, reference answer, grading rubric, concept, difficulty); ElevenLabs
  voices each question and answer so the phone only plays audio.
- `[MODIFY]` episode script prompt: 1–2 spoken pre-questions at the start, answered in the
  episode, and a short recall check at the end.
- `[NEW]` offline pack API: authenticated JSON manifest of episodes, audio URLs, quiz items
  and concepts; review-log upload endpoint for sync.
- `[MODIFY]` Drizzle schema: `concepts`, `quiz_items`, `review_logs`.

### iOS app (extends the librocast app of [plan 006](./006-iphone-app.md))

- Download the pack while online; play episodes offline with background audio and lock-screen
  controls.
- Daily quiz: pre-rendered question audio; the answer is spoken (SpeechTranscriber,
  on-device) and graded against the reference answer by Foundation Models, or the listener
  answers in their head, hears the answer and self-grades. The grade becomes an FSRS rating
  per concept (swift-fsrs).
- Local recommendation: next item = due reviews first, then the next unheard episode, kept
  short (one episode or a 5-minute quiz per session).
- Voice notes: Action Button or a Control opens the app straight into recording, transcribed
  on-device; lock-screen recording without unlocking is a stretch goal.
- Streak with freeze/repair; no shaming when it breaks.
- Sync review logs and notes when a connection appears.

### Content before leaving

- Generate and download enough material for three weeks (e.g. the rest of *El Príncipe* plus
  one or two more books, with their quiz banks). Estimate cost first.

### Distribution

- Apple Developer Program membership; install a development build from Xcode plus a TestFlight
  build (90 days) as backup. Not free provisioning: it expires after seven days. Turn off
  "Offload Unused Apps".

### Pre-trip checklist

- Apple Intelligence on, device and Siri language matching (required by Foundation Models).
- Spanish and English speech assets downloaded; Premium system voices installed.
- Every episode, question audio and quiz pack downloaded; several days in airplane mode
  without failures.

## Progress (2026-12-06)

Phase 1 built, with as much of the work as possible on the server (the author's choice):

- **Server:** migration 0008 adds `concepts`, `quiz_items` (question, reference answer, rubric,
  difficulty, voiced question and answer), `review_logs` (rating plus the phone's scheduler
  state) and `voice_notes`, and `chapters.quiz_status`. A `chapter.quiz` job runs after every
  published episode: Claude writes 2–5 concepts and 3–8 spoken questions (`prompts/quiz.md`),
  ElevenLabs voices each question (host A) and answer (host B); the model's answer and every
  clip are cached, so retries never pay twice. The book page shows quiz status and a button
  for chapters published before quizzes existed. Quiz cost is part of the chapter estimate.
- **Episodes (prompt v4):** one or two questions for the listener after the hook, answered
  later and pointed out, and a recall check with a pause instead of a plain recap.
- **API:** `GET /api/app/pack` (concepts and questions with signed audio URLs under
  `/quiz-audio/`), `POST /api/app/reviews`, `POST`/`GET /api/app/notes` (upload, then a
  `note.transcribe` job with ElevenLabs Scribe); `GET /api/app/state` also returns the latest
  review schedule. Web: `/notes` with transcripts; the Queue page shows review counts.
- **App:** a **Repaso** tab with FSRS-5 (default weights) on the phone, sessions of up to 20
  (due first, then up to 10 new questions a day, unlocked once the chapter's episode is
  finished), streak with one forgiven day a week; voice notes from the player's microphone or
  the "Grabar nota en librocast" shortcut (Action Button), uploaded when online;
  "Preparar para viaje" downloads every episode and question audio.
- **Decisions taken:** self-grading (hear the answer, rate Again/Hard/Good/Easy) for the trip;
  spoken answers graded on the phone stay a later option. Rubrics are already stored for it.
- **Still needed before the trip:** the paid Apple Developer account and a TestFlight build
  (free installs expire after seven days); choose the books and generate them; a few days in
  airplane mode as the checklist says. Downloads still need the app open.

## Two review modes (decided 2026-12-06)

The author wants two ways to review: the **quiz** (Repaso tab: tap to reveal and rate, fully
offline) for the trip, and a **tutor call** at home, hands-free, with no touching the phone.

- **Tutor call (built 2026-12-06, ahead of phase 2):** an ElevenLabs agent with Claude
  (`claude-sonnet-5-5`, voice of host A, `prompts/tutor.md`), private (`enable_auth`), created
  once by the server and kept in `app_config`. `POST /api/app/tutor/start` picks up to eight
  questions (due first, then new ones from finished chapters), opens a `tutor_calls` row and
  returns a one-call WebRTC token plus dynamic variables (questions with reference answers and
  rubrics, the call id). After each question the agent calls the `record_answer` webhook
  (`POST /api/tutor/answer`, authorised by the unguessable call id, valid two hours), and the
  server schedules it with the same FSRS-5 as the phone (`src/lib/learning/fsrs.ts`), so the
  quiz and the call share one schedule. A client tool `end_call` lets the agent hang up;
  `POST /api/app/tutor/end` stores length, cost and summary.
- **App:** ElevenLabs Swift SDK 4; starts by Siri ("llama a mi tutor en librocast"), the
  Action Button, a button on Repaso, or automatically when an episode ends (setting, off by
  default). During the call an AirPods press hangs up.
- **Requires:** the ElevenLabs key's Agents permissions, and the key on the web service (a
  Railway reference to the worker's).
- **Checked 2026-12-06 in production from the simulator:** agent and tools created, three
  questions picked, call connected and the tutor spoke; a 22-second call cost $0.037 (about
  $0.10 a minute). The app asks for the microphone itself before the SDK does, because
  SDK 4.0.0 crashes when the first permission prompt answers on a background queue. The
  answer webhook has not been exercised by a real conversation yet.

## Review strategy by concept (decided and built 2026-12-06)

The author asked that review cover a subset of everything learned, with a strategy for what to
talk about and an estimate of how well each piece is held.

- **Learned** = concepts of chapters whose episode was finished, plus any concept already
  reviewed. Migration 0010 adds `concept_mastery`: one FSRS card per user and concept, moved
  by every quiz answer about it (app) and every tutor result (call), plus the tutor's last note.
- **Levels** (`src/lib/learning/mastery.ts`, tested): new (never reviewed); fragile (under 70%
  chance of recall today); solid (over 90% today and stability of 21 days or more); progress
  (the rest).
- **Call plan:** eight topics, about half at risk (lowest recall first, or due), a quarter new
  (most recently finished chapters first), a quarter solid to deepen (least recently touched
  first, each with a "connect with" concept from another chapter, preferably another book);
  empty groups lend their slots; chapters interleave.
- **Tutor (agent version 2, `prompts/tutor.md`):** gets each topic's idea, level, goal, last
  note and up to two guide questions, and adapts: new → what stuck; fragile → easy recall with
  hints and the last gap; progress → why/how; solid → apply or connect, opinion with one
  push-back. It may ask its own questions. `record_result` saves a rating and a note per
  concept (and the guide question's schedule when one was used).
- **Seen:** web `/progress` (per book, level and recall); app Repaso → "Tu progreso".

## Tutor tools and source search (built 2026-12-06)

The author asked that the tutor read and write on the server during the call, and for a search
over the books like the one in Integra, ready for articles, news and videos later.

- **Agent version 3** adds webhook tools besides `record_result`: `search_book` (three
  passages with chapter), `concept_history` (level, recall today, last note, recent answers),
  `more_topics` (four more topics when the eight run out) and `save_note` (a note the author
  dictates, shown in Notas). The prompt asks for a short filler line before each tool.
- **Search** follows what worked in Integra: fragments by section with the book and chapter
  as context in the embedded text, one card per source, dense search of 20 then a reranker;
  no full-text hybrid (it lowered recall there). Voyage (`voyage-4`, `rerank-2.5`), chosen by
  the author; indexing costs about $0.01 per book.
- **Source-agnostic:** `sources` has a `kind`; books are the only kind for now. Articles,
  news, YouTube transcripts and free topics are the next plan, together with a memory of what
  each call talked about.
- **Check:** `eval/rag-el-principe.ts` measures recall@3 on 19 questions with and without the
  reranker.

## Calls that end early (built 2026-12-06)

The first long call was cut at ElevenLabs' default 10 minutes, losing the topic in progress
and the summary. The author asked for 20 minutes, for the tutor to close by saying it has
another student waiting, and for every call to be processed however it ends.

- **Agent version 4:** `max_duration_seconds` 1,200. The prompt sees the elapsed time
  (`{{system__call_duration_secs}}`, updated every turn): no new topic after 17 minutes, then
  "tengo otro alumno" and the goodbye. `record_result` also answers with `minutes_left`.
- **After the call:** a `tutor.process` job reads the transcript from ElevenLabs; Claude rates
  the topics that were discussed but not saved and writes a summary for the listener. Calls the
  app never closed are found by their call id among the agent's conversations, from the tick.

## Memory between calls (built 2026-12-06)

The author asked that the next call pick up what was left open and their own ideas, and to
read each call's summary in the app.

- After each call the review also writes three short lists: what was left open, the
  listener's ideas and what they want to explore. Each topic's rating is kept per call too.
- **Agent version 5:** the prompt gets the last three calls (summary and lists). Right after
  the greeting the tutor offers to pick up what was left open, and recalls an idea of theirs
  when a topic connects.
- **App:** Repaso → "Llamadas anteriores": each call with its summary, topics with the same
  words as the quiz buttons, and the three lists; kept on the phone for offline reading.

## Phase 2 — after the trip

- **Tutor call** (conversation mode) with ElevenLabs Agents (Swift SDK, Claude as LLM): recall
  → explain why → apply → opinion, hints rather than answers, anchored to the book text;
  weak concepts go to FSRS. Not while driving.
- Prototype an on-device fallback (Foundation Models) to see if it is good enough offline.
- **Review episodes** generated from concepts that keep failing.
- **Daily briefing** from chosen sources with several viewpoints.
- Attention-span progression: session length that grows with completion streaks.
- Rename the project.

## Out of scope

Video of any kind, Android/desktop apps, sharing or social features, DRM removal.

## Verification Plan

### Automated tests

- `npm run typecheck`, `npm run lint`, `npm run build`; `xcodebuild test` for the app's
  scheduler and pack parsing.

### Manual verification

- Airplane mode for a full day: play, quiz, capture notes, restart the phone, no failures.
- Back online: review logs and notes reach the server.

## Open questions

1. iPhone model and iOS version (Foundation Models needs iOS 26 on an Apple Intelligence
   device: iPhone 15 Pro or later).
2. Which books or topics for the three weeks, and the budget for generating them.
3. Quiz answers: voice with automatic grading, or self-grading (simpler and fully offline)?
4. New name for the project.

## Documentation Compliance Checklist (Required)

- [x] **Glossary:** learning-platform terms added to [terms.md](../glossary/terms.md).
- [x] **Decisions (ADR):** [ADR 0010](../decisions/0010-native-app-for-learning.md)
  (proposed), partially superseding [ADR 0002](../decisions/0002-self-hosted-no-native-apps.md).
- [x] **Business Rules:** [vision](../business-rules/learning-platform-vision.md) recorded;
  [overview](../business-rules/overview.md) rules unchanged and still apply.
- [x] **Navigable links:** relative links to all related files.
