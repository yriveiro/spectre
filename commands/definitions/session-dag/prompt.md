Publish an interactive DAG of the session's active context and its subagent sessions. The canvas includes message text and tool input and output.

```js
await tools.spectre.canvas({ action: "publish", content: { kind: "session" } })
```

If the text after `The user added: ` contains a `ses_...` token, pass it as `content.sessionID`. Otherwise omit `sessionID` to use the calling session. To replace an existing `art_...` artifact, use `action: "update"` and pass that artifact ID as `id`.

Report the returned `id` and `url`. On refusal, report `problem` instead.
