/**
 * ❌ A DELIBERATELY BAD tool design, kept only for comparison (see DESIGN.md).
 * It is NOT registered on the live server. Compare it with create_note in index.ts.
 */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function registerBadNotesTool(server: McpServer, kv: KVNamespace): void {
  server.registerTool(
    "do_note", // vague verb: create? read? delete? The model can't tell.
    {
      // no description at all
      inputSchema: z.object({
        action: z.string(), // free text instead of an enum: "add", "new", "save", "remove"…?
        data: z.any(), // anything goes: no required fields, no limits
      }),
      // no annotations: the host can't tell this tool may delete data
    },
    async ({ action, data }) => {
      if (action === "add") {
        await kv.put(String(Date.now()), JSON.stringify(data));
        return { content: [{ type: "text", text: "ok" }] }; // no ID, no structured output
      }
      if (action === "del") {
        await kv.delete(String(data));
        return { content: [{ type: "text", text: "ok" }] }; // "ok" even if nothing existed
      }
      throw new Error("bad action"); // opaque failure the model can't recover from
    },
  );
}
