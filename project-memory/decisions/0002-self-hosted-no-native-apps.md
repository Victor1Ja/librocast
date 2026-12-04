---
title: ADR 0002 — Self-hosted server, listening through existing podcast apps
last_reviewed: 2026-12-01
description: No native apps in v1; episodes are consumed via RSS in any podcast app.
topics: [decisions, architecture, clients]
status: Accepted
date: 2026-12-01
---

# ADR 0002 — Self-hosted server, listening through existing podcast apps

> Amended on 2026-12-03 by [ADR 0009](./0009-native-iphone-player.md) (proposed): librocast
> adds its own iPhone player so releases can follow real listening; generic podcast apps keep
> working through RSS.
>
> 2026-12-03: [ADR 0010](./0010-native-app-for-learning.md) proposes a native iOS app for the
> learning-platform pivot; if accepted, it supersedes the "no native apps" part of this ADR.

## Context

The original idea included Spotify-style apps for iOS, Android, Mac and Windows. Podcast
apps already provide playback, downloads, speed control, progress sync and notifications on
every platform, and they all consume RSS.

## Decision

- v1 is a self-hosted server with a web UI for uploading and monitoring.
- Listening happens in existing podcast apps via a per-book RSS feed
  ([ARCHITECTURE](../../docs/ARCHITECTURE.md#feed-delivery)).
- Recommended free, ad-free clients: Apple Podcasts (iOS/macOS), AntennaPod (Android).
  Spotify does not support private RSS feeds.

## Consequences

- Weeks instead of months of work; no app-store review.
- UX limited to what podcast apps offer (no synced transcript, no "jump to the text").
  Those are the candidate features if a dedicated client is ever built.

## Rejected alternatives

- Four native apps: large scope duplicating mature podcast clients.
- Embedding Audiobookshelf as the player: viable later; adds a second service to run.
