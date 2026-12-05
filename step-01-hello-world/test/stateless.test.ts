import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

/** Sends one MCP tools/call request to /mcp, exactly as a client would. */
async function callTool(id: number, name: string, args: Record<string, unknown>) {
  const res = await exports.default.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/call",
      "mcp-name": name,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args, _meta: META },
    }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as {
    id: number;
    result: { content: { type: string; text: string }[]; isError?: boolean };
  };
}

describe("stateless MCP server", () => {
  it("answers 20 concurrent greet calls, each with its own name", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `User${i}`);
    const responses = await Promise.all(names.map((n, i) => callTool(i, "greet", { name: n })));

    responses.forEach((body, i) => {
      expect(body.id).toBe(i);
      const text = body.result.content[0].text;
      expect(text).toContain(names[i]);
      // No other user's name may leak into this reply.
      for (const other of names) {
        if (other !== names[i]) expect(text).not.toMatch(new RegExp(`\b${other}\b`));
      }
    });
  });

  it("get_time rejects an invalid timezone with a tool error", async () => {
    const body = await callTool(99, "get_time", { timezone: "Mars/Base" });
    expect(body.result.isError).toBe(true);
  });
});
