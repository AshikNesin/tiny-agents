import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientProvider,
} from "@modelcontextprotocol/client";
import type { LoginStore, SavedLogin } from "./store";

const NAME = "tiny-agents CLI";
const LOGIN_WAIT_MS = 5 * 60_000;
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
const SIGN_IN = "You are not signed in. Run: tiny-agents login https://your-server";

export interface Session {
  client: Client;
  close(): Promise<void>;
}

export function serverOrigin(text: string): string {
  const url = new URL(text.includes("://") ? text : `https://${text}`);
  if (url.protocol === "https:" || (url.protocol === "http:" && LOCAL.has(url.hostname))) {
    return url.origin;
  }
  throw new Error("The server must use https, so nobody can read your login.");
}

const mcpUrl = (server: string) => new URL("/mcp", server);
const newClient = () => new Client({ name: NAME, version: "0.1.0" });

function provider(
  store: LoginStore,
  login: SavedLogin,
  redirect: { url: string; open(url: URL): void },
): OAuthClientProvider {
  let verifier = "";
  const state = randomBytes(16).toString("base64url");
  const save = (change: Partial<SavedLogin>) => store.write(Object.assign(login, change));
  return {
    redirectUrl: redirect.url,
    clientMetadata: {
      client_name: NAME,
      redirect_uris: [redirect.url],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      application_type: "native",
    },
    state: () => state,
    clientInformation: () => login.client,
    saveClientInformation: (client) => save({ client: { ...client } }),
    tokens: () => login.tokens,
    saveTokens: (tokens) => save({ tokens: { ...tokens } }),
    redirectToAuthorization: (url) => redirect.open(url),
    saveCodeVerifier: (made) => {
      verifier = made;
    },
    codeVerifier: () => verifier,
  };
}

async function waitForConsent() {
  let arrived: (params: URLSearchParams) => void = () => {};
  const params = new Promise<URLSearchParams>((resolve) => {
    arrived = resolve;
  });
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/callback") {
      res.writeHead(404).end();
      return;
    }
    res.setHeader("content-type", "text/plain; charset=utf-8");
    res.end("You can close this tab and go back to the terminal.");
    arrived(url.searchParams);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`,
    async params() {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Nobody approved the sign-in in time. Run login again.")),
          LOGIN_WAIT_MS,
        );
      });
      try {
        return await Promise.race([params, late]);
      } finally {
        clearTimeout(timer);
      }
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

export async function login(
  store: LoginStore,
  server: string,
  openUrl: (url: string) => void,
): Promise<void> {
  const before = await store.read();
  const started: SavedLogin = {
    server,
    ...(before?.server === server && before.client ? { client: before.client } : {}),
  };
  const consent = await waitForConsent();
  try {
    let asked: URL | undefined;
    const authProvider = provider(store, started, {
      url: consent.url,
      open: (url) => {
        asked = url;
        openUrl(url.href);
      },
    });
    const transport = new StreamableHTTPClientTransport(mcpUrl(server), { authProvider });
    try {
      await newClient().connect(transport);
    } catch (error) {
      if (!asked || !(error instanceof UnauthorizedError)) throw error;
    }
    const params = await consent.params();
    if (params.get("state") !== asked?.searchParams.get("state")) {
      throw new Error("That sign-in was not the one this command started. Run login again.");
    }
    if (params.get("error")) {
      throw new Error(`The sign-in was refused: ${params.get("error_description") ?? "denied"}`);
    }
    await transport.finishAuth(params);
  } finally {
    consent.close();
  }
}

export async function connect(
  store: LoginStore,
  env: Record<string, string | undefined>,
): Promise<Session> {
  const client = newClient();
  const close = () => client.close();
  if (env.TINY_AGENTS_KEY) {
    if (!env.TINY_AGENTS_URL) throw new Error("Set TINY_AGENTS_URL beside TINY_AGENTS_KEY.");
    await client.connect(
      new StreamableHTTPClientTransport(mcpUrl(serverOrigin(env.TINY_AGENTS_URL)), {
        requestInit: { headers: { authorization: `Bearer ${env.TINY_AGENTS_KEY}` } },
      }),
    );
    return { client, close };
  }
  const saved = await store.read();
  if (!saved?.tokens) throw new Error(SIGN_IN);
  const authProvider = provider(store, saved, {
    url: "http://127.0.0.1/callback",
    open: () => {
      throw new Error(SIGN_IN);
    },
  });
  await client.connect(new StreamableHTTPClientTransport(mcpUrl(saved.server), { authProvider }));
  return { client, close };
}
