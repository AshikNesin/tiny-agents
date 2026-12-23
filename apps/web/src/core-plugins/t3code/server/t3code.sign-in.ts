import { randomBytes } from "node:crypto";
import { t3codeFetch } from "./t3code.fetch";
import { z } from "zod";
import { env } from "@groot/core/env";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import {
  mcpAuth,
  type OAuthClientInformationMixed,
  type OAuthClientProvider,
  type OAuthTokens,
} from "@tiny-agents/agent";
import { mcpEndpoint } from "@tiny-agents/t3code";
import { t3codeSignInCallback } from "../contract";
import { app } from "../../../server/app-root";
import {
  coreOptionDef,
  option,
  readHiddenSecret,
  saveHiddenSecret,
  saveSetting,
} from "../../../server/api/options/options";
import { errorText } from "@tiny-agents/std";

const SIGN_IN_TTL_MS = 10 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

export const SIGN_IN_WARNING_MS = 3 * DAY_MS;

export interface SignInAttempt {
  server: string;
  userId: number;
  startedAt: number;
  client?: OAuthClientInformationMixed;
  verifier?: string;
}

const Kept = z.object({
  server: z.string(),
  accessToken: z.string(),
  refreshToken: z.string().optional(),
  issuer: z.string().optional(),
  issuedAt: z.number(),
  expiresAt: z.number().optional(),
  client: z.looseObject({ client_id: z.string() }).optional(),
});
type KeptSignIn = z.infer<typeof Kept>;

export interface SignInState {
  expiresAt: number | undefined;
  renews: boolean;
}

function callbackUrl(): string {
  return `${env.ORIGIN.replace(/\/+$/, "")}/api/v1${t3codeSignInCallback.path}`;
}

function server(): string | undefined {
  const url = option("t3codeUrl")?.trim();
  return url ? mcpEndpoint(url) : undefined;
}

function kept(): KeptSignIn | undefined {
  const text = readHiddenSecret("t3codeSignIn");
  if (!text) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = Kept.safeParse(json);
  if (!parsed.success) return undefined;
  const current = parsed.data;
  return current.accessToken === option("t3codeToken")?.trim() && current.server === server()
    ? current
    : undefined;
}

export function signInState(): SignInState {
  const current = kept();
  return { expiresAt: current?.expiresAt, renews: Boolean(current?.refreshToken) };
}

function keep(target: string, tokens: OAuthTokens, client: KeptSignIn["client"], now: number) {
  const previous = kept();
  saveSetting("t3codeToken", coreOptionDef("t3codeToken")!, tokens.access_token);
  const refreshToken = tokens.refresh_token ?? previous?.refreshToken;
  const next: KeptSignIn = {
    server: target,
    accessToken: tokens.access_token,
    issuedAt: now,
    ...(refreshToken ? { refreshToken } : {}),
    ...(typeof tokens.issuer === "string" ? { issuer: tokens.issuer } : {}),
    ...(tokens.expires_in ? { expiresAt: now + tokens.expires_in * 1000 } : {}),
    ...(client ? { client } : {}),
  };
  saveHiddenSecret("t3codeSignIn", JSON.stringify(next));
}

interface Hooks {
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  verifier?: string;
  onState?(state: string): void;
  onClient?(client: OAuthClientInformationMixed): void;
  onVerifier?(verifier: string): void;
  onUrl?(url: URL): void;
  onTokens(tokens: OAuthTokens): void;
}

function provider(hooks: Hooks): OAuthClientProvider {
  return {
    get redirectUrl() {
      return callbackUrl();
    },
    get clientMetadata() {
      return {
        client_name: "tiny-agents",
        redirect_uris: [callbackUrl()],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      };
    },
    state() {
      const state = randomBytes(24).toString("base64url");
      hooks.onState?.(state);
      return Promise.resolve(state);
    },
    clientInformation: () => Promise.resolve(hooks.client),
    saveClientInformation(client) {
      hooks.client = client;
      hooks.onClient?.(client);
      return Promise.resolve();
    },
    tokens: () => Promise.resolve(hooks.tokens),
    saveTokens(tokens) {
      hooks.onTokens(tokens);
      return Promise.resolve();
    },
    redirectToAuthorization(url) {
      hooks.onUrl?.(url);
    },
    saveCodeVerifier(verifier) {
      hooks.verifier = verifier;
      hooks.onVerifier?.(verifier);
      return Promise.resolve();
    },
    codeVerifier() {
      if (!hooks.verifier) return Promise.reject(new Error("No sign-in is in progress"));
      return Promise.resolve(hooks.verifier);
    },
  };
}

