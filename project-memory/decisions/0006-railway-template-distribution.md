---
title: ADR 0006 — Railway template as distribution and possible income (proposed)
last_reviewed: 2026-12-02
description: Publish a "Deploy on Railway" template that users run in their own account; Railway's template revenue share as optional income.
topics: [decisions, deployment, monetization]
status: Proposed
date: 2026-12-02
---

# ADR 0006 — Railway template as distribution and possible income (proposed)

## Context

[ADR 0004](./0004-nextjs-postgres-s3.md) makes Railway a deployment target. Railway lets
anyone publish a template, and pays template creators a share of the usage their deployments
generate. This could fund the project without ever operating an instance.

## Proposal

- Publish a librocast template with a "Deploy on Railway" button in the README.
- The user deploys from **their own** Railway account and enters their own API keys and
  password in the template form. The project never stores keys or touches anyone's books.
- Income options:
  - Railway's template revenue share (documented as 25% of the deployments' usage at the time
    of writing; eligibility terms not yet read).
  - Optional paid assisted setup: the user invites you to their project, you configure it and
    leave.

## Expected numbers

An instance is idle most of the time and likely fits Railway's Hobby plan (~5 $/month, to be
checked), so the share is roughly 1–2 $/month per active install. Meaningful income needs
hundreds of active installs: a complement, not a revenue line. ElevenLabs and Anthropic costs
are paid by the user and give no commission.

## Legal fit

Consistent with the [business rules](../business-rules/overview.md): the project only
publishes software and a template; account, server, keys and books belong to the user. To
check before publishing: Railway's template terms regarding apps that process third-party
content.

## Open before accepting

- Read Railway's template program and revenue-share eligibility terms.
- Confirm Hobby-plan cost for a typical book.
- Decide whether Kokoro is offered on Railway (CPU-only synthesis is slow and costly;
  ElevenLabs is the practical default there).
