---
title: ADR 0008 — Books can be EPUB or PDF
last_reviewed: 2026-12-02
description: Accept DRM-free EPUB and text-based PDF; reject encrypted PDFs and PDFs without a text layer.
topics: [decisions, ingestion, pdf]
status: Accepted
date: 2026-12-02
---

# ADR 0008 — Books can be EPUB or PDF

## Context

v1 was designed around EPUB only. On 2026-12-02 the author asked for PDF support too: many
books people own DRM-free (papers, self-published books, course material) only exist as PDF.

## Decision

- Uploads may be **EPUB** or **PDF**; the format is detected from the file's magic bytes,
  not the extension.
- **PDF chapters** come from the document outline (bookmarks): each top-level entry becomes a
  chapter covering its page range; nested entries are used when there is a single top-level
  entry. Without an outline, the text is cut into chapters of roughly equal size at page
  boundaries.
- **Encrypted PDFs are rejected**, including those with only an owner password
  (permission restrictions). Opening them would mean ignoring the publisher's protection,
  which the [no-DRM rule](../business-rules/overview.md) forbids.
- **PDFs without a text layer** (scans) are rejected with a clear message; no OCR in v1.
- Text is extracted with pdf.js (via `unpdf`); headers, footers and page numbers are
  stripped when they repeat across pages.

## Consequences

- PDF chapter quality depends on the outline; books without bookmarks get size-based
  chapters titled "Part n".
- Layout-heavy PDFs (columns, tables, footnotes) produce noisier text; the LLM script step
  tolerates it better than faithful narration would.

## Rejected alternatives

- Sending the PDF to Claude as a document block: simpler extraction, but every chapter would
  resend the whole file and pay for it, and the pipeline still needs text for estimates and
  chapter boundaries.
- OCR for scans: heavy dependency and slow on Railway CPUs; can come later.
