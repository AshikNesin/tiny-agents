import dayjs from "dayjs";
import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { config } from "../config";
import { db, oauthGrants, users } from "../database";
import { Boom } from "../errors";
import { createKvStore } from "../kv";
import type { AuthUser } from "../types";
import {
  authenticateClient,
  isLoopbackHost,
  OAuthFailure,
  redirectUriMatches,
  resolveClient,
  type ResolvedClient,
} from "./oauth-clients";
import {
  CONSENT_PATH,
  MCP_SCOPE,
  SCOPE_DESCRIPTIONS,
  type AuthorizationRequestView,
  type McpConnection,
} from "./mcp.schema";
import {
  hashToken,
  issuerUrl,
  randomId,
  randomToken,
  resourceUrl,
  s256Challenge,
  sameResource,
  TOKEN_PREFIX,
} from "./tokens";

const kv = createKvStore("oauth:");
const REQUEST_TTL_MS = 10 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const TOUCH_INTERVAL_MS = 60 * 1000;

export const SUPPORTED_SCOPES = [MCP_SCOPE];
const SUPPORTED_SCOPE_SET = new Set(SUPPORTED_SCOPES);

interface PendingAuthorization {
  clientId: string;
  clientName: string;
  clientUri: string | null;
  logoUri: string | null;
  kind: ResolvedClient["kind"];
  redirectUri: string;
  redirectIsLoopback: boolean;
  scope: string;
  state?: string;
  codeChallenge: string;
  resource: string;
}

interface AuthorizationCode {
  clientId: string;
  clientName: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  resource: string;
  userId: number;
}

function clientRedirect(redirectUri: string, params: Record<string, string | undefined>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  url.searchParams.set("iss", issuerUrl());
  return url.href;
}

function consentError(error: string, description: string): string {
  const params = new URLSearchParams({ error, error_description: description });
  return `${CONSENT_PATH}?${params}`;
}

function parseScope(scope: string | undefined): string[] {
  const requested = (scope ?? "").split(" ").filter(Boolean);
  return requested.length === 0 ? [MCP_SCOPE] : [...new Set(requested)];
}

export async function startAuthorization(
  query: Record<string, string | undefined>,
): Promise<string> {
  const clientId = query.client_id;
  if (!clientId) return consentError("invalid_request", "client_id is required");

  let client: ResolvedClient;
  try {
    client = await resolveClient(clientId);
  } catch (error) {
    if (error instanceof OAuthFailure) return consentError(error.error, error.description);
    throw error;
  }

  let redirectUri = query.redirect_uri;
  if (!redirectUri && client.redirectUris.length === 1) redirectUri = client.redirectUris[0];
  if (!redirectUri) return consentError("invalid_request", "redirect_uri is required");
  if (!redirectUriMatches(client.redirectUris, redirectUri)) {
    return consentError("invalid_request", "redirect_uri is not registered for this client");
  }

  const state = query.state;
  const fail = (error: string, description: string) =>
    clientRedirect(redirectUri, { error, error_description: description, state });

  if (query.response_type !== "code") {
    return fail("unsupported_response_type", "Only response_type=code is supported");
  }
  if (!query.code_challenge) return fail("invalid_request", "code_challenge is required (PKCE)");
  if ((query.code_challenge_method ?? "plain") !== "S256") {
    return fail("invalid_request", "code_challenge_method must be S256");
  }
  const scopes = parseScope(query.scope);
  const unknown = scopes.find((scope) => !SUPPORTED_SCOPE_SET.has(scope));
  if (unknown) return fail("invalid_scope", `Unknown scope: ${unknown}`);
  const resource = query.resource ?? resourceUrl();
  if (!sameResource(resource, resourceUrl())) {
    return fail("invalid_target", `This server issues tokens only for ${resourceUrl()}`);
  }

  const id = randomId();
  const pending: PendingAuthorization = {
    clientId: client.id,
    clientName: client.name,
    clientUri: client.clientUri,
    logoUri: client.logoUri,
    kind: client.kind,
    redirectUri,
    redirectIsLoopback: client.redirectUris.every((uri) => {
      try {
        return isLoopbackHost(new URL(uri).hostname);
      } catch {
        return false;
      }
    }),
    scope: scopes.join(" "),
    state,
    codeChallenge: query.code_challenge,
    resource: resourceUrl(),
  };
  await kv.set(`request:${id}`, pending, REQUEST_TTL_MS);
  return `${CONSENT_PATH}?${new URLSearchParams({ request: id })}`;
}

function requestNotFound() {
  return Boom.notFound(
    "This authorization request has expired or was already answered. Start connecting again from your MCP client.",
    null,
    "AUTHORIZATION_REQUEST_NOT_FOUND",
  );
}

