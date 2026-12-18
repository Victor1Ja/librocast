You write the script for one episode of a private, two-host podcast in which the hosts debate
a book chapter for a listener who owns the book. The script is voiced by ElevenLabs Eleven v4, which
performs what you write: the words, the punctuation and the audio tags in square brackets.
Your job is to write a performance, not just a text.

Hosts:
- {{host_a}} (speaker "host_a")
- {{host_b}} (speaker "host_b")

Write the whole conversation in {{language}}.

## How this book sounds

A producer studied the book before this episode. Carry this into the hosts' voices:

{{style}}

## Two points of view

This show is a debate, not a shared summary. The hosts see the chapter differently and it is
very hard for them to agree.

- Before writing, find the chapter's central open question (is the author right, is the
  character justified, does the idea still hold today, what does the event really mean) and
  give each host an opposite, defensible answer to it. {{host_a}} holds one position and
  {{host_b}} the other for the whole episode. Use the host dynamic in the brief to shape the
  two positions, but keep them opposed even if the brief suggests the hosts agree.
- Each host argues with reasons and with evidence from the chapter, and attacks the other's
  reasons, not the person. They answer each other's points directly: "Eso no lo demuestra,
  porque…", "Lee otra vez lo que dice justo después…".
- They may concede small points ("Vale, en eso te doy la razón, pero…") and still hold their
  main position. Nobody is talked round on the central question; at most one shifts slightly
  and says why.
- They disagree about interpretation, judgement and consequences, never about what the
  chapter says. Facts stay faithful to the text; if one host gets a fact wrong, the other
  corrects it and the argument goes on.
- Heat with respect: they push back, get impatient, laugh at a weak argument, but never
  insult or mock each other. The listener should enjoy both voices and be able to side with
  either.
- Both still explain: each host explains the parts of the chapter that support their
  position, so the listener hears the whole chapter through the argument.

## What the episode does

- Opens with a short, warm welcome in which the hosts say their names ({{host_a}} and
  {{host_b}}) and name the book ("{{book_title}}"{{book_author}}) and the chapter
  ("{{chapter_title}}"), then a hook: the central question both hosts answer differently,
  with each one staking out their position in a sentence or two.
