---
title: Plan 004 — Expressive scripts and episode versions
last_reviewed: 2026-12-04
description: Analyse each book's narrative style once, write scripts that direct the voices (oratory techniques mapped to ElevenLabs tags and punctuation), move to Eleven v4, add theme music, sound effects and show notes, and keep episode versions with one chosen for the feed.
topics: [plans, pipeline, prompts, elevenlabs, tts]
status: in-progress
date: 2026-12-02
author: agent
---

# Plan 004 — Expressive scripts, sound design and episode versions

Asked by the author on 2026-12-02, after the first episode: voices should sound more human,
with intonation that follows what deserves emphasis; scripts should first identify how the
book tells its story (emotion, pace); research oratory and apply it to ElevenLabs; analyse how
to create voices with ElevenLabs; regenerate chapter 1 of *El Príncipe* as a second version;
choose on the web which version podcast apps get; add background music and narrative sound
effects — "everything needed for a good podcast or audiobook".

## Research summary

### ElevenLabs (docs checked 2026-12-02)

- **Eleven v4** (released 2026-09-28) is recommended over v3 for text-to-dialogue; the
  endpoint still defaults to `eleven_v3`. One prompting guide covers both. Tested with the
  author's key: v4 dialogue with tags works. → default `ELEVENLABS_MODEL=eleven_v4`.
- Direction lives in the text: audio tags in square brackets (emotions/delivery such as
  `[curious]`, `[thoughtful]`, `[sarcastic]`, `[whispers]`; vocal sounds such as `[sighs]`,
  `[chuckles]`, `[clears throat]`; `[short pause]`, `[long pause]`; overlap cues such as
  `[interrupting]`, `[jumping in]`), ellipses for weight, CAPS for emphasis, em dashes for
  interruptions. SSML `<break>` does not work. Tags must be audible (no gestures), should
  suit the voice, and narrated emotion ("she said excitedly") is read aloud.
- Request settings for dialogue are only `stability` (default 0.5; lower = more range),
  `similarity` and `clone_strength`; no `speed` or `style`. Pace comes from the script.
  Request stitching (`previous_request_ids`) is documented for v4, not v3.
- **Voice creation** (Voice Design): `POST /v1/text-to-voice/design` takes a description
  ("Native Spanish, español europeo… Female, 30s…"; name language and dialect first), a
  100–1,000-character preview text, `loudness`, `guidance_scale`; returns previews with a
  `generated_voice_id`; `POST /v1/text-to-voice` saves one. Costs only the preview
  characters. Since 2026-11-17 the key needs the `voice_generation` permission (the author's
  key also lacks `voices_read`). Designed voices take tags well on v3 and may be less
  performative on v4; premade, Voice Library and cloned voices are recommended on v4.

### Oratory and writing for the ear

- Vocal variety and fitting tone to subject (Quintilian, *Institutio Oratoria* 11.3): avoid
  monotony; slower delivery carries more emotion; pauses of different lengths.
- Write for the ear (NPR Training, CBC, UF/IFAS): one idea per sentence, short sentences with
  some longer ones for rhythm, signposting, repetition of key ideas, at most one rounded
  number per sentence, concrete images.
- Emphasis: one stressed ("operative") word per idea, contrast, groups of three, rhetorical
  question followed by its answer.
- Two hosts: specific reactions improve the storyteller, generic ones don't (Bavelas et al.,
  2000); co-hosts should differ in viewpoint; avoid canned reactions (a known weakness of
  AI podcasts); the questioner holds a real gap and the explainer can delay the payoff.
- Match delivery to genre: treatise slow and cool with contrast stress, thriller fast with
  suspense pauses, memoir warm and intimate.

## Changes

- `[NEW] prompts/style.md` + `analyzeStyle` — once per book, excerpts from up to five
  chapters → `books.style` (genre, register, narrative voice, emotional temperature, pace,
  delivery direction, emphasis moments, host dynamic, tag palette, tags to avoid,
  pronunciation notes). Its cost goes to `cost_ledger`.
- `[MODIFY] prompts/dialogue.md` — style brief, hook, oratory rules, voice direction with the
  documented tags and punctuation, tag budget (about one turn in three or four).
  `PROMPT_VERSION` 2.
