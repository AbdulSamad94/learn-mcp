import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

/** Sends any MCP request to /mcp and returns the JSON-RPC body. */
async function rpc(method: string, params: Record<string, unknown>, nameHeader?: string) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": method,
  };
  if (nameHeader) headers["mcp-name"] = nameHeader;
  const res = await exports.default.fetch("https://example.com/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: META } }),
  });
  // eslint-disable-next-line -- the result shape differs per method; each test checks what it needs
  return (await res.json()) as { result?: any; error?: { message: string } };
}

async function createNote(title: string, body: string, tags: string[] = []) {
  const r = await rpc("tools/call", { name: "create_note", arguments: { title, body, tags } }, "create_note");
  return r.result.structuredContent.note.id as string;
}

describe("notes as resources", () => {
  it("lists each note as a note://{id} resource and reads its text", async () => {
    const id = await createNote("Hassan Stores", "Wants 5% off bulk rice.", ["pricing"]);

    const list = await rpc("resources/list", {});
    const entry = list.result.resources.find((r: { uri: string }) => r.uri === `note://${id}`);
    expect(entry).toMatchObject({ name: "Hassan Stores", mimeType: "text/markdown" });

    const templates = await rpc("resources/templates/list", {});
    expect(templates.result.resourceTemplates[0].uriTemplate).toBe("note://{id}");

    const read = await rpc("resources/read", { uri: `note://${id}` }, `note://${id}`);
    expect(read.result.contents[0].text).toContain("Wants 5% off bulk rice.");
    expect(read.result.contents[0].text).toContain("Tags: pricing");
  });

  it("returns an error for a note that doesn't exist", async () => {
    const uri = `note://${crypto.randomUUID()}`;
    const read = await rpc("resources/read", { uri }, uri);
    expect(read.error?.message).toBeDefined();
  });
});

describe("summarize_notes prompt", () => {
  it("is listed with an optional tag argument", async () => {
    const list = await rpc("prompts/list", {});
    const prompt = list.result.prompts.find((p: { name: string }) => p.name === "summarize_notes");
    expect(prompt.arguments).toEqual([expect.objectContaining({ name: "tag", required: false })]);
  });

  it("builds messages that point the model at the notes tools, filtered by tag", async () => {
    const got = await rpc("prompts/get", { name: "summarize_notes", arguments: { tag: "follow-up" } }, "summarize_notes");
    const text = got.result.messages[0].content.text as string;
    expect(text).toContain('tagged "follow-up"');
    expect(text).toContain("list_notes");
    expect(text).toContain("get_note");
  });
});
