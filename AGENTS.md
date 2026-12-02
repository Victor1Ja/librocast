---
title: librocast — AGENTS.md
last_reviewed: 2026-12-01
description: Agent entry point for the librocast repository.
topics: [agents, conventions]
---

# AGENTS.md — librocast

Single public repository, GPL-3.0-or-later
([ADR 0001](./project-memory/decisions/0001-single-public-repo-gpl.md)). Conforms to
`./AGENTS_STANDARD.md`; librocast-specific notes below.

**Product:** self-hosted app that turns DRM-free ebooks you own into a private podcast
(LLM script + TTS), delivered as a password-protected RSS feed. Personal use only — read the
[business rules](./project-memory/business-rules/overview.md) before any change.

## Reading order (required before implementing)

1. [`project-memory/`](./project-memory/README.md) — business, rules, decisions,
   diagrams, plans, glossary. **Primary source.**
   - Rules: [overview.md](./project-memory/business-rules/overview.md)
   - Glossary: [terms.md](./project-memory/glossary/terms.md)
2. [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — components, pipeline, data model.
3. The code.

New domain info (products, compliance, flows) → record it in
[`project-memory/`](./project-memory/README.md) in the same change.

## Folder map

| Folder | Role |
|--------|------|
| [project-memory/](./project-memory/README.md) | Business context, ADRs, diagrams, plans, glossary. |
| [docs/](./docs/README.md) | Current technical state: architecture, env vars. |
| `src/`, `worker/`, `drizzle/` | Next.js app, pipeline worker and migrations (layout in [ARCHITECTURE](./docs/ARCHITECTURE.md#repository-layout)). |

## Cross-cutting rules

- Scope only the requested change; follow existing patterns. No breaking REST/GraphQL
  changes without an approved decision. After codegen, check `git status` for stray files.
- Comments explain the **why**, not the how. No redundant comments, no dead code.
- Security/PII: never commit `.env`, API keys, tokens, or real credentials; use
  `.env.example`. No real sensitive personal data in unencrypted or public forms.

- Never add DRM-removal code, plugins or links, and never add features that share content
  or host it for others.

### Git

- Larger changes start with a plan in
  [`project-memory/plans/`](./project-memory/plans/README.md).
- No agent commits by default — leave changes uncommitted for review unless asked.
- Commit/PR subject: imperative, short, no Conventional-Commit prefix; add `Assisted-by:`
  for AI-assisted work.

## Tooling

Docs carry YAML frontmatter and relative links. Validate: `node scripts/lint-docs.js`.
Code: `npm run typecheck`, `npm run lint`, `npm run build`. Deployment is Railway only
([ADR 0007](./project-memory/decisions/0007-railway-only-deployment.md)): edit
`.railway/railway.ts`, run `railway config plan`, never `apply` or deploy without the user's OK.
Next.js 16.4 differs from older training data: read `node_modules/next/dist/docs/` before
writing Next.js code.
