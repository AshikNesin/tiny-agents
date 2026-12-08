import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/server";
import type { McpCaller } from "@groot/core/mcp/mcp.routes";

export function createMcpServer(caller: McpCaller): McpServer {
  const server = new McpServer({ name: "tiny-agents", version: "1.0.0" });

  server.registerTool(
    "whoami",
    {
      title: "Who am I",
      description: "The account this MCP connection acts as, and how it signed in.",
      inputSchema: z.object({}),
      outputSchema: z.object({ email: z.string(), via: z.enum(["oauth", "api_key"]) }),
      annotations: { readOnlyHint: true },
    },
    async () => {
      const identity = { email: caller.user.email, via: caller.via };
      return {
        content: [{ type: "text", text: JSON.stringify(identity) }],
        structuredContent: identity,
      };
    },
  );

  return server;
}
