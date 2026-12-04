---
title: ADR 0010 — Native iOS companion app for offline learning and conversation
last_reviewed: 2026-12-04
description: Proposed — add a native iOS app next to the server for offline playback, quizzes, spaced repetition and the tutor call; partially supersedes ADR 0002.
topics: [decisions, architecture, clients, ios, offline]
status: Proposed
date: 2026-12-03
---

# ADR 0010 — Native iOS companion app for offline learning and conversation

> Builds on [ADR 0009](./0009-native-iphone-player.md): the librocast iPhone app already
> exists (plan 006: sign-in, library, sync, downloads); the learning features extend it rather
> than starting a second app.

## Context

[ADR 0002](./0002-self-hosted-no-native-apps.md) chose podcast apps over native clients. The
[learning platform vision](../business-rules/learning-platform-vision.md) needs what podcast
apps cannot do: a microphone conversation with a tutor, quizzes, a spaced-repetition
schedule, voice capture and a local "what next" choice that works offline for three weeks.
The author uses an iPhone (Siri is the reference point).

## Decision (proposed)

- Add a **native iOS app (SwiftUI)** as a client of the existing self-hosted server. The
  server keeps generating content (scripts, audio, quiz items) with the author's own keys.
- The app works **offline-first**: it downloads an **offline pack** (episodes, quiz bank,
  concept list) while connected, keeps review state on the device and syncs it back later.
- **Content is generated on the server** with Claude and ElevenLabs: episodes, quiz items,
  reference answers and the audio of every question. The phone generates nothing it can
  pre-render.
- **Spaced repetition runs locally** with FSRS per concept (the official MIT
  [swift-fsrs](https://github.com/open-spaced-repetition/swift-fsrs), or a port of
  [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) checked against shared test
  vectors so phone and server agree); no LLM decides what to review.
- **Offline speech on the device:** SpeechAnalyzer/SpeechTranscriber (iOS 26, Spanish and
  English) transcribes answers and voice notes. The Foundation Models framework (on-device,
  Apple Intelligence iPhones, ~4K-token context on iOS 26) only **grades a short answer
  against the stored reference answer**; self-grading is always available as a fallback.
- **Conversation mode** (tutor call) waits for connectivity: ElevenLabs Agents has an official
  Swift SDK and can use Claude as its LLM (about US$0.08/min plus LLM cost, checked
  2026-12-04).
- **Quick capture:** Action Button or a Control (iOS 18) that opens the app straight into
  recording. Recording from the lock screen without unlocking (AudioRecordingIntent) is a
  stretch goal: a developer reports it failing on iOS 26.
- RSS feeds stay: podcast apps remain a valid way to listen.

## Consequences

- ADR 0002's "no native apps" no longer holds for iOS; Android, Mac and Windows stay out.
- Distribution needs the paid Apple Developer Program: free provisioning expires after seven
  days, which would break mid-trip. Install a development build from Xcode, with a TestFlight
  build (90 days) as backup; Cuba has no App Store, so nothing can be reinstalled there.
- Speech assets, the Apple Intelligence model and Premium system voices must be downloaded
  before the trip; the app cannot fetch them in Cuba.
- A second codebase (Swift) beside the TypeScript server.

## Rejected alternatives

- **Podcast apps only:** no microphone, quizzes or local scheduling.
- **PWA:** iOS limits background audio, microphone use and storage persistence for web apps;
  risky for three offline weeks.
- **React Native / Expo:** keeps TypeScript, and community bridges exist for Foundation Models
  and speech, but Controls, App Intents and Live Activities must be Swift targets anyway, so
  it adds bridges to debug. Revisit if Android becomes a goal.