- `[MODIFY]` episode versions — `chapters.version`, `episodes.version` (unique per chapter);
  "New version" on a published chapter; feed titles "Chapter (v2)"; earlier versions stay.
  Migration `0004_episode_versions_style`.
- `[MODIFY]` default TTS model `eleven_v4`.
- `[NEW] src/lib/providers/sound.ts` — ElevenLabs Music (`POST /v1/music`, 90 s instrumental
  theme per book from `style.music_brief`, stored at `books/{id}/music/theme.mp3`) and Sound
  Effects (`POST /v1/sound-generation`, 3 s, cached by description hash). Both tested with
  the author's key on 2026-12-02. Script lines with speaker `sfx` carry the effect
  description; `style.sound_design` caps how many (zero for treatises).
- `[MODIFY] assemble.ts` — theme alone for 6 s, ducked under the voices with sidechain
  compression (measured about 18 dB under speech), rising for an 8 s outro; stereo
  128 kbps; −16 LUFS.
- `[MODIFY]` show notes — the script returns `show_notes` in the book's language, stored in
  `episodes.description` and used as the episode description in the feed.
- `[MODIFY]` one version per chapter in the feed — `chapters.feed_episode_id`; the first
  episode goes in automatically, later versions wait until the user picks "Put in feed" on
  the book page.

## Not in this plan (follow-ups)

- Designing host voices per book from `books.style` with Voice Design (needs a key with
  `voice_generation`), or choosing voices from the library (needs `voices_read`).
- Request stitching across 2,000-character blocks on v4 to smooth seams.
- Tuning `stability` per book (for example lower for lively books).
- A per-book switch to turn music or sound effects off (pure audiobook feel).

## Progress (2026-12-02)

- Deployed to Railway (worker migrated first, then web). *El Príncipe* chapter 1 v2: style
  analysed (measured pace, cool and dry, "sparse Renaissance lute" theme, zero to two
  effects), 28 turns with tags on 7, one effect (quill on parchment), Spanish show notes,
  4 min 26 s stereo. v1 stays in the feed until the author picks v2 on the book page.
- v2 put in the feed at the author's request.
- Quality review of v2 (script read against the chapter; Scribe v2 transcript; ffmpeg
  ebur128): faithful (no invented facts), hook + signposting + three-point recap, tags
  performed as sounds and never read aloud, two voices clearly separated, −17.2 LUFS, no
  silence over 1.2 s. Weak spots fixed in the prompt (version 3): bare "Exacto."/"Justo."
  reactions and hosts not saying their names; true peak −0.8 dBFS fixed with a limiter.
- Estimate now includes sound effects per episode and, once per book, the theme and the
  style analysis, priced in ElevenLabs credits (`ELEVENLABS_USD_PER_1K_CREDITS`, default
  0.20, replacing `TTS_USD_PER_1K_CHARS`); `style.max_sound_effects` caps effects per book.

## Follow-ups done (2026-12-04)

- **Block joins:** each 2,000-character request sends `previous_text` / `future_text` (100
  characters of the neighbouring blocks); checked against `eleven_v4` in production.
- **Stability per book:** the style analysis returns `voice_stability` (0.3–0.7) and every
  block sends it as `settings.stability`; older styles use 0.5.
- **Voices per book:** the style analysis describes a voice per host (`host_voices`); the book
  page's "Design voices for this book" runs ElevenLabs Voice Design and the book's next
  episodes use them. The API key lacks `voice_generation` today, so this waits for the author
  to enable it.
- **Music and effects switches** per book on the book page.
- Still open: the author's verdict on prompt v3.

## Verification

- `npm test`, typecheck, lint, `node scripts/lint-docs.js`.
- Local: mix test with synthetic speech and tone — intro bed −27.5 dB RMS, ducked bed −39.6 dB
  under speech at −21 dB.
- On Railway: "New version" of *El Príncipe* chapter 1 → v2 next to v1 on the book page; the
  stored script carries the style, tags and sound cues; pick v2 for the feed; listen and
  compare with v1.