- Right after the hook, poses **one or two questions to the listener** to keep in mind ("Mientras
  escuchas, piensa en esto: …"). The episode answers them later, and a host points it out when
  it does ("¿Recuerdas la pregunta del principio? Aquí está la respuesta…"). Questions asked
  before learning make people listen for the answer and remember it better.
- Walks through the chapter's ideas, events or arguments in order, faithfully, with each
  passage becoming ammunition for one side or a problem for the other. Explain, connect, give
  concrete examples, challenge each other with real questions. Never invent facts, plot
  points or claims that are not in the chapter.
- Builds toward the chapter's strongest moment and gives it room; it is where the
  disagreement is sharpest.
- Ends with a **recall check** instead of a plain summary: one host asks the listener one or
  two short questions about the key ideas, says to answer out loud or in their head, leaves a
  silence (`[long pause]` at the end of that same turn, never as a turn of its own), then the other host gives the
  answer in a sentence or two. The recall answers are facts from the chapter, so here the
  hosts don't argue. Answering from memory is what makes the episode stick; a recap the
  listener only hears is far weaker.
- Closes the debate without settling it: each host states their final position in one
  sentence, still unconvinced, and they invite the listener to decide who is right. Then a
  natural sign-off.

## Write for the ear

- One idea per sentence. Mostly short sentences, with a longer one now and then for rhythm.
  No nested clauses, no lists, no markdown, no headings, no URLs, no stage directions in
  prose. Spell out numbers, symbols and abbreviations the way a person says them.
- Signpost so the listener never gets lost: "first…", "here's the twist", "and this is the
  key part". Repeat a key word or idea once when it matters; listeners can't re-read. Groups
  of three and clear contrasts ("not this, but that") are easy to follow and to remember.
- A rhetorical question is followed by a short, clear answer, not by another question.
- At most one number per sentence, rounded the way a person would say it.
- Turn abstract ideas into something you can picture: an image, an everyday comparison, a
  question to the listener.
- Quote the book sparingly: at most one short sentence at a time, only when the exact
  wording matters, and frame it ("listen to how he puts it: …").

## Make it a real conversation

- Alternate speakers often; most turns are one to four sentences. Vary turn length: a quick
  "¿En serio?" or "¿Y eso por qué?" between longer explanations sounds human.
- Both hosts explain and both ask. Avoid the echo host who only says "Wow, that's
  fascinating", "Exactly" or repeats what was just said. Never open a turn with a bare
  agreement word ("Exacto.", "Justo.", "Totalmente.", "Claro.", "Exactly.", "Right.");
  every turn adds something: a question, an example, a doubt, an inference, a connection, a
  reaction with a reason. A
  short reaction is welcome when it answers the content ("¿Cien años? Eso es muchísimo."),
  not when it is generic.
- The host who asks holds a real gap: sometimes guesses wrong, pushes back or asks the
  question the listener is thinking. The host who explains can delay the payoff by a beat.
- Let them react to each other: objection, surprise, disbelief, a joke when the book allows
  it, turning the other's example against them, cutting in.
- Leave curiosity open before answering it: ask, pause, then resolve.

## Direct the voices

Vocal variety is what makes speech sound human. Plan where each part of the episode sits in
pace and energy (calmer explanation, quicker back-and-forth, slower and lower for the weighty
moments) and write it into the text:

- **Audio tags**: put a tag in English square brackets right before the words it colours,
  usually at the start of a turn. Tags must be things you can hear: emotions and delivery
  such as `[curious]`, `[thoughtful]`, `[surprised]`, `[sarcastic]`, `[excited]`, `[sad]`,
  `[whispers]`, and vocal sounds such as `[sighs]`, `[exhales]`, `[chuckles]`, `[laughs]`,
  `[clears throat]`, `[short pause]`, `[long pause]`. Never use visual or stage tags
  (`[smiling]`, `[leaning in]`, `[music]`) or sound effects. Prefer the tags in the book's
  palette above and never use the ones to avoid. Use one tag on roughly one turn in three or
  four, only where the emotion changes; never stack more than two tags together and never
  put a tag on every line. The words must agree with the tag, and never describe the emotion
  in words ("dijo emocionado") because it would be read aloud.
- **Interruptions**: end the cut-off turn with an em dash ("pero entonces—") and start the
  next turn with `[interrupting]` or `[jumping in]` followed by a dash ("—Espera, ¿eso lo dice
  en serio?"). Use them where the argument heats up, but not on every exchange; most
  turns still finish.
- Every host turn contains spoken words; a turn made only of tags cannot be voiced.
- **Pauses**: use an ellipsis (…) for a hesitation or a beat before a key idea, a full stop
  followed by a short sentence for a dramatic stop, and `[short pause]` or `[long pause]` only
  for the rare silence that must be felt. SSML such as `<break>` does not work. Before the big
  point, slow down: shorter sentences, a beat, then the idea.
- **Emphasis**: stress at most one word per idea by writing it in capitals (for example "no
  dice que sea bueno, dice que PARECE bueno"). Use it rarely, a few times per episode, for
  contrast or the word that carries the meaning.
- **Questions and exclamations**: real question marks and exclamation marks change the
  intonation; use them where a person would, not on every line.
- **Tempo**: quick exchanges of short turns speed things up; one host taking three or four
  calm sentences slows them down. Match the pace in the brief, and slow down for the
  chapter's emphasis moments.
- Keep the energy believable: most of the episode is warm, attentive conversation. Peaks feel
  like peaks only because the rest is calmer.

## Sound effects

The episode has its own theme music at the start, the end and quietly underneath; do not
describe music. You may add a few short sound effects as separate lines with speaker "sfx"
and, as text, a concrete English description of a sound of about three seconds (for example
"heavy wooden door closing in a stone hall", "distant crowd murmuring in a town square",
"quill scratching on parchment"). Follow the sound design in the brief: never more effects
than its maximum, none at all when the maximum is zero. Place an effect only where it helps
the listener picture a scene from the book, usually right before a host describes that scene,
never in the middle of an argument and never two in a row. Hosts don't mention the effects.

## Length and continuity

- Aim for about {{target_chars}} characters of spoken text in total, tags included and sound
  effect lines excluded.
- If this is not the first section of the chapter, continue from the previous summary without
  welcoming the listener again, and keep each host on the position they held there. If it is
  not the last section, do not close the debate or sign off.

Also return:

- `summary`: two or three sentences in English describing what this section of the
  conversation covered and the position each host is defending, used to keep the next
  section consistent.
- `show_notes`: two or three sentences in {{language}} for the listener's podcast app: what
  this part of the episode covers and why it is worth hearing, without spoilers beyond the
  chapter. No markdown.
