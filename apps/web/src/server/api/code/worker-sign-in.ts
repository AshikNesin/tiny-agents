import { randomBytes } from "node:crypto";
import { env } from "@groot/core/env";
import { Boom } from "@groot/core/errors";
import {
  mcpAuth,
  type OAuthClientInformationMixed,
  type OAuthClientProvider,
} from "@tiny-agents/agent";
import { pluginCodeWorkers, type CodeWorkerOffer, type WorkerSignIn } from "../../plugins";
import { saveSetting } from "../options/options";
import { workerSetting } from "../options/worker-settings";
import { appEnv } from "../../env";
import { codeHub } from "./code.hub";
import { app } from "../../app-root";

const SIGN_IN_TTL_MS = 10 * 60_000;

export interface WorkerSignInAttempt {
  worker: string;
  server: string;
  userId: number;
  startedAt: number;
  client?: OAuthClientInformationMixed;
  verifier?: string;
}

export function callbackUrl(): string {
  return `${env.ORIGIN.replace(/\/+$/, "")}/api/v1/code/workers/oauth/callback`;
}

function provider(
  attempt: WorkerSignInAttempt,
  hooks: {
    onState?(state: string): void;
    onUrl?(url: URL): void;
    onToken?(token: string): void;
  },
): OAuthClientProvider {
  return {
    get redirectUrl() {
      return callbackUrl();
    },
    get clientMetadata() {
      return {
        client_name: "tiny-agents",
        redirect_uris: [callbackUrl()],
        grant_types: ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      };
    },
    state() {
      const state = randomBytes(24).toString("base64url");
      hooks.onState?.(state);
      return Promise.resolve(state);
    },
    clientInformation: () => Promise.resolve(attempt.client),
    saveClientInformation(client) {
      attempt.client = client;
      return Promise.resolve();
    },
    tokens: () => Promise.resolve(undefined),
    saveTokens(tokens) {
      hooks.onToken?.(tokens.access_token);
      return Promise.resolve();
    },
    redirectToAuthorization(url) {
      hooks.onUrl?.(url);
    },
    saveCodeVerifier(verifier) {
      attempt.verifier = verifier;
      return Promise.resolve();
    },
    codeVerifier() {
      if (!attempt.verifier) return Promise.reject(new Error("No sign-in is in progress"));
      return Promise.resolve(attempt.verifier);
    },
  };
}

function offerWithSignIn(worker: string): CodeWorkerOffer & { signIn: WorkerSignIn } {
  const offer = pluginCodeWorkers().find((o) => o.id === worker);
  if (!offer?.signIn) throw Boom.notFound(`The outside worker ${worker} has no sign-in`);
  return offer as CodeWorkerOffer & { signIn: WorkerSignIn };
}

function sweep(now: number): void {
  for (const [state, attempt] of app().workerSignIns) {
    if (now - attempt.startedAt > SIGN_IN_TTL_MS) app().workerSignIns.delete(state);
  }
}

export async function startWorkerSignIn(
  worker: string,
  userId: number,
  now = Date.now(),
): Promise<{ authorizationUrl: string }> {
  const offer = offerWithSignIn(worker);
  const server = offer.signIn.server(workerSetting(offer, appEnv()));
  if (!server) throw Boom.badRequest("Save the server URL first, then sign in.");
  sweep(now);
  const attempt: WorkerSignInAttempt = { worker, server, userId, startedAt: now };
  let authorizationUrl: string | undefined;
  try {
    await mcpAuth(
      provider(attempt, {
        onState: (state) => app().workerSignIns.set(state, attempt),
        onUrl: (url) => {
          authorizationUrl = url.href;
        },
      }),
      { serverUrl: server },
    );
  } catch (error) {
    throw Boom.upstreamFailed(
      `Could not start the sign-in at ${server}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!authorizationUrl) throw Boom.upstreamFailed(`${server} did not ask for a sign-in.`);
  return { authorizationUrl };
}

export async function finishWorkerSignIn(
  state: string,
  code: string,
  viewer: number | undefined,
  now = Date.now(),
): Promise<string> {
  const attempt = app().workerSignIns.get(state);
  app().workerSignIns.delete(state);
  if (!attempt || now - attempt.startedAt > SIGN_IN_TTL_MS) {
    throw new Error("This sign-in is unknown or expired. Click Sign in again.");
  }
  if (viewer !== undefined && viewer !== attempt.userId) {
    throw new Error("Someone else started this sign-in. Click Sign in again yourself.");
  }
  const offer = offerWithSignIn(attempt.worker);
  let token: string | undefined;
  await mcpAuth(
    provider(attempt, {
      onToken: (value) => {
        token = value;
      },
    }),
    { serverUrl: attempt.server, authorizationCode: code },
  );
  if (!token) throw new Error(`${attempt.server} sent no access token.`);
  const def = offer.options?.[offer.signIn.tokenSetting];
  if (!def?.secret) {
    throw new Error(
      `The worker ${offer.id} names ${offer.signIn.tokenSetting} for its token, which is not one of its secret settings.`,
    );
  }
  saveSetting(offer.signIn.tokenSetting, def, token);
  await codeHub()?.instance(offer.id)?.remote?.check();
  return offer.id;
}

export function forgetSignInsForTests(): void {
  app().workerSignIns.clear();
}
