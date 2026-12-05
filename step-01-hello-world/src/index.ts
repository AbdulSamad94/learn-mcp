import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * Builds a brand-new MCP server for ONE request.
 * createMcpHandler calls this on every request, so no request data is ever
 * shared between users: there is nothing in module scope to share.
 */
function createServer(): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-01", version: "1.0.0" });

  server.registerTool(
    "greet",
    {
      title: "Greet someone",
      description:
        "Say hello to a person by name. Use this when the user asks you to greet, welcome or say hi to someone.",
      inputSchema: z.object({
        name: z.string().min(1).max(100).describe("The name of the person to greet, e.g. \"Ayesha\""),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ name }) => ({
      content: [{ type: "text", text: `Hello, ${name}! Welcome to Stockroom. 👋` }],
    }),
  );

  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Get the current date and time. Use this when the user asks what time or date it is, optionally in a specific place. Pass an IANA timezone such as \"Asia/Karachi\"; defaults to UTC.",
      inputSchema: z.object({
        timezone: z
          .string()
          .optional()
          .describe("IANA timezone name, e.g. \"Asia/Karachi\" or \"America/New_York\". Defaults to \"UTC\"."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ timezone }) => {
      const tz = timezone ?? "UTC";
      try {
        const time = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          dateStyle: "full",
          timeStyle: "long",
        }).format(new Date());
        return { content: [{ type: "text", text: `The current time in ${tz} is ${time}.` }] };
      } catch {
        return {
          isError: true,
          content: [
            { type: "text", text: `"${tz}" is not a valid IANA timezone. Try one like "Asia/Karachi" or "Europe/London".` },
          ],
        };
      }
    },
  );

  return server;
}

// Created ONCE when the Worker starts. It holds no request data; it only
// calls createServer() for each incoming request to /mcp.
const mcpHandler = createMcpHandler(createServer, { route: "/mcp" });

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }
    return new Response("learn-mcp-step-01: the MCP endpoint is at /mcp", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
