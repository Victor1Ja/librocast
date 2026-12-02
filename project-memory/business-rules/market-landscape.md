---
title: Market landscape — librocast
last_reviewed: 2026-12-02
description: What already exists (products, open-source projects) and what demand is visible for turning your own ebooks into a podcast, researched 2026-12-02.
topics: [business-rules, market, competitors, demand, research]
---

# Market landscape (2026-12-02)

Context only: librocast is for the author's **personal use** ([overview](./overview.md)), so
this note answers "is there something ready-made instead?" and "what makes this repo
distinctive" (for example in a portfolio), not a go-to-market question. Researched with
web searches and the GitHub API on 2026-12-02; Reddit could not be searched (the tools
are blocked there), so r/notebooklm, r/selfhosted and r/LocalLLaMA are unchecked.

## What already exists

### Commercial products

| Product | Whole book per chapter | Format | Private feed | Own keys / self-host |
|---|---|---|---|---|
| [Google NotebookLM](https://support.google.com/notebooklm/answer/16212820) Audio Overviews | No: one overview per request (steerable by prompt) | Two hosts; Deep Dive ~10–15 min | No (download only) | No |
| [ElevenLabs GenFM](https://elevenlabs.io/blog/genfm-on-elevenreader) (ElevenReader, Studio) | One podcast per document | Two hosts, 32 languages | No | No |
| Wondercraft, Jellypod | Creator tools; manual splitting | Multi-host, music library | Public RSS | No |
| Recast | Articles only | Two hosts | Personal RSS (paid) | No |
| Speechify, Podcastle, Blinkist AI | Narration, editing or short summaries | — | No | No |
| Kindle / Audible Recaps | Text recaps for Amazon titles | — | No | No |

Since August 2026 NotebookLM ("Gemini Notebook") can use books bought on Google Play Books
as sources; it still does not take your own EPUB collection into a feed.

### Open source

- [lfnovo/open-notebook](https://github.com/lfnovo/open-notebook) (~42k stars): self-hosted
  NotebookLM alternative, own keys, 1–4 speaker podcasts; no per-chapter book series, no
  RSS.
- [souzatharsis/podcastfy](https://github.com/souzatharsis/podcastfy) (~7k stars): library,
  multi-source to two-host audio; no RSS, no chapter series, no music.
- Verbatim narration (crowded): [ebook2audiobook](https://github.com/DrewThomasson/ebook2audiobook)
  (~21k), [audiblez](https://github.com/santinic/audiblez) (~9k), abogen, epub_to_audiobook,
  epub2tts; [Audiobookshelf](https://github.com/advplyr/audiobookshelf) serves audio, does not
  generate it.
- Closest small projects (0–25 stars, all 2026):
  - [ardyln/book2podcast](https://github.com/ardyln/book2podcast): one two-host episode per
    chapter from a Calibre library, fully local; MP3 files, no feed, no music. Same core
    idea, local only.
  - [Vozonda](https://github.com/Vozonda/vozonda): self-hosted, private RSS with a music bed;
    built for articles and watchlists, not books.
  - [pranaykotas/book-to-podcast](https://github.com/pranaykotas/book-to-podcast): Claude Code
    skill, one ~45-minute episode per book, private RSS on R2.
  - Per-chapter **narration** to RSS: slyapustin/bookcast, paceboy/listenwhilerunning.

## What only librocast combines

1. A whole book as a series: one dialogue episode per chapter the user approves.
2. A cost estimate and approval before anything is spent (not seen elsewhere).
3. A password-protected feed per device (others are public or rely on a secret URL).
4. Per-book style analysis, theme music, sound effects and directed voices.
5. A web app deployed to the user's own Railway account with the user's own keys.

## Visible demand

Real but shallow and fragmented, mostly technical early adopters, commuters and learners,
and self-hosters:

- Large Hacker News threads on NotebookLM
  ([328 points](https://news.ycombinator.com/item?id=43848325),
  [Illuminate, 713 points](https://news.ycombinator.com/item?id=41502510)) repeat the same
  complaints: repetitive, over-enthusiastic hosts, shallow coverage, errors on long or
  technical material; several commenters want to feed their own EPUBs and PDFs.
- An [Ask HN](https://news.ycombinator.com/item?id=43078741) asks for almost exactly this:
  EPUB/PDF to a two-host audio format, run locally.
- Several independent builds bridge NotebookLM audio into a private podcast feed (a paid
  one at about $29/year): people want it in their normal podcast app.
- [O'Reilly](https://oreilly.com/radar/summarizing-books-as-podcasts) built its own
  book-to-podcast pipeline because NotebookLM drifts from the text, the fidelity the
  dialogue prompt asks for.
- Copyright concerns appear in these threads; librocast's DRM-free, personal-use rules
  address them ([overview](./overview.md)).

The main thing that would make librocast unnecessary for the author: NotebookLM adding
per-chapter series and a feed for your own files.
