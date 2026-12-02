---
title: Multi-Repo Agent & Documentation Standard
last_reviewed: 2026-12-01
description: Shared convention for the librocast workspace and its sub-repos.
topics: [standard, agents, project-memory, conventions]
---

# Multi-Repo Agent & Documentation Standard

Single source of truth for how agents are instructed in this workspace. The workspace is a
multi-repo container (not a git monorepo): every subfolder is an independent repo with its
own `AGENTS.md`. This file lives at the workspace root and is not committed inside any
product repo.

## 1. Entry points

- `<workspace>/AGENTS.md` — orients the agent: structure, knowledge sources, reading
  order, cross-cutting rules.
- `<workspace>/<sub-repo>/AGENTS.md` — stack, commands, lint, tests, repo conventions.
- Tool config (`.cursor/`, `CLAUDE.md`, `.agent/`) may exist but must redirect to
  `AGENTS.md`, never contradict it.

## 2. Knowledge model: `project-memory/` = the "why"

Captures why the code does what it does. Not a technical state mirror.

```
project-memory/
├── business-rules/   # active rules and constraints
├── decisions/        # adopted decisions / ADRs (dated)
├── diagrams/         # domain, flow, architecture
├── plans/            # pre-implementation plans (link PRs)
└── glossary/         # domain terms
```

Rules: one topic per file; explain the why; date decisions; relative Markdown links;
update in the same change when business info surfaces.

A workspace MAY also keep a technical-state set (a `docs/` folder). That is optional;
`project-memory/` is the part standardized everywhere.

## 3. Reading order (before planning or coding)

`business-rules/` → `decisions/` → `diagrams/` → `plans/` → affected sub-repo `AGENTS.md`
→ code/tests. `tasks/todo.md` is operational tracking, not a business source. If a request
contradicts existing memory, stop and surface it.

## 4. Cross-cutting rules

- Scope: only the requested change; follow existing patterns.
- APIs: no breaking REST/GraphQL changes without an approved decision; update tests on
  behavior change.
- Codegen: after generating, check `git status --short` and revert accidental changes.
- Git is multi-repo: run git inside the sub-repo, never the workspace root. Cross-repo
  changes = separate commits per repo, linked by one plan.
- No agent commits by default: leave changes uncommitted for review; read-only git
  (`status`/`diff`/`log`) only, unless the user asks to commit.
- Commit/PR subject: imperative, short, no Conventional-Commit prefix; add `Assisted-by:`
  for AI-assisted work.
- Comments explain the why, not the how. No redundant comments, no dead code.
- Security: never commit `.env`/keys/tokens; document vars in `.env.example`; no real PII
  in unencrypted or public places.

## 5. Documentation tooling

- YAML frontmatter on docs: `title`, `last_reviewed`, `description`, `topics`.
- Relative Markdown links for every file reference; full `https://` for external.
- Edit always-current docs in place; use `TODO: populate from <repo>` placeholders.
- Child-repo docs are self-contained: never link to the workspace container. Cross-PR
  links between repos are fine (PR to PR, never PR to workspace).
- Linter for the workspace: `node scripts/lint-docs.js`.
