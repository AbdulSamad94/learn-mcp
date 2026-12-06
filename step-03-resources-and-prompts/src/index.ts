import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";
import { NoteSchema, NoteSummarySchema, listNoteSummaries, readNote, removeNote, saveNote } from "./notes";

/** A recoverable error: plain text the model can read and act on, flagged with isError. */
function toolError(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

const NoteId = z.uuid().describe("The note's ID, as returned by list_notes or create_note");

/**
 * Builds a brand-new MCP server for ONE request. Notes are read from and written
 * to Workers KV (env.NOTES), never kept in memory: Cloudflare runs many copies of
 * this Worker, and any of them may answer the next call.
 */
function createServer(): McpServer {
  const server = new McpServer(
    { name: "learn-mcp-step-03", title: "Stockroom notes", version: "1.0.0" },
    {
      instructions:
        "Stockroom notes: shared sales notes (customers, follow-ups, prices) stored on this server. When the user mentions their Stockroom notes, or asks to save, find, read or delete a sales note, use these tools rather than the chat app's own memory.",
    },
  );

  server.registerTool(
    "list_notes",
    {
      title: "List Stockroom notes",
      description:
        "List the user's saved Stockroom notes (their shared sales notes on this server, not the chat app's memory), showing each title, tags and ID but not the full text. Use this when the user asks what notes they have, wants to find a note, or before get_note or delete_note when you don't know the note's ID.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).default(20).describe("How many notes to return, 1 to 50"),
        cursor: z.string().optional().describe("Pass nextCursor from a previous list_notes result to get the next page"),
      }),
      outputSchema: z.object({
        notes: z.array(NoteSummarySchema),
        nextCursor: z.string().optional().describe("Present when more notes exist; pass it back as cursor"),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ limit, cursor }) => {
      const result = await listNoteSummaries(env.NOTES, limit, cursor);
      const text =
        result.notes.length === 0
          ? "There are no notes yet. Use create_note to save one."
          : `Found ${result.notes.length} note(s):\n` +
            result.notes.map((n) => `- ${n.title} (id ${n.id}${n.tags.length ? `, tags: ${n.tags.join(", ")}` : ""})`).join("\n") +
            (result.nextCursor ? "\nMore notes exist: call list_notes again with the nextCursor." : "");
      return { content: [{ type: "text", text }], structuredContent: result };
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Read a Stockroom note",
      description:
        "Read one Stockroom note in full (title, text, tags and creation time) by its ID. Use this when the user wants to open, read or quote a specific note. If you only know its title, call list_notes first to find the ID.",
      inputSchema: z.object({ id: NoteId }),
      outputSchema: z.object({ note: NoteSchema }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      const note = await readNote(env.NOTES, id);
      if (!note) return toolError(`No note has the ID ${id}. Call list_notes to see the notes that exist and their IDs.`);
      return {
        content: [{ type: "text", text: `${note.title}\n\n${note.body}` }],
        structuredContent: { note },
      };
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Save a Stockroom note",
      description:
        "Save a new note to the user's Stockroom notes, with a title, text and optional tags. Use this, not the chat app's own memory, when the user asks to save, add, write down or jot down a note, a follow-up or a customer detail for Stockroom. Each call creates a separate note, so don't call it twice for the same request.",
      inputSchema: z.object({
        title: z.string().trim().min(1).max(100).describe("A short title, up to 100 characters, e.g. \"Call Ali Traders\""),
        body: z.string().trim().min(1).max(5000).describe("The note's text, up to 5,000 characters"),
        tags: z
          .array(z.string().trim().toLowerCase().regex(/^[a-z0-9-]{1,30}$/, "Use lowercase letters, digits and hyphens"))
          .max(5)
          .default([])
          .describe("Up to 5 lowercase labels such as \"follow-up\" or \"pricing\""),
      }),
      outputSchema: z.object({ note: NoteSchema }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ title, body, tags }) => {
      const note = {
        id: crypto.randomUUID(),
        title,
        body,
        tags: [...new Set(tags)],
        createdAt: new Date().toISOString(),
      };
      await saveNote(env.NOTES, note);
      mcpHandler.notify.resourcesChanged(); // the list of note:// resources just changed
      return {
        content: [{ type: "text", text: `Saved the note "${note.title}" (id ${note.id}).` }],
        structuredContent: { note },
      };
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete a Stockroom note",
      description:
        "Permanently delete one Stockroom note by its ID. This cannot be undone. Use this only when the user clearly asks to delete or remove a specific note; if you only know its title, call list_notes first to find the ID.",
      inputSchema: z.object({ id: NoteId }),
      outputSchema: z.object({ deletedId: z.uuid() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      const removed = await removeNote(env.NOTES, id);
      if (!removed) return toolError(`No note has the ID ${id}, so nothing was deleted. Call list_notes to check the IDs.`);
      mcpHandler.notify.resourcesChanged();
      return {
        content: [{ type: "text", text: `Deleted the note ${id}.` }],
        structuredContent: { deletedId: id },
      };
    },
  );

  // ── Resources: each note is readable data at note://{id}, chosen by the user or app ──
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const { notes } = await listNoteSummaries(env.NOTES, 100);
        return {
          resources: notes.map((n) => ({
            uri: `note://${n.id}`,
            name: n.title,
            title: n.title,
            description: n.tags.length ? `Stockroom note · tags: ${n.tags.join(", ")}` : "Stockroom note",
            mimeType: "text/markdown",
          })),
        };
      },
    }),
    {
      title: "Stockroom note",
      description: "One Stockroom note as markdown: its title, tags, creation time and full text.",
      mimeType: "text/markdown",
    },
    async (uri, { id }) => {
      const note = typeof id === "string" ? await readNote(env.NOTES, id) : null;
      if (!note) throw new Error(`No Stockroom note exists at ${uri.href}. List resources again to see the current notes.`);
      const tags = note.tags.length ? note.tags.join(", ") : "none";
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/markdown",
            text: `# ${note.title}

Tags: ${tags} · Created: ${note.createdAt}

${note.body}`,
          },
        ],
      };
    },
  );

  // ── Prompt: a ready-made request that a person picks from the client's menu ──
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize my Stockroom notes",
      description: "Summarize the Stockroom notes, optionally only those with one tag, as a short weekly brief.",
      argsSchema: z.object({
        tag: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9-]{1,30}$/)
          .optional()
          .describe("Only summarize notes with this tag, e.g. \"follow-up\". Leave empty for all notes."),
      }),
    },
    ({ tag }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text:
              `Summarize my Stockroom notes${tag ? ` tagged "${tag}"` : ""} as a short weekly brief for a sales manager.

` +
              `1. Call list_notes (follow nextCursor until there are no more pages) to find the notes.
` +
              (tag ? `2. Keep only the notes whose tags include "${tag}".
` : `2. Use every note.
`) +
              `3. Read each one in full with get_note (or its note://{id} resource if it is already attached).
` +
              `4. Write: one line per customer with what they want and the next action, then a list of open follow-ups.
` +
              `Use only what the notes say. If there are no matching notes, say so plainly instead of inventing any.`,
          },
        },
      ],
    }),
  );

  return server;
}

// Created ONCE when the Worker starts. It holds no request data; for every
// request to /mcp it calls the factory, which builds a fresh server.
// (Bindings such as env.NOTES come from "cloudflare:workers", not from a request.)
const mcpHandler = createMcpHandler(createServer, { route: "/mcp" });

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }
    return new Response("learn-mcp-step-03: the MCP endpoint is at /mcp", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
