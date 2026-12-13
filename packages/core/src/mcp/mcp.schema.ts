import { z } from "zod";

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

export interface ApiKey {
  id: number;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface CreatedApiKey {
  apiKey: ApiKey;
  secret: string;
}

export interface McpConnection {
  id: number;
  clientId: string;
  clientName: string;
  scopes: string[];
  lastUsedAt: string | null;
  createdAt: string;
}

export interface McpServerInfo {
  url: string;
  issuer: string;
}

export interface AuthorizationRequestView {
  id: string;
  client: {
    id: string;
    name: string;
    uri: string | null;
    logoUri: string | null;
    kind: "metadata-document" | "registered";
    host: string | null;
  };
  redirectUri: string;
  redirectHost: string;
  redirectIsLoopback: boolean;
  scopes: Array<{ name: string; description: string }>;
}

export interface AuthorizationDecisionResult {
  redirectTo: string;
}