function sweep(now: number): void {
  for (const [state, attempt] of app().t3code.signIns) {
    if (now - attempt.startedAt > SIGN_IN_TTL_MS) app().t3code.signIns.delete(state);
  }
}

export async function startSignIn(
  userId: number,
  now = Date.now(),
): Promise<{ authorizationUrl: string }> {
  const target = server();
  if (!target) throw Boom.badRequest("Save the T3 Code server URL first, then sign in.");
  sweep(now);
  const attempt: SignInAttempt = { server: target, userId, startedAt: now };
  let authorizationUrl: string | undefined;
  try {
    await mcpAuth(
      provider({
        onState: (state) => app().t3code.signIns.set(state, attempt),
        onClient: (client) => {
          attempt.client = client;
        },
        onVerifier: (verifier) => {
          attempt.verifier = verifier;
        },
        onUrl: (url) => {
          authorizationUrl = url.href;
        },
        onTokens: () => {},
      }),
      { serverUrl: target, fetchFn: t3codeFetch },
    );
  } catch (error) {
    throw Boom.upstreamFailed(`Could not start the sign-in at ${target}: ${errorText(error)}`);
  }
  if (!authorizationUrl) throw Boom.upstreamFailed(`${target} did not ask for a sign-in.`);
  return { authorizationUrl };
}

export async function finishSignIn(
  state: string,
  code: string,
  viewer: number | undefined,
  now = Date.now(),
): Promise<void> {
  const attempt = app().t3code.signIns.get(state);
  app().t3code.signIns.delete(state);
  if (!attempt || now - attempt.startedAt > SIGN_IN_TTL_MS) {
    throw new Error("This sign-in is unknown or expired. Click Sign in again.");
  }
  if (viewer !== undefined && viewer !== attempt.userId) {
    throw new Error("Someone else started this sign-in. Click Sign in again yourself.");
  }
  let tokens: OAuthTokens | undefined;
  await mcpAuth(
    provider({
      client: attempt.client,
      verifier: attempt.verifier,
      onTokens: (value) => {
        tokens = value;
      },
    }),
    { serverUrl: attempt.server, authorizationCode: code, fetchFn: t3codeFetch },
  );
  if (!tokens) throw new Error(`${attempt.server} sent no access token.`);
  keep(attempt.server, tokens, attempt.client, now);
}

async function renew(now: number): Promise<boolean> {
  const current = kept();
  if (!current?.refreshToken || !current.client) return false;
  let tokens: OAuthTokens | undefined;
  try {
    await mcpAuth(
      provider({
        client: current.client,
        tokens: {
          access_token: current.accessToken,
          refresh_token: current.refreshToken,
          token_type: "Bearer",
          ...(current.issuer ? { issuer: current.issuer } : {}),
        },
        onTokens: (value) => {
          tokens = value;
        },
      }),
      { serverUrl: current.server, fetchFn: t3codeFetch },
    );
  } catch (error) {
    logger.warn({ error }, "T3 Code: renewing the sign-in failed");
    return false;
  }
  if (!tokens) return false;
  keep(current.server, tokens, current.client, now);
  return true;
}

export function renewSignIn(now = Date.now()): Promise<boolean> {
  const root = app().t3code;
  root.renewing ??= renew(now).finally(() => {
    root.renewing = undefined;
  });
  return root.renewing;
}

export function renewalDue(now = Date.now()): boolean {
  const current = kept();
  if (!current?.refreshToken || current.expiresAt === undefined) return false;
  const lifetime = current.expiresAt - current.issuedAt;
  return current.expiresAt - now < Math.max(60_000, Math.min(DAY_MS, lifetime / 5));
}