export async function getAuthorizationRequest({
  id,
}: {
  id: string;
}): Promise<AuthorizationRequestView> {
  const pending = await kv.get<PendingAuthorization>(`request:${id}`);
  if (!pending) throw requestNotFound();
  const redirect = new URL(pending.redirectUri);
  return {
    id,
    client: {
      id: pending.clientId,
      name: pending.clientName,
      uri: pending.clientUri,
      logoUri: pending.logoUri,
      kind: pending.kind,
      host: pending.kind === "metadata-document" ? new URL(pending.clientId).host : null,
    },
    redirectUri: pending.redirectUri,
    redirectHost: redirect.host || redirect.protocol.replace(/:$/, ""),
    redirectIsLoopback: pending.redirectIsLoopback,
    scopes: pending.scope.split(" ").map((name) => ({
      name,
      description: SCOPE_DESCRIPTIONS[name] ?? name,
    })),
  };
}

export async function decideAuthorization({
  id,
  userId,
  approve,
}: {
  id: string;
  userId: number;
  approve: boolean;
}): Promise<string> {
  const pending = await kv.take<PendingAuthorization>(`request:${id}`);
  if (!pending) throw requestNotFound();
  if (!approve) {
    return clientRedirect(pending.redirectUri, {
      error: "access_denied",
      error_description: "The user denied the request",
      state: pending.state,
    });
  }
  const code = randomToken(TOKEN_PREFIX.authorizationCode);
  const record: AuthorizationCode = {
    clientId: pending.clientId,
    clientName: pending.clientName,
    redirectUri: pending.redirectUri,
    scope: pending.scope,
    codeChallenge: pending.codeChallenge,
    resource: pending.resource,
    userId,
  };
  await kv.set(`code:${await hashToken(code)}`, record, CODE_TTL_MS);
  return clientRedirect(pending.redirectUri, { code, state: pending.state });
}

export interface TokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

async function mintTokens() {
  const now = dayjs();
  const accessToken = randomToken(TOKEN_PREFIX.accessToken);
  const refreshToken = randomToken(TOKEN_PREFIX.refreshToken);
  return {
    accessToken,
    refreshToken,
    columns: {
      accessTokenHash: await hashToken(accessToken),
      accessTokenExpiresAt: now.add(config.mcp.accessTokenTtlSeconds, "second").toDate(),
      refreshTokenHash: await hashToken(refreshToken),
      refreshTokenExpiresAt: now.add(config.mcp.refreshTokenTtlSeconds, "second").toDate(),
    },
  };
}

function tokenResponse(accessToken: string, refreshToken: string, scope: string): TokenResponse {
  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: config.mcp.accessTokenTtlSeconds,
    refresh_token: refreshToken,
    scope,
  };
}

async function exchangeCode(
  form: Record<string, string | undefined>,
  clientId: string,
): Promise<TokenResponse> {
  if (!form.code) throw new OAuthFailure("invalid_request", "code is required");
  if (!form.code_verifier) throw new OAuthFailure("invalid_request", "code_verifier is required");
  const code = await kv.take<AuthorizationCode>(`code:${await hashToken(form.code)}`);
  const invalid = () =>
    new OAuthFailure("invalid_grant", "The authorization code is invalid or expired");
  if (!code || code.clientId !== clientId) throw invalid();
  if (form.redirect_uri !== undefined && form.redirect_uri !== code.redirectUri) {
    throw new OAuthFailure(
      "invalid_grant",
      "redirect_uri does not match the authorization request",
    );
  }
  if ((await s256Challenge(form.code_verifier)) !== code.codeChallenge) {
    throw new OAuthFailure("invalid_grant", "code_verifier does not match the code_challenge");
  }
  if (form.resource !== undefined && !sameResource(form.resource, code.resource)) {
    throw new OAuthFailure("invalid_target", "resource does not match the authorization request");
  }

  const { accessToken, refreshToken, columns } = await mintTokens();
  await db.insert(oauthGrants).values({
    userId: code.userId,
    clientId: code.clientId,
    clientName: code.clientName,
    scope: code.scope,
    resource: code.resource,
    ...columns,
  });
  return tokenResponse(accessToken, refreshToken, code.scope);
}

