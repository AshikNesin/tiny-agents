import { Hono } from "hono";
import { createMcpHandler, type McpServer } from "@modelcontextprotocol/server";
import { config } from "../config";
import { logger } from "../logger";
import { oauthRateLimiter } from "../middlewares/rate-limit.middleware";
import type { AppContext, AppEnv, AuthUser } from "../types";
import { verifyApiKey } from "./api-keys.service";
import { MCP_SCOPE } from "./mcp.schema";
import { OAuthFailure, registerClient } from "./oauth-clients";
import {
  exchangeToken,
  revokeToken,
  startAuthorization,
  SUPPORTED_SCOPES,
  verifyAccessToken,
} from "./oauth.service";
import { issuerUrl, resourceMetadataUrl, resourceUrl, sameResource, TOKEN_PREFIX } from "./tokens";

export const MCP_OPEN_CORS_PATHS = [
  "/mcp",
  "/.well-known/oauth-protected-resource*",
  "/.well-known/oauth-authorization-server",
  "/oauth/token",
  "/oauth/register",
  "/oauth/revoke",
];

export interface McpCaller {
  user: AuthUser;
  scopes: string[];
  via: "oauth" | "api_key";
  clientId: string;
}

export interface McpRoutesOptions {
  server: (caller: McpCaller) => McpServer | Promise<McpServer>;
}

function oauthError(c: AppContext, failure: OAuthFailure) {
  c.header("Cache-Control", "no-store");
  if (failure.status === 401) c.header("WWW-Authenticate", 'Basic realm="oauth"');
  return c.json({ error: failure.error, error_description: failure.description }, failure.status);
}

async function readForm(c: AppContext): Promise<Record<string, string | undefined>> {
  const type = c.req.header("content-type") ?? "";
  const raw: unknown = type.includes("application/json")
    ? await c.req.json().catch(() => ({}))
    : await c.req.parseBody().catch(() => ({}));
  const form: Record<string, string | undefined> = {};
  if (raw === null || typeof raw !== "object") return form;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") form[key] = value;
  }
  return form;
}

function challenge(error?: { code: string; description: string }): string {
  const parts = [`resource_metadata="${resourceMetadataUrl()}"`, `scope="${MCP_SCOPE}"`];
  if (error) parts.push(`error="${error.code}"`, `error_description="${error.description}"`);
  return `Bearer ${parts.join(", ")}`;
}

function unauthorized(description?: string): Response {
  const body = description
    ? { error: "invalid_token", error_description: description }
    : { error: "invalid_request", error_description: "Authorization required" };
  return Response.json(body, {
    status: 401,
    headers: {
      "WWW-Authenticate": challenge(
        description ? { code: "invalid_token", description } : undefined,
      ),
    },
  });
}

async function authenticate(header: string | undefined): Promise<McpCaller | Response> {
  if (!header?.toLowerCase().startsWith("bearer ")) return unauthorized();
  const token = header.slice(7).trim();

  if (token.startsWith(TOKEN_PREFIX.apiKey)) {
    const key = await verifyApiKey(token);
    if (!key) return unauthorized("The API key is invalid, deleted or expired");
    return {
      user: key.user,
      scopes: [MCP_SCOPE],
      via: "api_key",
      clientId: `api_key:${key.keyId}`,
    };
  }

  const access = await verifyAccessToken(token);
  if (!access) return unauthorized("The access token is invalid or expired");
  if (!sameResource(access.resource, resourceUrl())) {
    return unauthorized("The access token was issued for another resource");
  }
  if (!access.scopes.includes(MCP_SCOPE)) {
    return Response.json(
      { error: "insufficient_scope", error_description: `The ${MCP_SCOPE} scope is required` },
      {
        status: 403,
        headers: {
          "WWW-Authenticate": challenge({
            code: "insufficient_scope",
            description: `The ${MCP_SCOPE} scope is required`,
          }),
        },
      },
    );
  }
  return { user: access.user, scopes: access.scopes, via: "oauth", clientId: access.clientId };
}

function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  return (
    origin === issuerUrl() ||
    config.cors.origins.includes(origin) ||
    config.mcp.allowedOrigins.includes(origin)
  );
}

