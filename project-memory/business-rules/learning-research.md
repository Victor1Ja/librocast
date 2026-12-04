---
title: Learning research — librocast
last_reviewed: 2026-12-04
description: What learning science says about learning by ear (retrieval practice, spacing, FSRS, self-explanation, AI tutors, pre-questions, streaks) and the design principles that follow for the learning platform.
topics: [business-rules, research, learning, spaced-repetition, quiz, tutor]
---

# Learning research (2026-12-04)

Phase 0 of [plan 007](../plans/007-offline-learning-app.md), for the
[learning platform vision](./learning-platform-vision.md). Researched with web searches on
2026-12-04; figures checked against abstracts or full texts unless marked *unverified*.

## Findings

| Topic | What the evidence says | Source |
|-------|------------------------|--------|
| Listening vs reading | Comprehension is about the same (meta-analysis of 46 studies, g = 0.07); reading wins slightly when self-paced and for inferences. The real problem is **mind-wandering**: listening produced the most of it and the worst memory. | [Clinton-Lisell 2022](https://doi.org/10.3102/00346543211060871), [Varao Sousa et al. 2013](https://doi.org/10.3389/fpsyg.2013.00892), [Risko et al. 2012](https://doi.org/10.1002/acp.1814) |
| Listening while moving | Walking: depends on task, weak evidence either way. Driving: a conversation measurably impairs driving. | [Tomporowski & Qazi 2020](https://doi.org/10.3389/fpsyg.2020.01015), [Strayer & Johnston 2001](https://doi.org/10.1111/1467-9280.00386) |
| Retrieval practice | The strongest lever: 61 % vs 40 % recall after a week (test vs restudy). Free and cued recall (g ≈ 0.7–0.8) beat multiple choice (g = 0.36); feedback and delays of a day or more increase the effect. Answering aloud works at least as well as writing; silent recall also works. | [Roediger & Karpicke 2006](https://doi.org/10.1111/j.1467-9280.2006.01693.x), [Rowland 2014](https://doi.org/10.1037/a0037559), [Adesope et al. 2017](https://doi.org/10.3102/0034654316689306), [Putnam & Roediger 2013](https://doi.org/10.3758/s13421-012-0245-x) (*full text unverified*) |
| Spacing and FSRS | Spacing is robust across hundreds of experiments; the best gap grows with how long you want to remember. FSRS (in Anki since 23.10) models difficulty, stability and retrievability per item and schedules a review when recall probability drops to a target (default 90 %); it predicts forgetting better than SM-2. The popular "20–30 % fewer reviews" claim has no traceable primary source. | [Cepeda et al. 2006](https://doi.org/10.1037/0033-2909.132.3.354), [Cepeda et al. 2008](https://pubmed.ncbi.nlm.nih.gov/19076480/), [Ye et al. 2022](https://doi.org/10.1145/3534678.3539081), [SRS benchmark](https://github.com/open-spaced-repetition/srs-benchmark) |
| Explaining in your own words | Practice testing and spacing: high utility; self-explanation and "why?" questions: moderate (g ≈ 0.55); rereading and summarizing: low. Interactive dialogue is the top level of Chi's ICAP. **Giving opinions** is not tested as such: it helps only when it forces recall and connection. | [Dunlosky et al. 2013](https://doi.org/10.1177/1529100612453266), [Chi & Wylie 2014](https://doi.org/10.1080/00461520.2014.965823), [Bisra et al. 2018](https://doi.org/10.1007/s10648-018-9434-x) |
| AI tutors | A Harvard physics RCT: the AI tutor doubled learning vs active-learning class, thanks to a pedagogical prompt, a fixed step sequence and expert reference answers. A high-school RCT: plain GPT-4 raised practice scores but cut exam scores 17 % (crutch effect); a hint-only tutor removed the harm. | [Kestin et al. 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12179260/), [Bastani et al. 2025](https://doi.org/10.1073/pnas.2422633122) |
| Pre-questions | One or two questions before a segment improve memory of what they ask about, and reduce mind-wandering; effects on unasked content are small. | [Carpenter & Toftness 2017](https://doi.org/10.1016/j.jarmac.2017.07.010), [Pan et al. 2020](https://sc-pan.github.io/pdf/PSSB_2020.pdf), [Pan & Carpenter 2023](https://doi.org/10.1007/s10648-023-09814-5) |
| Short sessions, attention span | Short sessions help mainly by creating spacing and retrieval; quizzes inside lectures reduce mind-wandering. The "goldfish attention span" is a myth, and there is **no good evidence that attention span can be trained** as a general capacity (brain training barely transfers). | [Szpunar et al. 2013](https://doi.org/10.1073/pnas.1221764110), [BBC 2017](https://www.bbc.com/news/health-38896790), [Simons et al. 2016](https://doi.org/10.1177/1529100616661983) |
| Streaks and gamification | Small positive effect on learning (g = 0.49). A broken streak lowers later engagement; letting people repair it softens this. | [Sailer & Homner 2020](https://doi.org/10.1007/s10648-019-09498-w), [Silverman & Barasch 2023](https://doi.org/10.1093/jcr/ucac029) |
| Interleaving | Works best for easily confused categories (g = 0.42 overall, 0.34 math); unclear for prose. | [Brunmair & Richter 2019](https://pubmed.ncbi.nlm.nih.gov/31556629/) |

## Design principles for the platform

1. **Podcast mode alone is the weakest mode.** Every episode gets active elements: 1–2
   spoken pre-questions at the start, answered inside the episode, and a short recall check
   at the end.
2. **Quizzes ask for spoken short or free answers** with immediate corrective feedback;
   multiple choice only as a fallback. "Answer in your head, then hear the answer" is allowed
   when speaking is awkward (metro).
3. **Spaced repetition tracks concepts, not episodes.** Each answer becomes an FSRS rating
   (Again/Hard/Good/Easy); due concepts drive the daily quiz and **review episodes**.
4. **The tutor makes the listener produce, never just tells.** Order: recall → explain why →
   apply → only then "what do you think?". Anchor it to the book text and reference answers;
   hints, not answers.
5. **Session length grows as a habit feature, not as "attention training".** No claim that
   the app trains attention.
6. **Streaks with freeze/repair**; never shame a broken streak.
7. **No conversation mode while driving.**

## Open

- Whether Spanish-language audio changes any of this: no studies found specific to it.
- How well an AI grader agrees with a human on short spoken answers: test with real answers
  before trusting automatic FSRS ratings.
