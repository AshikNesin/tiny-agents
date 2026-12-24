import { z } from "zod";
import { defineContract, empty, json } from "../contract";

export const CONSENT_PATH = "/connect";

export const MCP_SCOPE = "mcp";

export const SCOPE_DESCRIPTIONS: Record<string, string> = {
  [MCP_SCOPE]: "Use this app's MCP tools, resources and prompts as you",
};

export const createApiKeySchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100, "Name is too long"),
  expiresInDays: z.number().int().positive().max(3650).nullish(),
});

export const authorizationDecisionSchema = z.object({ approve: z.boolean() });

export type CreateApiKeyInput = z.input<typeof createApiKeySchema>;
export type AuthorizationDecisionInput = z.input<typeof authorizationDecisionSchema>;

const apiKeySchema = z.object({
  id: z.number(),
  name: z.string(),
  prefix: z.string(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
});

export type ApiKey = z.infer<typeof apiKeySchema>;

const createdApiKeySchema = z.object({ apiKey: apiKeySchema, secret: z.string() });

export type CreatedApiKey = z.infer<typeof createdApiKeySchema>;

const mcpConnectionSchema = z.object({
  id: z.number(),
  clientId: z.string(),
  clientName: z.string(),
  scopes: z.array(z.string()),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
});

export type McpConnection = z.infer<typeof mcpConnectionSchema>;

const mcpServerInfoSchema = z.object({
  url: z.string(),
  issuer: z.string(),
});

export type McpServerInfo = z.infer<typeof mcpServerInfoSchema>;

const authorizationRequestSchema = z.object({
  id: z.string(),
  client: z.object({
    id: z.string(),
    name: z.string(),
    uri: z.string().nullable(),
    logoUri: z.string().nullable(),
    kind: z.enum(["metadata-document", "registered"]),
    host: z.string().nullable(),
  }),
  redirectUri: z.string(),
  redirectHost: z.string(),
  redirectIsLoopback: z.boolean(),
  scopes: z.array(z.object({ name: z.string(), description: z.string() })),
});

export type AuthorizationRequestView = z.infer<typeof authorizationRequestSchema>;

const authorizationDecisionResultSchema = z.object({ redirectTo: z.string() });

export type AuthorizationDecisionResult = z.infer<typeof authorizationDecisionResultSchema>;

export const mcpAccountContract = defineContract("/mcp", {
  server: { route: "GET /server", returns: json(mcpServerInfoSchema) },
  listKeys: { route: "GET /keys", returns: json(z.array(apiKeySchema)) },
  createKey: {
    route: "POST /keys",
    body: createApiKeySchema,
    returns: json(createdApiKeySchema, 201),
  },
  deleteKey: { route: "DELETE /keys/:id", returns: empty },
  listConnections: { route: "GET /connections", returns: json(z.array(mcpConnectionSchema)) },
  deleteConnection: { route: "DELETE /connections/:id", returns: empty },
  authorization: { route: "GET /authorizations/:id", returns: json(authorizationRequestSchema) },
  decide: {
    route: "POST /authorizations/:id",
    body: authorizationDecisionSchema,
    returns: json(authorizationDecisionResultSchema),
  },
});