function authorizationServerMetadata() {
  const issuer = issuerUrl();
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    ...(config.mcp.dynamicClientRegistration
      ? { registration_endpoint: `${issuer}/oauth/register` }
      : {}),
    revocation_endpoint: `${issuer}/oauth/revoke`,
    scopes_supported: SUPPORTED_SCOPES,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
    revocation_endpoint_auth_methods_supported: [
      "none",
      "client_secret_basic",
      "client_secret_post",
    ],
    client_id_metadata_document_supported: config.mcp.clientIdMetadataDocuments,
    authorization_response_iss_parameter_supported: true,
  };
}

function protectedResourceMetadata() {
  return {
    resource: resourceUrl(),
    authorization_servers: [issuerUrl()],
    scopes_supported: SUPPORTED_SCOPES,
    bearer_methods_supported: ["header"],
    resource_name: config.app.name,
  };
}

export function createMcpRoutes(options: McpRoutesOptions): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const callers = new WeakMap<object, McpCaller>();

  const handler = createMcpHandler(
    async ({ authInfo }) => {
      const caller = authInfo?.extra ? callers.get(authInfo.extra) : undefined;
      if (!caller) throw new Error("MCP request reached the server factory unauthenticated");
      return options.server(caller);
    },
    {
      legacy: config.mcp.legacyClients ? "stateless" : "reject",
      onerror: (error) => logger.warn({ err: error }, "MCP request failed"),
    },
  );

  const resourcePath = new URL(resourceUrl()).pathname;
  router.get("/.well-known/oauth-protected-resource", (c) => c.json(protectedResourceMetadata()));
  if (resourcePath !== "/") {
    router.get(`/.well-known/oauth-protected-resource${resourcePath}`, (c) =>
      c.json(protectedResourceMetadata()),
    );
  }
  router.get("/.well-known/oauth-authorization-server", (c) =>
    c.json(authorizationServerMetadata()),
  );

  router.get("/oauth/authorize", oauthRateLimiter, async (c) => {
    return c.redirect(await startAuthorization(c.req.query()), 302);
  });

  router.post("/oauth/token", oauthRateLimiter, async (c) => {
    try {
      const tokens = await exchangeToken(await readForm(c), c.req.header("authorization"));
      c.header("Cache-Control", "no-store");
      return c.json(tokens);
    } catch (error) {
      if (error instanceof OAuthFailure) return oauthError(c, error);
      throw error;
    }
  });

  router.post("/oauth/revoke", oauthRateLimiter, async (c) => {
    try {
      await revokeToken(await readForm(c), c.req.header("authorization"));
      return c.body(null, 200);
    } catch (error) {
      if (error instanceof OAuthFailure) return oauthError(c, error);
      throw error;
    }
  });

  router.post("/oauth/register", oauthRateLimiter, async (c) => {
    if (!config.mcp.dynamicClientRegistration) {
      return oauthError(
        c,
        new OAuthFailure("invalid_request", "Dynamic client registration is disabled"),
      );
    }
    try {
      const body: unknown = await c.req.json().catch(() => undefined);
      c.header("Cache-Control", "no-store");
      return c.json(await registerClient(body), 201);
    } catch (error) {
      if (error instanceof OAuthFailure) return oauthError(c, error);
      throw error;
    }
  });

  const serve = (request: Request, caller: McpCaller, token: string) => {
    const extra = { userId: caller.user.userId };
    callers.set(extra, caller);
    return handler.fetch(request, {
      authInfo: { token, clientId: caller.clientId, scopes: caller.scopes, extra },
    });
  };

  router.all(config.mcp.path, async (c) => {
    if (c.req.method === "OPTIONS") return c.body(null, 204);
    if (!originAllowed(c.req.header("origin"))) {
      return c.json({ error: "forbidden", error_description: "Origin not allowed" }, 403);
    }
    const authorization = c.req.header("authorization");
    const caller = await authenticate(authorization);
    const response =
      caller instanceof Response
        ? caller
        : await serve(c.req.raw, caller, authorization!.slice(7).trim());
    const headers = new Headers(response.headers);
    headers.set("Access-Control-Expose-Headers", "WWW-Authenticate, MCP-Protocol-Version");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });

  return router;
}
