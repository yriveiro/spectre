# Sentence rules

## Active voice, and name the actor (STE 3.6)

**Test: who is doing this, and did the sentence say so?**

STE requires the active voice in a procedure. In descriptive text, passive is
correct only when the actor is unknown or irrelevant to the reader.

The rule this set did not have before: **the actor is named, not implied.** "The
state is synchronized" names nobody. "The tool synchronizes the state" names
the actor. "The system handles it" is the worst of the three because it looks
specific and is not.

This is the rule that matters most for a model reading the sentence. Passive
voice costs a human a re-read. An unnamed actor costs a model a guess, and a
model cannot call to ask.

Bad: `State is validated before the write proceeds.`
Good: `The compiler validates the query before the write proceeds.`

`tools.spectre.prose` reports `passive-voice` as advisory, because "is left" is
correct when nothing did the leaving.

**Naming the actor is not free.** The standard asks for the active voice in
descriptive writing as much as possible, not at any cost. The passive is correct
when the actor is unknown, when the actor does not matter to the reader, and when
the active would force you to name someone the source never named.

Inventing a subject to escape the passive is a fabrication. "Backups should be
taken frequently" never says whose obligation a backup is, so "The teams must
take backups frequently" adds a fact.

If a passage needs an actor on every sentence and the source supplies none, the
passage is a procedure wearing descriptive clothes. Reclassify it and use the
imperative, which removes the passive and the invented actor at once.

## Simple tenses (STE 3.2)

**Test: is the compound tense carrying something the simple past cannot?**

Permitted: infinitive, imperative, simple present, simple past, simple future,
past participle as an adjective. Banned: present perfect, past perfect, compound
auxiliaries.

Banned: `We have received the report.`
Allowed: `We received the report.`

**This is the one place the standard does not win, and the reason is a claim
rather than a sentence.** `The hook has not been read at source` and `The job
has completed` say something the simple past cannot. Present perfect marks
current relevance, and current relevance is the point. Rewrite as `The report is
not verified at source` and the meaning survives.

So: simple past where the simple past is true, compound where the relevance is
the claim. `tools.spectre.prose` reports `present-perfect` as advisory for this
reason.

## Length

**Test: is the sentence over 25 words?**

STE caps instructions at 20 words and descriptive prose at 25. The linter
enforces 25, because telling a procedure from a description needs a context it
does not have. The 20 is a judgement.

Under STE 8.4 to 8.7 an inline code span, a link and a hyphenated compound each
count as one word, so a long snippet does not make a short sentence long.

Meet the limit by splitting, never by deleting. When a sentence will not fit,
ask which proposition needs a sentence of its own. Never ask which words can go.

A rollback is a possible step when a release caused the incident, and it does not
help when a data migration caused it. Cutting that to "A rollback is a possible
step" keeps every approved word and loses the condition, which was the point.

## One instruction per sentence (STE 5.2)

**Test: does the sentence ask for two things?**

`Open the file and read line 3, then check it against the spec` is three
instructions in one sentence. Split it, or make it a numbered list.

Judge by the count and not by whether it reads well in one pass. A reader cannot
compute whether a sentence lands, and a rule a reader cannot compute is a rule
nobody applies.

## No semicolons (STE 8.1)

**Test: is there a semicolon anywhere?**

STE bans the mark outright. Rule 8.1 permits every other standard punctuation
mark, so the em dash is legal and stays legal here.

Bad: `The agent deletes the file; then it logs the path.`
Good: `The agent deletes the file. Then it logs the path.`

Replace a semicolon between two clauses with a full stop. Turn a semicolon list
of four or more items into a vertical list under STE 4.3.

## Keep the subject, the verb, and the article (STE 4.2, 4.5)

**Test: was a word dropped to make the line shorter?**

Bad: `Files not backed up will be lost.`
Good: `The tool does not back up files. Files that are not backed up are lost.`

A dropped word spends the budget the work needs, so put it back.

The rule keeps articles. It does not add wrong ones. `use` is uncountable in
this sense, so "a high CPU use" is wrong and "high CPU use" is right.

## Connect with plain words (STE 4.4)

**Test: does the connection between two sentences have a word in it?**

`and`, `but`, `then`, `thus`, `as a result`. Do not rely on adjacency plus tone.
Two sentences next to each other with no connective read as a sequence, whether
or not that is what you meant.
