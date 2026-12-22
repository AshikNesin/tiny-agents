import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import type { ChatToolCall } from "../../../packages/agent/src/types";
import {
  approvalNote,
  credentialRequestText,
  vaultApprovalText,
} from "../../../apps/web/src/client/lib/tool-call-text";

const WORDS = path.join(
  import.meta.dirname,
  "../../../mobile/android/app/src/test/resources/approval-words.json",
);
const UPDATE = process.env.MOBILE_FIXTURES_UPDATE === "1";
const RERUN =
  "Run pnpm mobile:fixtures to rewrite it, then make ToolCallText.kt say the same words.";

const BOT = "Ops";
const NOW = 1_793_946_600_000;

type Vault = NonNullable<ChatToolCall["vault"]>;

const login: Vault = {
  handle: "github",
  label: "GitHub login",
  kind: "login",
  tool: "browser_fill_secret",
  target: "https://github.com",
  username: "sam@example.com",
  grantable: true,
};
const card: Vault = {
  handle: "visa",
  label: "Shopping card",
  kind: "card",
  tool: "browser_fill_secret",
  target: "https://shop.example.com",
  card: { brand: "Visa", last4: "4242" },
  grantable: false,
};
const key: Vault = {
  handle: "deploy-key",
  label: "Deploy key",
  kind: "api_key",
  tool: "exec",
  target: "curl https://api.example.com/deploys",
  grantable: false,
};

const VAULT: Record<string, { vault: Vault; expiresAt?: number }> = {
  "fill a login": { vault: login, expiresAt: NOW + 150_000 },
  "fill a card": { vault: card, expiresAt: NOW + 60_000 },
  "enter a sign-in code": { vault: { ...login, tool: "browser_enter_code" } },
  "type on the computer": { vault: { ...login, tool: "computer_fill_secret", target: "Mail" } },
  "send in a request": {
    vault: { ...key, tool: "http_request", target: "https://api.example.com" },
  },
  "run a command with one variable": {
    vault: { ...key, env: ["DEPLOY_KEY"], hosts: ["api.example.com"] },
    expiresAt: NOW + 150_000,
  },
  "run a command with two variables and two hosts": {
    vault: { ...key, env: ["DEPLOY_ID", "DEPLOY_KEY"], hosts: ["a.example.com", "b.example.com"] },
  },
  "run a command that can reach nothing": { vault: { ...key, env: ["DEPLOY_KEY"], hosts: [] } },
  "save a key from a page": {
    vault: {
      ...key,
      tool: "browser_save_secret",
      target: "https://dashboard.example.com",
      hosts: ["api.example.com"],
    },
  },
  "save a login from a page": { vault: { ...login, tool: "browser_save_secret" } },
  "a tool added later": { vault: { ...login, tool: "tool_added_later" } },
};

const CREDENTIALS: Record<string, { origin: string; expiresAt?: number }> = {
  "a site": { origin: "https://github.com", expiresAt: NOW + 150_000 },
  "a site on its own port": { origin: "https://nas.example.com:8443" },
  "a site on the usual port": { origin: "https://nas.example.com:443" },
  "not an address": { origin: "the office router" },
};

const NOTES: { note?: string; approval?: ChatToolCall["approval"] }[] = [
  {},
  { approval: "approved" },
  { approval: "auto" },
  { approval: "yolo" },
  { note: "timed out" },
  { note: "timed out", approval: "approved" },
  { note: "timed out", approval: "auto" },
  { note: "timed out", approval: "yolo" },
];

function waiting(name: string, extra: Partial<ChatToolCall>): ChatToolCall {
  return { id: "call-1", name, args: {}, status: "awaiting_approval", taskId: 1, ...extra };
}

function wordsOnTheWeb() {
  return {
    bot: BOT,
    now: NOW,
    vault: Object.entries(VAULT).map(([about, { vault, expiresAt }]) => {
      const call = { ...waiting(vault.tool, { expiresAt }), vault };
      const { title, command, description } = vaultApprovalText(call, BOT, NOW);
      return { about, call, words: { title, command, description } };
    }),
    credentials: Object.entries(CREDENTIALS).map(([about, { origin, expiresAt }]) => {
      const credentials = {
        status: "pending" as const,
        origin,
        title: "Sign in",
        purpose: "to open the page",
        fields: [],
      };
      const call = { ...waiting("request_credentials", { expiresAt }), credentials };
      return { about, call, words: credentialRequestText(call, BOT, NOW) };
    }),
    notes: NOTES.map((said) => ({ ...said, words: approvalNote(said.note, said.approval) })),
  };
}

describe("approval words", () => {
  it("are recorded for the Android app, which must say the same", () => {
    const text = `${JSON.stringify(wordsOnTheWeb(), null, 2)}\n`;
    if (UPDATE) {
      fs.writeFileSync(WORDS, text);
      return;
    }
    expect(text, `approval-words.json differs from the web client. ${RERUN}`).toBe(
      fs.readFileSync(WORDS, "utf8"),
    );
  });
});
