---
status: proposed # [proposed / in-progress / done]
repos: []        # e.g. [librocast-frontend, librocast-backend]
date: 2026-12-01
author: agent-or-human
---

# Plan XXX — [Plan Title]

[Short description of the problem, business context, and what this change resolves.]

## Proposed Changes

[Detail the changes ordered by layer and repository. Use the standard tags [NEW], [MODIFY],
[DELETE] and reference files by relative path, e.g. `[MODIFY] src/quote/QuoteForm.tsx`. Use
relative Markdown links only when the target file already exists, so the linter stays green.]

### [Component / Repository]

- `[MODIFY] path/to/file` — [change and technical justification].

---

## Verification Plan

### Automated tests

- [Exact commands, e.g. `npm run test`].

### Manual verification

- [Manual steps to validate behavior, e.g. interact with the browser].

---

## Documentation Compliance Checklist (Required)

- [ ] **Glossary:** Does this change introduce new or modified domain terms? If so, record
  them in [glossary/terms.md](../glossary/terms.md).
- [ ] **Decisions (ADR):** Any technical or design decision that alters or expands the
  architecture? If so, record it as an ADR under [decisions/](../decisions/README.md).
- [ ] **Business Rules:** Does the change contradict or extend the rules in
  [business-rules/overview.md](../business-rules/overview.md)? If so, update that file before
  or alongside the code.
- [ ] **Navigable links:** Have you linked the modified/related files (relative paths that
  resolve) so future agents can navigate quickly?
