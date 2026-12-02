---
title: ADR 0001 — Single public repository under GPL-3.0
last_reviewed: 2026-12-01
description: librocast lives in one public repository licensed GPL-3.0-or-later.
topics: [decisions, license, repository]
status: Accepted
date: 2026-12-01
---

# ADR 0001 — Single public repository under GPL-3.0

## Context

librocast is a small self-hosted app (one backend + web UI) meant to be shared openly so
anyone can run their own instance. The documentation standard defaults to a multi-repo
workspace, which adds coordination cost with no benefit here.

## Decision

- One public git repository containing code, `docs/` and `project-memory/`.
- License: **GPL-3.0-or-later** ([LICENSE](../../LICENSE)). Modified versions that are
  distributed must stay open.

## Consequences

- GPL code cannot be shipped through the Apple App Store by third parties (store terms
  conflict with GPL). A future paid iOS client stays possible only if the copyright holder
  dual-licenses it, which requires holding rights over contributions (a CLA or DCO-plus-
  relicensing agreement). Decide before accepting the first external contribution.
- GPL does not cover network use: someone could run a modified hosted version without
  releasing changes. AGPL-3.0 would close that; rejected for now because the project forbids
  hosted instances anyway (see [business rules](../business-rules/overview.md)).

## Rejected alternatives

- Multi-repo workspace: unnecessary for a single deployable.
- MIT: allows closed forks; the author prefers copyleft.
- AGPL-3.0: see above; can be revisited.
