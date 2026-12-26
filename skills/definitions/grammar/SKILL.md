# grammar

The rules of ASD-STE100 Simplified Technical English, plus the tells the standard
does not cover. One word, one meaning, one named actor, one claim per sentence.

Load this when the text reads wrong and you cannot say which part is wrong: a
sentence too long or hard to parse, nobody named as the actor, the wrong tense, a
word bigger than the fact, one thing going by several names, a document that is a
wall of text, a heading that is just a noun, a list of fourteen items, or a
semicolon holding two clauses together.

STE wins every contradiction with a local rule. Where it does, the local rule is
gone rather than negotiated, and what survives here is what STE does not cover. STE
is a floor rather than a ceiling: it governs aerospace maintenance prose and is
silent on developer prose, so the residue here carries its own numbers rather than
one from the standard.

The dictionary is absent. Issue 9 restricts reproduction of its ~900 approved
words to eight categories of organisation, and this project is in none of them.
What carries instead is the principle underneath: the plainest available word, and
the same word for the same thing every time.

## Why this body trips its own linter

`tools.spectre.prose` reports the marketing adjectives in the section below, and it is
right to. They are the list of the words the rule bans, so naming them is the rule.
The only way to clear the finding would be to stop naming them, which would leave
the rule unusable.

Every other hard rule is clean in this file, and the passive-voice findings are
advisory: the actor is genuinely irrelevant in a sentence about how a prompt reads.

## What has an instrument

`tools.spectre.prose` checks the mechanical half. Seven rules: semicolon, phrasal
verb, nominalization, marketing adjective, long sentence, passive voice, and
present perfect. Five are hard and two are advisory, so a clean run is not a
clean sentence.

```js
await tools.spectre.prose({ targets: ["skills/definitions/grammar/SKILL.md"], disable: ["marketing-adjective"] })
await tools.spectre.prose({ text: "<markdown>" })
```

That one disables the marketing adjectives, because the section below names them
and naming them is the rule. Every other hard finding in this file is a real one.

Advisory means a finding that never fails anything: passive voice, because "is
left" is correct when nothing did the leaving, and the present perfect, because
`has not been read at source` carries a hedge the simple past cannot.

The rest is a person reading the page. Whether a sentence lands, whether a word
sounds bigger than the fact, and whether a heading says what is under it have no
command that answers them. The ripwire map records that as `none`, and the
floor is that the reader decides.

Two rules are deliberately not implemented, because a regex cannot do them
without constant false positives: capping a noun cluster at three words needs
part-of-speech tagging, and spotting a dropped article needs semantics. Both are
in the references below as judgement.

The references below are grouped by what they fix, not by what a prompt looks like.
A prompt naming a long sentence is a sentence rule. A prompt naming marketing
adjectives is a word rule. The grouping is for a reader who already knows which
one they are looking for, not for the router.

## Before you rewrite

**Test: after the rewrite, does the text still say what it said before?** The standard removes ambiguity, not content. A sentence of approved words that states something false is a worse failure than a sentence with one unapproved word. Read `references/meaning.md` before you replace a word. It holds the four moves when no approved word carries the meaning, the substitution test, and the proposition list.

## Prefer the plain word (STE 1.x)

**Test: is the longer word clearer?**

Use, not utilize. Next, not subsequent. If, not in the event that. Buy, not
purchase.

The words that sound bigger than the fact: crucial, delve, enduring, enhance,
garner, interplay, intricate, landscape, pivotal, showcase, tapestry,
testament, underscore, vibrant.

The words that sound technical and mean nothing here: substrate, wedge, vector,
locus, vantage, nexus, harness, bedrock, scaffolding, modality, paradigm,
gold-plating, ratchet, endgame, north star, flywheel.

Substrate becomes base. Wedge in becomes add. Gold-plating becomes more than the
job needs. Endgame becomes the last phase.

`tools.spectre.prose` reports `marketing-adjective` as hard for the small set that
claims quality without showing it: seamless, robust, cutting-edge, effortless,
blazing-fast, world-class, state-of-the-art, game-changing, best-in-class.

## References

Read only the reference the task needs.

| File | Read it when |
| --- | --- |
| `references/meaning.md` | You rewrite or challenge a claim, a hedge, a term, or an attribution. |
| `references/sentences.md` | You fix voice, tense, length, punctuation, or the connection between sentences. |
| `references/words.md` | You replace a word, a verb, or a phrase, or reshape a noun cluster or a hyphen. |
| `references/structure.md` | You reshape paragraphs, lists, headings, or tables, or the visible items in one group. |
