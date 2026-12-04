---
title: Plan 005 — Listening modes, librocast player and adaptive queue
last_reviewed: 2026-12-04
description: A user setting picks the listening app. With a generic podcast app, chapters are released on a simple calendar; with librocast's own player, an adaptive queue decides what to generate and when from real listening, to maximise content heard.
topics: [plans, pipeline, scheduling, rss, costs, listening, player]
status: in-progress
date: 2026-12-03
author: agent
---

# Plan 005 — Listening modes, librocast player and adaptive queue

Asked by the author on 2026-12-03:

- chapters should not all appear at once, and there should be chapters of several books to
  hear;
- what is released, and when, should follow the author's listening, to **maximise content
  heard**;
- librocast gets its own podcast player, an iPhone app; it keeps working with generic podcast
  apps;
- a user setting says which app the user listens with: the librocast player gets adaptive
  publishing, a generic app gets a simple calendar.

## Why two modes

Generic podcast apps never report playback over RSS (Apple Podcasts downloads whole files
automatically and streams with deep buffering; analysis of 2026-12-03), so the server cannot
know what was heard. Adapting needs a player we control. Generic apps therefore get a
predictable calendar; the librocast player gets the adaptive queue.

## User setting: listening app

`Settings → Listening`:

- **Generic podcast app** (default today): Apple Podcasts, AntennaPod, Pocket Casts… via the
  private feeds. Releases follow the calendar below.
- **librocast player**: releases follow the adaptive queue. Feeds keep working (the same
  released episodes), so a generic app can still be used occasionally.

Switching is allowed anytime; listening history and the books in rotation are kept.

## Shared: rotation, budget, release gating

- **Books in rotation**, in priority order; chapters go in order within a book; chapters can
  be skipped (front matter, index). Added from the book page ("Add to my queue").
- **Monthly budget**, approved once; nothing scheduled exceeds it and the page says when it
  holds back. Manual "Generate" keeps its own confirmation.
- **Just in time**: a chapter is generated shortly before its release, so dropped books cost
  nothing; `episodes.published_at` is the release time and feeds, the book page and the
  player only show released episodes.
- A worker tick every 15 minutes (pg-boss schedule) runs the mode's policy.

## Mode 1 — generic app: calendar

- Release days and local time (default every day at 07:00), episodes per release (default 2),
  taken round-robin across books in rotation.
- Waiting cap (default 6 released and not marked listened; an episode counts as heard after
  7 days so the calendar never stalls). "Mark as listened" on the web.
- Optional: one combined "My queue" feed so the podcast app shows a single show.

## Mode 2 — librocast player: adaptive queue

**Player**: the librocast iPhone app, modelled on Spotify (home with suggestions, autoplay of
the next suggested episode, AirPods and lock-screen controls, offline downloads); see
[plan 006](./006-iphone-app.md) and [ADR 0009](../decisions/0009-native-iphone-player.md).
It sends listening events to the server, which feed the policy below.

**Policy** — goal: minutes heard per week; guard rails: completion rate, cost per minute
heard, budget.

1. Profile from the last four weeks: minutes per day by weekday, listening windows (e.g.
   weekdays 08:00), typical session length, per book completion and recency.
2. Buffer: keep ready, unheard minutes ≈ expected listening until the next window plus one
   session; above that, generate nothing.
3. Timing: generate so an episode is released about an hour before the window in which the
   buffer would run short.
4. Book choice: engagement (completion, recent listening, prior for new books) + variety +
   the author's priority. A book that keeps being abandoned slows down and is flagged, never
   dropped silently.
5. Episode length moves toward the typical session; long chapters split into parts.
6. Cold start: one episode of each of the top two books every morning until there is data.

## Proposed changes

### Data

- `[NEW]` `listening_settings` — user, mode (`generic` | `librocast`), time zone, monthly
  budget, calendar (days, time, episodes per release, waiting cap), paused.
- `[NEW]` `queue_books` — user, book, priority, active, skipped chapter ids.
- `[NEW]` `listening_events` — episode, source (`player` | `audio_request` | `manual`), kind
  (`started` | `progress` | `completed` | `downloaded`), position, device, time.
- `[MODIFY]` `episodes.published_at` — release time; nullable until released.

### Server

- `[NEW] src/lib/pipeline/calendar.ts` and `src/lib/pipeline/policy.ts` — pure functions
  (due releases, round-robin, buffer, scoring, length target) with tests.
- `[MODIFY] worker/index.ts` — `queue.tick` schedule; `generateChapter` takes `releaseAt` and
  a target length.
- `[MODIFY]` `/audio` route — records `downloaded`/`started` events (hints only).
- `[NEW]` app API (sign-in, home, events, queue) — specified in [plan 006](./006-iphone-app.md).
- `[MODIFY]` feeds — only released episodes; optional combined feed.

### Web

- `[NEW]` `/queue` — books in rotation, budget, mode-specific settings, "next releases and
  why", and a listening view (minutes heard per week, by book, cost per minute heard).
- `[MODIFY]` `/settings` — listening app setting.
- `[MODIFY]` book page — "Add to my queue", "Mark as listened", "Scheduled for…".

## Phases

1. **Foundations**: listening setting, queue of books, budget, release gating, calendar mode,
   "Mark as listened". Usable right away with Apple Podcasts.
2. **Player**: the iPhone app ([plan 006](./006-iphone-app.md)).
3. **Adaptive queue**: profile, buffer, timing, book scoring; then adaptive episode length.

## Decisions for the author

1. Defaults for the calendar (every day 07:00, 2 episodes, cap 6) and the monthly budget.
2. Combined "My queue" feed for generic apps: yes or no.

## Progress (2026-12-04)

Phases 1 and 3 are implemented and deployed; decisions taken with the proposed defaults.

- **Decisions:** calendar every day at 07:00, 2 episodes, at most 6 waiting; monthly budget
  $20 (editable on `/queue`); the combined "My queue" feed exists (`/feeds/my-queue.xml`,
  optional).
- **Data:** migrations 0005–0007 add `listening_settings` (plus the last tick's note),
  `queue_books`, `listening_events`, `episode_progress` (bookmark, heard at 95%), `likes`, and
  `chapters.release_at` / `skipped` / `target_chars`.
- **Worker:** `queue.tick` every 15 minutes (`src/lib/schedule/tick.ts`); rules are pure
  functions in `src/lib/schedule/policy.ts` with tests (`tests/schedule.test.ts`). Chapters are
  queued two hours before a calendar slot; the adaptive mode releases one hour before the
  learned window and keeps the buffer; cold start until three listening days.
- **Gating:** `episodes.published_at` is the release time; feeds, `/api/library` and the app
  only see released episodes. Manual "Generate" still publishes at once.
- **Web:** `/queue` (settings, rotation, next releases, listening per week and book, cost per
  minute heard, the last tick's reasoning); book page: add to queue, mark as listened, skip
  in schedule, "Scheduled for…".
- **Audio requests** are stored as hints (`downloaded` for podcast apps, `started` for the web
  player), once per episode a day; they never move the bookmark.
- **Not done:** splitting long chapters into parts. Adaptive length only shortens the dialogue
  toward the usual session (never below about 3 minutes).

## Verification plan

- `npm test`: calendar due dates across time zones and DST, round-robin, caps and budget
  holds, release gating in feeds, policy decisions from synthetic listening histories.
- `npm run typecheck`, `npm run lint`, `npm run build`, `node scripts/lint-docs.js`.
- Manual: phase 1 with Apple Podcasts for a few days; phase 2 on the author's iPhone (locked
  screen, headphones, offline); phase 3 compares minutes heard and never-played episodes
  week over week.