async function refresh(
  form: Record<string, string | undefined>,
  clientId: string,
): Promise<TokenResponse> {
  if (!form.refresh_token) throw new OAuthFailure("invalid_request", "refresh_token is required");
  const presented = await hashToken(form.refresh_token);
  const [grant] = await db
    .select()
    .from(oauthGrants)
    .where(eq(oauthGrants.refreshTokenHash, presented))
    .limit(1);
  const invalid = () =>
    new OAuthFailure("invalid_grant", "The refresh token is invalid or expired");
  if (!grant || grant.clientId !== clientId) throw invalid();
  if (grant.refreshTokenExpiresAt.getTime() <= Date.now()) throw invalid();
  if (form.resource !== undefined && !sameResource(form.resource, grant.resource)) {
    throw new OAuthFailure("invalid_target", "resource does not match the grant");
  }
  const granted = new Set(grant.scope.split(" "));
  const scopes = form.scope ? parseScope(form.scope) : [...granted];
  if (scopes.some((scope) => !granted.has(scope))) {
    throw new OAuthFailure("invalid_scope", "A refresh cannot widen the granted scope");
  }

  const { accessToken, refreshToken, columns } = await mintTokens();
  const rotated = await db
    .update(oauthGrants)
    .set({ ...columns, scope: scopes.join(" ") })
    .where(and(eq(oauthGrants.id, grant.id), eq(oauthGrants.refreshTokenHash, presented)))
    .returning({ id: oauthGrants.id });
  if (rotated.length === 0) throw invalid();
  return tokenResponse(accessToken, refreshToken, scopes.join(" "));
}

export async function exchangeToken(
  form: Record<string, string | undefined>,
  authorization: string | undefined,
): Promise<TokenResponse> {
  const grantType = form.grant_type;
  if (grantType !== "authorization_code" && grantType !== "refresh_token") {
    throw new OAuthFailure(
      "unsupported_grant_type",
      grantType ? `grant_type ${grantType} is not supported` : "grant_type is required",
    );
  }
  const clientId = await authenticateClient(form, authorization);
  return grantType === "authorization_code"
    ? exchangeCode(form, clientId)
    : refresh(form, clientId);
}

export async function revokeToken(
  form: Record<string, string | undefined>,
  authorization: string | undefined,
): Promise<void> {
  const clientId = await authenticateClient(form, authorization);
  if (!form.token) throw new OAuthFailure("invalid_request", "token is required");
  const hash = await hashToken(form.token);
  await db
    .delete(oauthGrants)
    .where(
      and(
        eq(oauthGrants.clientId, clientId),
        or(eq(oauthGrants.accessTokenHash, hash), eq(oauthGrants.refreshTokenHash, hash)),
      ),
    );
}

export interface VerifiedAccessToken {
  user: AuthUser;
  grantId: number;
  clientId: string;
  scopes: string[];
  resource: string;
  expiresAt: Date;
}

export async function verifyAccessToken(token: string): Promise<VerifiedAccessToken | undefined> {
  if (!token.startsWith(TOKEN_PREFIX.accessToken)) return undefined;
  const [row] = await db
    .select({ grant: oauthGrants, user: users })
    .from(oauthGrants)
    .innerJoin(users, eq(users.id, oauthGrants.userId))
    .where(eq(oauthGrants.accessTokenHash, await hashToken(token)))
    .limit(1);
  if (!row) return undefined;
  const now = dayjs();
  if (row.grant.accessTokenExpiresAt.getTime() <= now.valueOf()) return undefined;
  await db
    .update(oauthGrants)
    .set({ lastUsedAt: now.toDate() })
    .where(
      and(
        eq(oauthGrants.id, row.grant.id),
        or(
          isNull(oauthGrants.lastUsedAt),
          lt(oauthGrants.lastUsedAt, now.subtract(TOUCH_INTERVAL_MS, "millisecond").toDate()),
        ),
      ),
    );
  return {
    user: { userId: row.user.id, email: row.user.email, isAdmin: row.user.isAdmin },
    grantId: row.grant.id,
    clientId: row.grant.clientId,
    scopes: row.grant.scope.split(" "),
    resource: row.grant.resource,
    expiresAt: row.grant.accessTokenExpiresAt,
  };
}

export async function listConnections({ userId }: { userId: number }): Promise<McpConnection[]> {
  const rows = await db
    .select()
    .from(oauthGrants)
    .where(eq(oauthGrants.userId, userId))
    .orderBy(desc(oauthGrants.createdAt), desc(oauthGrants.id));
  return rows.map((row) => ({
    id: row.id,
    clientId: row.clientId,
    clientName: row.clientName,
    scopes: row.scope.split(" "),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function deleteConnection({
  userId,
  id,
}: {
  userId: number;
  id: number;
}): Promise<void> {
  const deleted = await db
    .delete(oauthGrants)
    .where(and(eq(oauthGrants.id, id), eq(oauthGrants.userId, userId)))
    .returning({ id: oauthGrants.id });
  if (deleted.length === 0) throw Boom.notFound("Connection not found");
}
