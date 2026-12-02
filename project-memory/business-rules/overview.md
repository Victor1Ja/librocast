---
title: Business Rules Overview — librocast
last_reviewed: 2026-12-02
description: Legal and product guardrails that every librocast change must respect.
topics: [business-rules, overview, legal, copyright]
---

# Business Rules Overview

These rules keep librocast a **personal-use tool** under Spanish/EU copyright law. Converting
a book you own into audio for yourself is covered by the private-copy exception
(art. 31.2 LPI); distributing it, hosting it for others or charging for it is not. Not legal
advice — the reasoning is recorded so contributors understand why the constraints exist.

### Rule: self-hosted only

- **What:** The project ships software only. Each user runs it on their own server or in their
  own cloud account (e.g. a Railway template deployed from their account). The project never
  runs, endorses or links to an instance it or a third party operates for others, free or paid.
- **Why:** When a third party makes the "private" copy for users, the private-copy exception
  no longer applies (CJEU VCAST, C-265/16), and an operator that transforms content with an
  LLM is not a passive host.
- **Applies to:** docs, README, any deployment tooling.

### Rule: no DRM circumvention

- **What:** librocast detects DRM and rejects the file. For PDFs, any encryption (including
  owner-password permission restrictions) counts as protection and is rejected
  ([ADR 0008](../decisions/0008-epub-and-pdf-input.md)). No decryption code, plugins, or links
  to such tools — ever, including in issues and docs.
- **Why:** Circumventing technical protection measures and distributing tools for it is
  unlawful on its own (art. 160–162 LPI; DMCA §1201), and would get the repo taken down.
- **Applies to:** pipeline validation, contributions, documentation.

### Rule: private libraries

- **What:** No sharing, public feeds, discovery or social features. Feeds require credentials
  and carry `itunes:block=Yes`.
- **Why:** Making content available to others is communication to the public (art. 20 LPI).
- **Applies to:** feed, web UI, data model.

### Rule: users bring their own keys

- **What:** LLM and TTS calls use the user's own API keys or local models; the project never
  proxies or pays for processing.
- **Why:** Keeps the project out of the processing chain and costs with the user.
- **Applies to:** providers, configuration.

### Rule: AI-generated audio is labelled

- **What:** Episode descriptions state the audio is AI-generated; voices must not imitate real
  people without their consent.
- **Why:** EU AI Act transparency duties (art. 50) and the right to one's own voice
  (LO 1/1982).
- **Applies to:** feed rendering, voice profiles.
