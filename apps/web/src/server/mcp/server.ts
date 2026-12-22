import { z } from "zod";
import { fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import type { McpCaller } from "@groot/core/mcp/mcp.routes";
import { pluginMcpTools, plugins, type AppPlugin } from "../plugins";

const WHOAMI = "whoami";
const MCP_PENDING = "tiny-agents/pending";

export async function createMcpServer(
  caller: McpCaller,
  list: readonly AppPlugin[] = plugins(),
): Promise<McpServer> {
  const server = new McpServer({ name: "tiny-agents", version: "1.0.0" });

  server.registerTool(
    WHOAMI,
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

  for (const tool of await pluginMcpTools(caller, new Set([WHOAMI]), list)) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: fromJsonSchema<Record<string, unknown>>(tool.inputSchema),
        annotations: { readOnlyHint: tool.readOnly },
      },
      async (args, ctx) => {
        const result = await tool.call(args, { signal: ctx.mcpReq.signal });
        return {
          content: [
            { type: "text", text: result.text },
            ...(result.images ?? []).map((image) => ({ type: "image" as const, ...image })),
          ],
          ...(result.isError ? { isError: true } : {}),
          ...(result.pending ? { _meta: { [MCP_PENDING]: result.pending } } : {}),
        };
      },
    );
  }

  return server;
}
