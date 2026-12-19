# Guard the Context Window

The context window is finite and non-renewable within a session. Every token should
be worth its cost.

Why: Context overflow degrades reasoning quality, creates compression artifacts,
and halts progress.

Pattern:

- Isolate large payloads. Route verbose outputs, screenshots, and large documents
  to subagents. The main context gets summaries, not raw data.
- Batch file reads. Call `tools.spectre.files` to read several JSON, Markdown,
  or log files in one call under a byte budget before a script joins them.
- Follow up on the same child. When a delegated summary omits what you need,
  continue that child with the gap named. A new child re-reads the payload the
  delegation existed to avoid.
- Keep frequently used content inline. Templates and references used on every
  invocation belong in the skill file, not in separate files that cost a read
  each time.
- Size phases and cap scope. Limit files per phase, set turn budgets, account for
  mechanism costs.

The human half of this is `principle-laziness-protocol`: the same finite
budget, spent by the person reading the code instead of the agent reading the
payload.
