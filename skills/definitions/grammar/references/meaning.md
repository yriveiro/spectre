# Meaning and truth

## Never change a fact to fit a word

**Test: after the rewrite, does the text still say what it said before?**

The standard removes ambiguity, not content. A sentence of approved words that
states something false is a worse failure than a sentence with one unapproved
word. The dictionary constrains the wording of a fact, and never licenses a
change to the fact.

Every word rule in this skill is under this one. When no approved word carries the
meaning, four moves, in this order:

1. Restructure the sentence so approved words carry the idea in a different
   shape. Most cases end here.
2. Use an approved verb phrase rather than one word: `get access to` for
   `access`, `make sure that` for `check`, `find the cause of` for `diagnose`.
3. Declare a technical noun or verb from the project glossary and record it.
   That is STE 1.5, and it is the move that makes the rest of the standard usable.
4. Keep the accurate word and flag it, with the reason, in what you hand back.

The move that is forbidden is taking the nearest plain word and accepting the
shift. The result looks compliant and reads plausibly, which is why it survives
review. A limit on how much data can be lost after a failure became a limit on
how much can decrease, because `decrease` was plain and `loss` was not. The
sentence was compliant and wrong. Data is not smaller after a failure. It is gone.

**Test every substitution, not only the hard words.** Write the source word's
meaning in context, in your own words. Write the candidate's single approved
meaning. If the two are not the same, the substitution is invalid, and you are
back at move one.

Near misses are worse than distant ones, because they survive a quick read.
`stop` for a failure, because a stop can be intentional and a failure cannot.
`find` for monitoring, because finding is an event and monitoring is continuous.
`change` for a migration, because the source named one specific operation.

Never invent a ruling to justify a substitution. If you did not check the
candidate against a dictionary, say that you did not.
`tools.spectre.prose` reports a missing entry as `unknown` rather than as not
approved, and that distinction is the whole point.

**Before and after a rewrite, list the propositions.** Each fact, each relation,
each qualifier. Then check the output against the list: nothing dropped, nothing
altered to fit a word, nothing added that the source did not say, every hedge
still there, and every object of a transitive verb still attached. A rewrite
that fails any of those is not compliant, whatever its word list says.

## Keep modality exactly (STE 3.2)

**Test: does the rewrite still say what the author was confident about?**

`May have failed` and `failed` are different claims. A hedge is the author's
stated uncertainty, and it is content.

`tools.spectre.prose` never flags `may`, `might` or `could` at all. A linter that
pressured hedges out would rewrite claims into facts.

This set decides against the standard here, so it is worth saying why in one
place. The standard approves `can` and `must` and does not approve `may`, `might`
or `could`. Its reason is that a technician must not act on an unverified claim.
That reason does not transfer. Here a hedge is the writer reporting the limit of
what they checked, and deleting it does not make the claim more true. It makes it
a fact nobody established.

So: hedge down to one qualifier, never to zero. "Could potentially possibly be
argued that it might" becomes `may`. "May have failed" stays.

## One word, one meaning (STE 1.1 to 1.3)

**Test: does this paragraph use two words for one thing?**

`Protagonist`, `main character`, `central figure` and `hero` in one paragraph
are four words the reader must map onto one referent. Pick one and repeat it.

One term, one concept. Once a thing is called `the leaf`, it is `the leaf` for
the rest of the document. `principle-*` bodies, `playbook-*` bodies and this
skill all hold to that.

The standard is stricter than this. It restricts every word to its approved
dictionary sense and one part of speech, which is checkable only against the
~900-word dictionary this project does not carry. What carries is the part that
survives without it: consistency within a document.

## Define a domain term once (STE 1.5 to 1.13)

**Test: is this term common English, and is it defined where it first appears?**

A technical noun is fine. An undefined one is not. `ripwire`, `evalmirror`,
`advisory-free` and `notALeaf` each get one sentence where they first appear and
are plain afterwards.

This is the standard's own terminology allowance: a project defines its own
approved technical nouns and verbs beyond the base dictionary. That allowance is
real STE, and it is the escape hatch that makes the rest of the standard usable.

## Conserve a word for one part of speech (STE 1.2)

**Test: am I using this word as a noun and a verb in the same document?**

`Apply oil to the valve` with oil as a noun. Not `Oil the valve`, unless the
document declared oil a verb. Prefer the form that reads unambiguously.

## Vague attributions belong to evidence

`Experts believe`, `industry reports suggest`, `it is widely known`: either name
who, or delete. This is not a word-choice rule but a truth rule, so
`principle-evidence` owns it and holds this for technical claims.
