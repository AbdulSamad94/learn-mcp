# Step 03 notes: Resources and prompts

**Live MCP URL:** https://learn-mcp-step-03.abdulsamad94.workers.dev/mcp

## What changed from step 02

The same Stockroom notes (own KV namespace `learn-mcp-step-03-notes`) are now reachable **three ways**:

| Feature | Primitive | Who picks it | Why it's this primitive |
| --- | --- | --- | --- |
| `list_notes`, `get_note` | Tool (read-only) | The **model** | The model needs to find and read notes on its own mid-task, e.g. to answer "what did Hassan Stores want?" |
| `create_note`, `delete_note` | Tool (writes) | The **model**, with the host asking the user | Actions with side effects can only be tools; resources and prompts never change data. |
| `note://{id}` | **Resource** (template, listed via `resources/list`) | The **user or app** | A rep attaches one account's note to the chat as context, the way you attach a file. Read-only data at a URI, no model decision needed. |
| `summarize_notes` (optional `tag`) | **Prompt** | The **user** | A manager picks one ready-made request from the menu; it fills in instructions that tell the model to use the tools and resources. |

**Should anything move?** No. `get_note` and the `note://` resource deliberately overlap: the tool is for the model, the resource for the user. If the summary procedure grows (formatting rules, examples, per-company variations), it should become a **skill** in step 10 rather than a longer prompt.

## Files

- `src/index.ts`: the four tools, plus `registerResource("note", new ResourceTemplate("note://{id}", { list }))` and `registerPrompt("summarize_notes")`. `create_note` and `delete_note` call `mcpHandler.notify.resourcesChanged()`.
- `src/notes.ts`: Zod schemas and KV helpers (unchanged from step 02).
- `test/notes.test.ts`: the step 02 tool tests.
- `test/resources-prompts.test.ts`: `resources/list` shows each note as `note://{id}`, `resources/read` returns its text, an unknown note errors, `prompts/list` shows the optional `tag`, and `prompts/get` builds messages that name `list_notes` and `get_note`.

## The list-changed notification

When a note is created or deleted, the server publishes `notifications/resources/list_changed` through the handler's `notify` controls. Under the 2026-07-28 spec there are no sessions, so a client that wants notifications opens a long-lived **`subscriptions/listen`** stream and says which ones it wants.

**Why it only reaches clients with an open stream on the same handler:** `createMcpHandler` uses an **in-memory** event bus, one per Worker copy (isolate). `notify` delivers only to listen streams held open by *that* copy. A client whose stream is on another copy, or that has no stream open, never sees it.

**Why that's fine here:** the notification is only a hint to re-fetch the list. A client that misses it still gets the right list the next time it calls `resources/list`, because the notes themselves live in KV. To deliver across all copies we would need a shared channel such as a Durable Object (step 11) or the Events extension (step 15).

**Watching it arrive** (verified locally against `npm run dev`):

```bash
M='"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{},"io.modelcontextprotocol/clientInfo":{"name":"curl","version":"1"}}'

# Terminal 1: hold a listen stream open
curl -N localhost:8787/mcp -H content-type:application/json -H "accept: application/json, text/event-stream" \
  -H mcp-protocol-version:2026-07-28 -H "mcp-method: subscriptions/listen" \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"subscriptions/listen\",\"params\":{\"notifications\":{\"resourcesListChanged\":true},$M}}"

# Terminal 2: create a note while it is open
curl localhost:8787/mcp -H content-type:application/json -H "accept: application/json, text/event-stream" \
  -H mcp-protocol-version:2026-07-28 -H "mcp-method: tools/call" -H "mcp-name: create_note" \
  -d "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/call\",\"params\":{\"name\":\"create_note\",\"arguments\":{\"title\":\"Listen test\",\"body\":\"hi\"},$M}}"
```

Terminal 1 first prints `notifications/subscriptions/acknowledged`, then `notifications/resources/list_changed` as soon as terminal 2 creates the note.

## Why MCP prompts are rarely used today, and how skills differ

Prompts are still in the spec, but few clients surface them well: they need a menu or slash command, they show up differently (or not at all) from one client to the next, and they only run when a person remembers to pick one. A **skill served over MCP** (step 10) is a procedure the **model** loads by itself when a task needs it: only its short description sits in context until then, and the full instructions load on demand. So a skill works the same in any client that supports skills, without the user having to know it exists. That is why reusable procedures move to skills in step 10, and prompts stay limited to this step.

## Run, test and deploy

```bash
npm install
npm run typecheck
npm test            # 8 tests
npm run dev
npm run deploy
```

## Testing in the clients

- **Claude (claude.ai / Desktop):** add this step's URL as a new connector (turn off step 01 and 02 in the chat). First create a note or two by chatting ("Add to my Stockroom notes: …"). Then, in a new chat, open the **+** menu → the connector → pick a **note** to attach it as a resource, and ask about it. In the same **+** menu, pick **Summarize my Stockroom notes** (optionally enter a tag) to run the prompt.
- **ChatGPT:** custom MCP servers in ChatGPT use **tools** only; at the time of writing it does not show MCP resources or prompts in its interface. The tools still work there. The resource and the prompt are shown in the **MCP Inspector** instead.
- **MCP Inspector:** `npx @modelcontextprotocol/inspector`, transport **Streamable HTTP**, URL = the live URL → **Connect**. **Resources** tab → List Resources → click a `note://…`. **Prompts** tab → List Prompts → `summarize_notes` → enter a tag → Get Prompt.

## Screenshots

- `claude.png`: a note attached as a resource and the prompt run in Claude
- `chatgpt.png`: ChatGPT (or the MCP Inspector) showing the resource and the prompt

## Reflection

<!-- Write these three lines yourself, in your own words. -->
- What I learned: Learned why claude connector/plugins better than chatgpt, how claude have more features for plugin than chatgpt
- What was hard, and how I got past it: nothing much yet
- What I will learn next on my own: authentication
