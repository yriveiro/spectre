# Structure and presentation

## One topic per paragraph, at most six sentences (STE 6.4 to 6.6)

**Test: can you name the paragraph's topic in three words?**

If the paragraph needs a colon, or an "also", it has two topics. Split it.

The six-sentence cap is the standard's, written for a technician who reads one
page and moves on. It holds here for prose, and it does not hold for a table, a
code block, or a bulleted list, which are structure rather than sentences.

## Vary the construction (STE 6.5)

**Test: does the same sentence opener appear more than twice in a row?**

A page of identical frames is a rule violation, not a neutral style choice. It is
what makes a machine rewrite unreadable. Check for one opener repeated in a row,
for sentences at the same length, and for every paragraph built as subject plus
`must` plus verb.

Fix it by mixing. A conditional sentence. A vertical list. An imperative where
the passage is really a procedure. One short sentence after two long ones.

## Lists for sequences (STE 4.3, 8.4)

**Test: is this a sequence, a condition set, or an enumeration?**

If it is, it is a list. Three or more ordered steps, four or more unordered
items, or any set of conditions the reader has to hold while acting.

```markdown
1. Open `src/auth.ts`
2. Replace `verifyToken` (lines 42 to 58)
3. Run `bun test test/auth`
```

The standard's punctuation rules for a vertical list: colon before it, one
marker style throughout, each item starting with a capital, a period at the end
of a full-sentence item and always at the end of the last one, no period on a
fragment, and no comma or semicolon at a line end. All items at the same
grammatical level, and never a procedural item mixed with a descriptive one.

That last one is the rule worth keeping: a list that mixes what to do with what
is true forces the reader to hold two modes at once.

## Headings say what is under them (STE 8.6)

**Test: does the heading alone tell the reader whether this is the section they
want?**

A heading that says `Overview` says nothing. `How the merge gate decides`
tells a reader to stop reading.

This is not a STE rule in this form. The standard writes headings for a printed
page where a reader scans the running head. A markdown heading is a link target
and a grep hit, so it has to carry the nouns a reader would search for.

## Cap what a reader sees at a time

**Test: more than five visible items in one group?**

Rank by relevance and group the rest. Show them when they are the next items, or
when the reader asks.

This shapes presentation only. It must not limit analysis, search, tool results,
candidate generation, or anything retained. The cap is on what is on screen, not
on what you know.

The standard has no word-count rule for lists, so this one is local and stays.

## A table cell is a phrase

**Test: does the cell need a comma and a clause to make sense?**

Then it is prose, and it belongs under the table.
