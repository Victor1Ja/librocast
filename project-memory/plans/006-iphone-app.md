---
title: Plan 006 — librocast iPhone app
last_reviewed: 2026-12-04
description: Native SwiftUI player modelled on Spotify's listening experience — home with suggestions, autoplay of the next suggested episode, AirPods and lock-screen controls, offline downloads — reporting progress to the server for the adaptive queue.
topics: [plans, ios, player, listening]
status: in-progress
date: 2026-12-03
author: agent
---

# Plan 006 — librocast iPhone app

Follows [ADR 0009](../decisions/0009-native-iphone-player.md) (proposed). The server side —
listening setting, queue of books, release gating, listening events, adaptive policy — is in
[plan 005](./005-listening-schedule.md); this plan is the iOS client and the API it needs.

## Experience (as the author described it: "like Spotify")

- **Home**: "Continue listening" (started episodes with progress), "Suggested for you" (the
  adaptive queue's next picks across books), "Your books" (one tile per book in the queue).
- **Suggested autoplay**: when an episode ends, the next suggested one starts on its own,
  also with the phone locked. "Up next" can be reordered, cleared or turned off.
- **AirPods and lock screen**: play/pause, next and previous episode (AirPods double and
  triple press), ±15 s, scrubbing; cover, chapter and book in the lock screen and Control
  Centre.
- **Now playing**: full-screen cover, scrubber, speed, sleep timer (minutes or end of
  episode); a mini player above the tab bar on every screen.
- **Book as a show**: chapters with state (new, in progress, heard, scheduled), play from any.
- **Offline**: the next suggested episodes download in the background on Wi-Fi.
- **Settings**: server URL, sign-in, autoplay, download rules, sign out.
- Later: CarPlay (needs Apple's CarPlay audio entitlement), transcript synced to the audio.

## App

- `[NEW] ios/Librocast/` — Xcode project, SwiftUI, minimum iOS 26.
- Playback: `AVQueuePlayer` (gapless move to the next suggested episode), `AVAudioSession`
  `.playback` with background audio mode, interruptions and route changes (pause when the
  AirPods come out).
- Remote control: `MPRemoteCommandCenter` (play, pause, toggle, next, previous, skip ±15 s,
  change position), `MPNowPlayingInfoCenter` with artwork.
- Downloads: background `URLSession`; files in the app's container; storage limit.
- Progress: local store first (works offline), synced to the server every 15 s while
  playing, on pause, on end and when the app comes back online; heard at 95%.
- Auth: sign in with the web username and password once; the server returns a device token
  stored in the Keychain; revocable from the web's Settings like feed devices.
- Server URL is configurable (each user runs their own Railway deployment, ADR 0007).

## Server API (in the Next.js app)

- `[NEW] POST /api/app/sign-in` → device token (hashed at rest, like feed credentials).
- `[NEW] GET /api/app/home` → continue, suggested (from the policy), books.
- `[NEW] GET /api/app/books/{id}` → chapters with state and released episodes.
- `[NEW] GET /api/app/episodes/{id}/audio` → presigned URL (same as `/audio`).
- `[NEW] POST /api/app/events` → batched listening events (idempotent by client event id).
- `[NEW] PUT /api/app/queue` → reorder, skip, autoplay setting.
- Versioned under `/api/app/v1/`; documented in `docs/`.

## Phases

1. **Spike on the author's iPhone**: a minimal app that plays a librocast episode with the
   screen locked, moves to the next one on its own and answers AirPods next/previous.
2. **API and sign-in**, then home, book and now-playing screens with progress sync.
3. **Autoplay of suggestions and offline downloads**, once plan 005 phase 3 provides them.
4. TestFlight (needs the author's Apple Developer account).

## Decisions (2026-12-03)

- **Signing**: free installs from Xcode with the author's personal team for now; they expire
  every seven days. TestFlight and CarPlay wait for a paid Apple Developer account.
- **Minimum iOS 26**: Apple's App Store figures of June 2026 had iOS 26 on 86% of iPhones
  from the last four years; with iOS 27 out since September 2026, iOS 26 or later covers well
  over 80% of active iPhones (iPhone 11 and later). Test device: the author's iPhone 15 Pro
  on the latest iOS.
- **Prerequisite**: Xcode is not installed on the author's Mac (only Command Line Tools); the
  author installs it from the App Store and signs in with their Apple ID (Settings →
  Accounts) for the personal team; Developer Mode on the iPhone.

## Progress (2026-12-04)

- **Phase 1 done in the simulator and installed on the author's iPhone 15 Pro** (personal team,
  iOS 26.2). Playback, queue, lock-screen info and progress per episode work against the
  production feed; locked-screen, AirPods and interruption checks on the device are pending.
- **Phase 2 started**, smaller than the API above so the app works before plan 005:
  - `POST /api/app/sign-in` (JSON `username`, `password`, `device`) checks the web account,
    rate-limited like the web login, and returns a new **feed credential** labelled
    "librocast app (device)". The app keeps only that credential, in the Keychain; the
    account password is not stored. Revoking it in the web's Settings signs the app out.
  - `GET /api/library` (device Basic auth) lists every book with an episode in its feed,
    newest first, with its feed and cover URLs. The app reads the existing RSS feeds for the
    episodes, so no `/api/app/books` yet. Not versioned under `/api/app/v1/` until the
    home/events API lands.
  - App: dark, Spotify-like layout in librocast's own amber (no Spotify branding). Tabs
    **Inicio** (greeting, shortcut grid, "Seguir escuchando", "Tus libros") and **Me gusta**.
    Book page, mini player and full-screen player. Queues can mix books (the liked list).
  - **Me gusta** (liked episodes) is stored on the phone only for now; syncing it is part of
    the events API.
  - The server URL is baked in at build time from `ios/Config/Local.xcconfig` (ignored by git;
    `Local.xcconfig.example` is committed) and can still be changed on the sign-in screen.

### Progress (2026-12-04, later)

- Checked on the iPhone by the author: locked-screen playback, autoplay to the next episode,
  AirPods next/previous, interruptions, pause when the AirPods come out (AVPlayer does it).
- **Sync:** `POST /api/app/events` (batched, idempotent by client id), `GET /api/app/state`
  (bookmarks and likes), `PUT /api/app/likes`. The app queues events and likes offline and
  pulls on launch and when it comes back to the foreground.
- **Suggestions and autoplay:** `GET /api/app/home` gives the next unheard episode per book in
  the adaptive policy's order ("Para ti" on Inicio); when the queue ends, autoplay continues
  with the best-scored other book (switch in Ajustes).
- **Downloads:** per episode and per book, stored in Application Support (excluded from
  backups); the player prefers the file. Foreground `URLSession`, so a download started with
  the app open finishes while it stays open or briefly in the background.
- **Pending:** TestFlight (needs a paid Apple Developer account); background downloads that
  survive the app being closed.

## Verification plan

- Unit tests for the API (auth, events idempotency, home ordering) with `npm test`; XCTest
  for the progress store and queue logic.
- On the author's iPhone: locked-screen playback, autoplay while locked, AirPods next and
  previous, interruptions (calls, Siri), offline playback, progress visible on the web.
- iOS Simulator for screens and flows.
