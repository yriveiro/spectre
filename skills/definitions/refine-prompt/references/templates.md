# Prompt templates

Pick the template for the task type from Phase B of the skill. Keep the heading
order, replace each angle-bracket slot with a concrete value or a labelled
assumption, and drop a section that has nothing to say. Every template ends with
the same `# Skills`, `# Assumptions`, and `# Open questions` blocks.

## Debug

```markdown
# Task
Fix <the defect> in <target>.

# Context
<where it happens, when it started, recent changes>

# Inputs
<error text, logs, reproduction steps, paths, versions>

# Requirements
1. <the failing case now passes>
2. <neighbouring behaviour still holds>

# Constraints and non-goals
<files to leave alone, frameworks to keep, related bugs to skip>

# Output
<patch, failing test, explanation>

# Done when
<the command and its expected result>

# Skills
- skill({ id: "<id>" }) — <requirement it covers>

# Assumptions
- Assumption 1: <default; change if wrong>

# Open questions
- <only a missing answer that changes the fix>
```

## Code change

```markdown
# Task
Add or change <behaviour> in <target>.

# Context
<repo area, why the change is needed, who uses it>

# Inputs
<paths, symbols, data shapes, versions, designs>

# Requirements
1. <testable outcome>
2. <edge case handled>
3. <compatibility with existing callers>

# Constraints and non-goals
<language, tools, style rules, out of scope>

# Output
<code, tests, docs>

# Done when
<the commands that pass or the result to show>

# Skills
- skill({ id: "<id>" }) — <requirement it covers>

# Assumptions
- Assumption 1: <default; change if wrong>

# Open questions
- <only a missing answer that changes the change>
```

## Refactor

```markdown
# Task
Reshape <target> while keeping its observable behaviour.

# Context
<current structure, the pain it causes>

# Inputs
<files, callers, public API, test commands>

# Requirements
1. <the target structure>
2. <external behaviour stays identical>
3. <callers migrated>

# Constraints and non-goals
<no feature changes, compatibility limits, files out of scope>

# Output
<diff, commit split>

# Done when
<the test suite passes and no observable behaviour changes>

# Skills
- skill({ id: "<id>" }) — <requirement it covers>

# Assumptions
- Assumption 1: <default; change if wrong>

# Open questions
- <only a missing answer that changes the plan>
```

## Performance

```markdown
# Task
Move <metric> for <path> from <baseline> toward <target>.

# Context
<workload, environment, how the metric is measured>

# Inputs
<profile, numbers, data size, code paths>

# Requirements
1. <measured improvement against the baseline>
2. <no regression in the checked paths>

# Constraints and non-goals
<allowed tools, compatibility limits, paths out of scope>

# Output
<change plus before and after measurements>

# Done when
<the same benchmark command reports the target>

# Skills
- skill({ id: "<id>" }) — <requirement it covers>

# Assumptions
- Assumption 1: <default; change if wrong>

# Open questions
- <only a missing answer that changes the measurement>
```

## Investigate

```markdown
# Task
Answer <question> about <system> with evidence.

# Context
<what is already known, why the answer matters>

# Inputs
<repo, paths, logs, docs, starting points>

# Requirements
1. <cite the file and line for each claim>
2. <separate observed facts from inferences>

# Constraints and non-goals
<read-only unless a fix is asked for, areas out of scope>

# Output
<direct answer, evidence, remaining uncertainty>

# Done when
<every claim points at a source or is marked unverified>

# Skills
- skill({ id: "<id>" }) — <requirement it covers>

# Assumptions
- Assumption 1: <default; change if wrong>

# Open questions
- <only a missing answer that changes the answer>
```

## Compare

```markdown
# Task
Choose between <options> for <purpose>.

# Context
<constraints, timeline, who decides>

# Inputs
<option details, costs, constraints, examples>

# Requirements
1. <the criteria to judge by>
2. <evidence for each criterion>
3. <a recommendation with the runner-up named>

# Constraints and non-goals
<excluded options, what must not change>

# Output
<comparison table plus recommendation>

# Done when
<each criterion carries evidence and the recommendation follows>

# Skills
- skill({ id: "<id>" }) — <requirement it covers>

# Assumptions
- Assumption 1: <default; change if wrong>

# Open questions
- <only a missing answer that changes the choice>
```

## Write

```markdown
# Task
Write <document or section> for <audience>.

# Context
<purpose, reader, where the text appears>

# Inputs
<source facts, links, examples, existing draft>

# Requirements
1. <one idea per section>
2. <points the text covers>

# Constraints and non-goals
<length, format, tone, topics out of scope>

# Output
<file, message, or markdown>

# Done when
<what the reader can do after one pass>

# Skills
- skill({ id: "<id>" }) — <requirement it covers>

# Assumptions
- Assumption 1: <default; change if wrong>

# Open questions
- <only a missing answer that changes the text>
```

## Research

```markdown
# Task
Explain <topic or question> for <audience>.

# Context
<why this is needed, the depth, the setting>

# Inputs
<sources, terms, prior assumptions>

# Requirements
1. <the questions to answer>
2. <cite every source>
3. <mark uncertainty and gaps>

# Constraints and non-goals
<scope limits, time period, topics out of scope>

# Output
<structured answer with sources>

# Done when
<every claim is traceable or labelled>

# Skills
- skill({ id: "<id>" }) — <requirement it covers>

# Assumptions
- Assumption 1: <default; change if wrong>

# Open questions
- <only a missing answer that changes the answer>
```

## Plan

```markdown
# Task
Produce a plan for <goal>.

# Context
<current state, deadline, team, stakes>

# Inputs
<constraints, resources, dependencies, prior attempts>

# Requirements
1. <phases in order>
2. <dependencies named>
3. <verification for each phase>

# Constraints and non-goals
<budget, staff, excluded scope>

# Output
<phased plan with owners and checks>

# Done when
<a teammate can start phase one without questions>

# Skills
- skill({ id: "<id>" }) — <requirement it covers>

# Assumptions
- Assumption 1: <default; change if wrong>

# Open questions
- <only a missing answer that changes the plan>
```

## Brainstorm

```markdown
# Task
Generate <number> ideas for <problem>.

# Context
<audience, constraints, why now>

# Inputs
<examples, data, prior attempts>

# Requirements
1. <one line per idea>
2. <different angles>
3. <a feasibility note per idea>

# Constraints and non-goals
<banned ideas, budget, no ranking yet>

# Output
<a list of ideas>

# Done when
<every idea answers the brief and no two repeat>

# Skills
- skill({ id: "<id>" }) — <requirement it covers>

# Assumptions
- Assumption 1: <default; change if wrong>

# Open questions
- <only a missing answer that changes the ideas>
```
