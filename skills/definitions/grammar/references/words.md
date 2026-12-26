# Word rules

## The verb, not the noun (STE 3.7)

**Test: is an action frozen into a noun?**

Bad: `It performs an analysis of the log.`
Good: `The tool analyzes the log.`

Bad: `The wrapper provides assistance to the caller.`
Good: `The wrapper helps the caller.`

Also: fancy ways to say is. `Serves as`, `stands as`, `boasts` and `features`
are `is` and `has` wearing a costume. Just write `is`.

`tools.spectre.prose` reports `nominalization` as hard, and catches the frozen-action
shape. It cannot catch `serves as`, which is a person reading it.

## No phrasal verbs (STE 9.3)

**Test: does the meaning come from the parts, or from the combination?**

Bad: `Spin up the job.` Good: `Start the job.`
Bad: `Hand off the change.` Good: `Give the change to the reviewer.`
Bad: `Rule out the config.` Good: `Ignore the config.`
Bad: `Circle back to the diff.` Good: `Read the diff again.`

The standard's reason is that the meaning is not predictable from the parts, and
both non-native readers and translation systems mishandle it. A model reading
`hand off` is in the same position as a reader who does not know the idiom.

## Cap a noun cluster at three words (STE 2.1, not implemented)

**Test: how many nouns are stacked on each other?**

`fuel pump valve` is three and fine. `high pressure fuel pump inlet valve
assembly` is six and unreadable.

`tools.spectre.prose` does not check this one, and the skill says why: it needs
part-of-speech tagging, and a regex false-positives on every hyphenated
compound. It is a judgement. Count the stack.

Three is a ceiling, not a target. The rule says when a cluster is too long. It
does not say to pull a legal two-word phrase apart into an `of`-chain, which
makes the text heavier than the source was. `the database query times` is three
words and shorter than `the times of the database queries`.

## Say what it does, not how it feels

**Test: could this sentence appear unchanged in another project's docs?**

If yes, it says nothing about this one.

`The database stays close at hand`, `SQL you can read`, `types that follow your
schema` name a feeling. The fix names the mechanism or a number:
``.toSQL()`` returns the exact string sent to the database. A column rename fails
the build.

Then ask what the sentence tells the reader to do or know. If you cannot restate
it as a concrete instruction, a fact, or a number, cut it. This is the sharpest
check in the file, and it is mechanical.

## The rest of the residue

These are not STE rules. The standard has nothing to say about them, and they
earn their place by costing a decode.

**Not just X, but Y** Delete `not just` and read what is left. The
clause after `but` is the point, and the setup makes one claim feel like two.

**Rule of three** Count the items. Forcing two real points into
three is a shape the writer wanted rather than a number the content has.

**False ranges** Do both ends sit on one scale? `from 200ms to 3
seconds` is a scale. `from types to docs, from tests to release` is not, so list
the things.

**Boldface and inline headers** Read the paragraph with the
bold removed. If it still reads, the bold is decoration. A bold lead-in that
names the item and is followed by genuinely new detail is fine: **Schema in
TypeScript.** Tables live in one file.

**Generic conclusions** Could this sentence be in any document?
State the specific plan or the fact, or end without a conclusion.

**Mannered prose** Aphorisms, rhetorical fragments for effect,
personified code (`the plan holds it`), figurative verbs (`rides along`). Say
what you mean.

## Hyphens join words that work as one unit (STE 2.2, 8.2)

**Test: do these two words mean one thing?**

`well-known`, `file-level`, `read-only` are one word each and take a hyphen.
`the file level` is two words and takes a space.

If an approved term is unavoidably longer than three words, write it in full at
first use, then either hyphenate the words that function as one unit or give it a
short form and use that consistently after.
