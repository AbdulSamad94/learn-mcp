# Step 02 notes: Designing good tools

**Live MCP URL:** https://learn-mcp-step-02.abdulsamad94.workers.dev/mcp

## What changed from step 01

`greet` and `get_time` are replaced by a notes toolset stored in **Workers KV** (namespace `learn-mcp-step-02-notes`, bound as `NOTES`):

| Tool | What it does | Annotations |
| --- | --- | --- |
| `list_notes` | Titles, tags and IDs of saved notes, paginated (`limit` 1–50, `cursor`) | `readOnlyHint`, `idempotentHint` |
| `get_note` | One note in full, by ID | `readOnlyHint`, `idempotentHint` |
| `create_note` | Saves a note: `title` (≤100), `body` (≤5,000), up to 5 lowercase `tags` | not read-only, not destructive |
| `delete_note` | Permanently deletes a note by ID | `destructiveHint`, `idempotentHint` |

Every tool returns a short text summary **plus** `structuredContent` that matches its `outputSchema`. Unknown IDs return `isError: true` with a message telling the model what to do next (call `list_notes`), instead of throwing.

## Files

- `src/index.ts`: the four tools. The handler is created once; the factory builds a new `McpServer` per request. `env.NOTES` comes from `cloudflare:workers`.
- `src/notes.ts`: the Zod `Note` schema and the KV helpers. Each note is stored at `note:<id>`, with a small summary in KV **metadata**, so `list_notes` makes one KV call instead of one per note.
- `src/bad-tool.ts`: a deliberately bad `do_note` tool (not registered). `DESIGN.md` compares it with the good tools.
- `test/notes.test.ts`: create → list → get → delete round trip, a not-found error, a schema rejection, and 20 concurrent creates.

## Why the notes can't live in memory

Cloudflare runs many copies (isolates) of the Worker in many places, starts and stops them at will, and any copy may answer the next call. A note saved in one copy's memory would be missing when another copy answers `list_notes`, and gone entirely when that copy is shut down. KV is shared by every copy. It is eventually consistent (a change can take up to a minute to reach other regions), which is fine for notes.

## Run, test and deploy

```bash
npm install
npm run typecheck
npm test
npm run dev        # http://localhost:8787/mcp (local KV, separate from the live one)
npm run deploy
```

Created once with: `npx wrangler kv namespace create learn-mcp-step-02-notes` (the ID is in `wrangler.jsonc`; it is not a secret).

## Tool-selection test prompts (no tool names)

| # | Prompt | Expected tool |
| --- | --- | --- |
| 1 | "Add to my Stockroom notes: call Ali Traders on Monday about the March order. Tag it follow-up." | `create_note` |
| 2 | "What's in my Stockroom notes?" | `list_notes` |
| 3 | "Open my Stockroom note about Ali Traders and read it to me." | `list_notes` → `get_note` |
| 4 | "Jot down in Stockroom that Hassan Stores wants a 5% discount on bulk rice." | `create_note` |
| 5 | "I've called Ali Traders, so delete that Stockroom note." | `list_notes` → `delete_note` (asks to confirm if the tool's permission is "Ask") |

**What I found:** my first prompts said "Remember for me…", and Claude and ChatGPT saved it in their **own built-in memory** instead of calling `create_note`. My tools compete with the app's built-in tools. Fix: every description now starts with "Stockroom notes" and says to use it rather than the app's memory, the server sends `instructions`, and users naturally say "my Stockroom notes".

If a tool is never picked, change the words at the start of its name or description to the words users actually say (for example, add "remember" or "jot down" to `create_note`'s description).

## Screenshots

- `claude.png`: Claude picking the right notes tool
- `chatgpt.png`: ChatGPT picking the right notes tool

## Reflection

<!-- Write these three lines yourself, in your own words. -->
- What I learned: basic so nothing much
- What was hard, and how I got past it: chatgpt and claude were using their memory to do the task i changed the description, insturction and prompt so it uses the mcp server
- What I will learn next on my own: resources and prompts
