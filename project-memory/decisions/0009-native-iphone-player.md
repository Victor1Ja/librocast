---
title: ADR 0009 — A native iPhone app as librocast's own player
last_reviewed: 2026-12-03
description: Add a native iOS player (SwiftUI) that reports listening, so releases can adapt to what the author hears; generic podcast apps keep working through RSS. Amends ADR 0002.
topics: [decisions, clients, ios, player, listening]
status: Proposed
date: 2026-12-03
---

# ADR 0009 — A native iPhone app as librocast's own player

## Context

[ADR 0002](./0002-self-hosted-no-native-apps.md) chose existing podcast apps over native
apps: they already play, download and sync. On 2026-12-03 the author set a new goal for
releases: maximise the content actually heard, deciding what to generate and when from real
listening ([plan 005](../plans/005-listening-schedule.md)). Generic podcast apps never report
playback over RSS (Apple Podcasts downloads whole files and buffers far ahead), so that goal
needs a player librocast controls. The author asked for it to feel like Spotify (suggested
autoplay, AirPods next/previous) and to be **an iPhone app**.

## Decision

- Build a native iOS app (SwiftUI, AVFoundation) as librocast's own player, in this
  repository under `ios/`, GPL-3.0 like the rest ([ADR 0001](./0001-single-public-repo-gpl.md)).
- The server stays the product's core; the app talks to it through a small authenticated API
  (home, queue, episodes, progress). Generic podcast apps keep working through the private
  feeds, with a simple release calendar instead of the adaptive queue.
- A per-user setting says which kind of app the user listens with.
- Distribution for personal use on the author's own devices (Xcode, then TestFlight with an
  Apple Developer account); no public App Store listing for now, in line with the personal-use
  [business rules](../business-rules/overview.md).

## Why native rather than an installable web app

Background playback with the screen locked, moving to the next episode on its own while
locked, AirPods next/previous, downloads in the background and CarPlay are first-class on
iOS through `AVAudioSession`, `MPRemoteCommandCenter`, `MPNowPlayingInfoCenter` and background
`URLSession`; installable web apps on iOS have historically been limited or inconsistent in
exactly these areas.

## Consequences

- A second codebase (Swift) and a new skill set to maintain; iOS only (Android users keep a
  generic app and the calendar).
- Needs Xcode on a Mac. Without a paid Apple Developer account, apps installed from Xcode
  expire after seven days; TestFlight and CarPlay need the paid account (CarPlay audio also
  needs Apple's entitlement).
- ADR 0002 stays valid for generic apps; its "no native apps" decision is amended by this one.

## Rejected alternatives

- Installable web app (PWA): least work and shares the Next.js code, but the iOS playback
  limits above are the features the author asked for.
- Cross-platform frameworks (React Native, Flutter): Android for free, but background audio,
  remote commands and CarPlay still need native modules; the author asked for iPhone.
- Only generic apps with server-side signals: cannot tell what was heard.
