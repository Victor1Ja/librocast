---
title: ADR 0003 — Private RSS protected with HTTP Basic auth
last_reviewed: 2026-12-02
description: Feeds and audio require per-device Basic-auth credentials over HTTPS; no Tailscale or tunnel.
topics: [decisions, security, rss]
status: Accepted
date: 2026-12-01
---

# ADR 0003 — Private RSS protected with HTTP Basic auth

## Context

Feeds must only be playable by the owner. Options considered: secret token in the URL,
HTTP Basic auth, network-level isolation (Tailscale), a tunnel (Cloudflare Tunnel), device
allow-listing by MAC address.

## Decision

- Feed and audio endpoints require **HTTP Basic auth over HTTPS**. This is the only access
  control: no Tailscale and no tunnel.
- Credentials are generated per device/app, stored hashed, revocable, and separate from the
  web login. Failed attempts are rate-limited with lockout.
- Audio is served by redirecting, after auth, to a short-lived presigned S3 URL.

## Consequences

- The deployment needs a public HTTPS address: the Railway domain (see
  [ARCHITECTURE](../../docs/ARCHITECTURE.md#deployment)).
- Works in Apple Podcasts (prompts for credentials). Apps without auth support need
  credentials embedded in the URL, which those apps may store.
- Strong random feed passwords and rate limiting matter more, since the server is reachable
  from the internet.
- Must verify enclosure downloads send credentials and follow the redirect (see
  [open questions](../../docs/ARCHITECTURE.md#open-questions)).

## Rejected alternatives

- Token-only URL: anyone with a leaked URL can listen.
- Tailscale: strongest isolation, but adds a setup step for every user and device; rejected
  to keep v1 simple.
- Cloudflare Tunnel: unnecessary when the host already has HTTPS (Railway).
- MAC allow-list: MAC addresses don't cross the internet and iOS randomizes them per network.
- mTLS client certificates: not supported by podcast apps.
