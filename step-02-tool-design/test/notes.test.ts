import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

type ToolResult = {
  content: { type: string; text: string }[];
  structuredContent?: any; // eslint-disable-line -- shape differs per tool; each test checks the fields it needs
  isError?: boolean;
};

/** Sends one MCP tools/call request to /mcp, exactly as a client would. */
async function call(name: string, args: Record<string, unknown>, id = 1): Promise<ToolResult> {
  const res = await exports.default.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/call",
      "mcp-name": name,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args, _meta: META } }),
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { result: ToolResult };
  return body.result;
}

describe("notes tools", () => {
  it("creates, lists, reads and deletes a note (stored in KV)", async () => {
    const created = await call("create_note", { title: "Call Ali Traders", body: "Ask about the March order.", tags: ["follow-up"] });
    expect(created.isError).toBeFalsy();
    const id = created.structuredContent.note.id;

    const listed = await call("list_notes", {});
    expect(listed.structuredContent.notes.map((n: { id: string }) => n.id)).toContain(id);

    const read = await call("get_note", { id });
    expect(read.structuredContent.note.body).toBe("Ask about the March order.");

    const deleted = await call("delete_note", { id });
    expect(deleted.structuredContent.deletedId).toBe(id);

    const gone = await call("get_note", { id });
    expect(gone.isError).toBe(true);
    expect(gone.content[0].text).toContain("list_notes");
  });

  it("returns a recoverable error, not a crash, for an unknown note", async () => {
    const result = await call("delete_note", { id: crypto.randomUUID() });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/No note has the ID/);
  });

  it("rejects invalid input through the schema", async () => {
    const result = await call("create_note", { title: "", body: "x" });
    expect(result.isError).toBe(true);
  });

  it("answers 20 concurrent create_note calls, each with its own title", async () => {
    const titles = Array.from({ length: 20 }, (_, i) => `Note ${i}`);
    const results = await Promise.all(titles.map((t, i) => call("create_note", { title: t, body: "b" }, i)));
    results.forEach((r, i) => expect(r.structuredContent.note.title).toBe(titles[i]));
  });
});
