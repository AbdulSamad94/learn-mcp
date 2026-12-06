# Bad tool vs. good tools: why design decides what the model calls

The model never reads our code. It picks a tool, and fills in its arguments, only from the tool's **name**, **description**, **input schema** and **annotations**. `src/bad-tool.ts` crams every note action into one tool, `do_note`; `src/index.ts` splits them into `list_notes`, `get_note`, `create_note` and `delete_note`.

| | ❌ `do_note` (bad) | ✅ `create_note` and friends (good) |
| --- | --- | --- |
| **Name** | A vague verb. claude.ai searches tool names for the user's words ("save", "note", "delete"), and `do_note` matches almost nothing, so it may never be shown to the model. | One action per tool, named the way users talk: *list / get / create / delete* + *note*. |
| **Description** | None. The model has to guess what the tool does and when to use it. | Says what it does, **when to use it**, and what to call first (e.g. "call list_notes first to find the ID"). |
| **Input schema** | `action: string` and `data: any`. The model invents values like `"save"` or `"remove"`, which the code doesn't accept. | Required fields, length limits (title ≤ 100, body ≤ 5,000), a tag pattern and a max of 5 tags, a UUID format for IDs. Bad calls fail early, with a message saying which field is wrong. |
| **Output** | `"ok"`, with no ID, so the model can't read or delete the note it just made. | A short text summary **plus** `structuredContent` that matches an `outputSchema` (the note with its `id`), which both the model and a UI can use. |
| **Annotations** | None, so the host can't tell a read from a delete and has to treat every call as risky. | `readOnlyHint` on list/get, so hosts can run them without asking; `destructiveHint` on delete, so hosts ask the user to confirm. |
| **Errors** | `throw new Error("bad action")`: an opaque failure, and `"ok"` even when nothing was deleted. | `isError: true` with a recoverable message: "No note has the ID …. Call list_notes to see the notes that exist." |
| **Granularity** | One tool does everything, so a harmless read and a permanent delete share the same permissions. | Four small tools: a host can allow the reads and confirm the delete. |

**The result:** with the good design, the model finds the right tool from the user's own words, sends valid arguments first time, and recovers from mistakes on its own. With the bad one, it guesses, often wrongly, and every call looks equally dangerous to the host.

## Lesson from testing: our tools compete with the app's own tools

The first test prompt, "Remember for me: call Ali Traders…", never reached `create_note`: Claude and ChatGPT saved it to their **built-in memory**. A tool is picked from the user's words, and "remember" matches the host's memory tool better than ours. The fix was in the descriptions, not the code: each one now starts with **"Stockroom notes"**, the product name users say, and `create_note` says to use it rather than the chat app's own memory. The server also sends `instructions` describing what it is for.
