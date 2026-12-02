---
title: Plan 000 — Bootstrap librocast repository
last_reviewed: 2026-12-01
description: Initial documentation-first skeleton for the librocast public repository.
topics: [plans, bootstrap]
status: done
date: 2026-12-01
author: agent
---

# Plan 000 — Bootstrap librocast repository

Establish the librocast repository with a documentation-first project-memory so the
architecture and legal guardrails are captured before any code.

## Proposed Changes

- `[NEW] AGENTS.md` — entry point and reading order.
- `[NEW] AGENTS_STANDARD.md` — agent & documentation standard.
- `[NEW] project-memory/` — business-rules, decisions, diagrams, plans, glossary.
- `[NEW] docs/` — architecture and environment variables.
- `[NEW] LICENSE` — GPL-3.0 text.
- `[NEW] README.md` — public project description.
- `[NEW] scripts/lint-docs.js` — docs linter (frontmatter + relative links).
- `[NEW] .gitignore`.

---

## Verification Plan

### Automated tests

- `node scripts/lint-docs.js` — must exit 0 (links OK).

### Manual verification

- Open [project-memory/README.md](../README.md) and confirm the reading order resolves.

---

## Documentation Compliance Checklist (Required)

- [x] **Glossary:** [glossary/terms.md](../glossary/terms.md) seeded with domain terms.
- [x] **Decisions (ADR):** [0001](../decisions/0001-single-public-repo-gpl.md), [0002](../decisions/0002-self-hosted-no-native-apps.md), [0003](../decisions/0003-private-rss-basic-auth.md).
- [x] **Business Rules:** [business-rules/overview.md](../business-rules/overview.md) records the legal guardrails.
- [x] **Navigable links:** Relative links used throughout; `lint-docs.js` is green.
