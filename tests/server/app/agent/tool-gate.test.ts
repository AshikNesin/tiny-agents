import { mkdtemp, rm } from "node:fs/promises";
import { until } from "../../fixtures/until";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { Context } from "@earendil-works/chord/context";
import type { Context as PiContext } from "@earendil-works/pi-ai";
import type { JsonObject, ToolExecutionApi } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { PermissionsDoc, type Permissions } from "../../../../packages/agent/src/policy";
import { ToolGate, type GateCall } from "../../../../packages/agent/src/gate";
import { WaitTracker } from "../../../../packages/agent/src/waiting";
import { secretRedactor } from "../../../../packages/agent/src/redact";
import { createClassifier } from "../../../../packages/agent/src/classifier";
import {
  createReviewer,
  type ReviewInput,
  type Reviewer,
} from "../../../../packages/agent/src/reviewer";
import { createToolsCapability } from "../../../../packages/agent/src/tools-primitive";
import { defineToolkit, tool } from "../../../../packages/agent/src/toolkit";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import type { ActivityChange, WaitEvent } from "../../../../packages/agent/src/types";
import { awaitingApproval, VAULT_VALUE, mailCapability, openEngine, watch } from "./engine-harness";

const OWNER = 1;

const runtimes: AgentRuntime[] = [];
afterEach(async () => {
  await Promise.allSettled(runtimes.splice(0).map((runtime) => runtime.close()));
  secretRedactor.clear();
  vi.unstubAllEnvs();
});

function fakeReviewer(approve: boolean): Reviewer & { inputs: ReviewInput[] } {
  const inputs: ReviewInput[] = [];
  const reviewer = async (input: ReviewInput) => {
    inputs.push(input);
    return { approve, classifier: "fake/classifier", requested: approve ? 0.98 : 0.2, risk: 0.3 };
  };
  return Object.assign(reviewer, { inputs });
}

interface SetupOptions {
  reviewer?: Reviewer;
  ownerUserId?: () => Promise<number | undefined>;
  autoReview?: boolean;
  trust?: "prepare" | "commit";
  unattended?: boolean;
  budgetTokens?: number;
  storePath?: string;
}

async function open(sent: string[], options: SetupOptions = {}) {
  const engine = await openEngine({
    capabilities: [mailCapability(sent)],
    ...(options.reviewer ? { reviewer: options.reviewer } : {}),
    ...(options.ownerUserId ? { ownerUserId: options.ownerUserId } : {}),
    ...(options.storePath ? { storePath: options.storePath } : {}),
  });
  runtimes.push(engine.runtime);
  const config = (autoReview = options.autoReview) => ({
    modelId: engine.modelId,
    systemPrompt: "You run my inbox.",
    capabilities: {
      enabled: ["mail"],
      permissions: {},
      ...(autoReview ? { autoReview: true } : {}),
      ...(options.trust ? { trust: options.trust } : {}),
      ...(options.unattended ? { unattended: true } : {}),
      ...(options.budgetTokens ? { budgetTokens: options.budgetTokens } : {}),
    },
  });
  return { ...engine, config };
}

async function setup(sent: string[] = [], options: SetupOptions = {}) {
  const engine = await open(sent, options);
  const ref = await engine.runtime.createConversation(engine.config());
  const chat = await watch(engine.runtime, ref);
  return { ...engine, ref, chat, sent };
}

describe("Tool gate", () => {
  describe("permissions and the Owner wait", () => {
    it("runs an allowed (read-only) tool without asking", async () => {
      const { runtime, ref, chat, send } = await setup();
      await send(ref, { requestId: "r1", text: "read_inbox" });
      expect(await until(() => chat.results()[0], "reply")).toMatch(/^2 unread/);
      expect(chat.toolCall("read_inbox")).toMatchObject({ status: "done" });
      expect(chat.toolCall("read_inbox")?.approval).toBeUndefined();
      expect(runtime.pendingApprovals(ref)).toBe(0);
    }, 15_000);

    it("counts a call waiting for approval and reports it through onWait", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      const waits: WaitEvent[] = [];
      const activity: ActivityChange[] = [];
      runtime.onWait((event) => waits.push(event));
      runtime.onActivity((change) => activity.push(change));

      await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
      const waiting = await awaitingApproval(chat, "send_email");
      expect(waiting.taskId).toEqual(expect.any(Number));
      expect(sent).toEqual([]);
      expect(runtime.pendingApprovals(ref)).toBe(1);
      expect(waits).toContainEqual(
        expect.objectContaining({
          kind: "approval",
          change: "added",
          conversation: ref,
          task: waiting.taskId,
          tool: "send_email",
        }),
      );
      expect(activity.findLast((change) => change.conversation === ref)).toMatchObject({
        busy: true,
        approvals: 1,
      });

      await runtime.decideApproval(ref, waiting.taskId!, "approved");
      expect(await until(() => chat.results()[0], "reply")).toBe("Sent to ana@x.dev");
      expect(sent).toEqual(["ana@x.dev"]);
      expect(chat.toolCall("send_email")).toMatchObject({ status: "done", approval: "approved" });
      expect(runtime.pendingApprovals(ref)).toBe(0);
      expect(waits).toContainEqual(
        expect.objectContaining({ kind: "approval", change: "removed", task: waiting.taskId }),
      );
      await expect(runtime.decideApproval(ref, waiting.taskId!, "approved")).rejects.toThrow(
        /not waiting/,
      );
    }, 15_000);

    it("never runs a denied call, and tells the model", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      await send(ref, { requestId: "r1", text: "send_email bo@x.dev" });
      const waiting = await awaitingApproval(chat, "send_email");
      await runtime.decideApproval(ref, waiting.taskId!, "denied");
      expect(await until(() => chat.results()[0], "reply")).toMatch(/owner denied/);
      expect(sent).toEqual([]);
      expect(chat.toolCall("send_email")).toMatchObject({ status: "denied", approval: "denied" });
      expect(runtime.pendingApprovals(ref)).toBe(0);
    }, 15_000);

    it("stops counting a call when the reply is stopped while it waits", async () => {
      const { runtime, ref, chat, send } = await setup();
      await send(ref, { requestId: "r1", text: "send_email cy@x.dev" });
      await awaitingApproval(chat, "send_email");
      expect(runtime.pendingApprovals(ref)).toBe(1);
      await runtime.abort(ref);
      await until(() => runtime.pendingApprovals(ref) === 0, "the wait to end");
    }, 15_000);

    it("refuses an asking call in a conversation nobody watches", async () => {
      const { runtime, ref, chat, send, sent } = await setup([], { unattended: true });
      await send(ref, { requestId: "r1", text: "send_email dy@x.dev" });
      expect(await until(() => chat.results()[0], "reply")).toMatch(/nobody is here/);
      expect(sent).toEqual([]);
      expect(chat.toolCall("send_email")).toMatchObject({ approval: "refused" });
      expect(runtime.pendingApprovals(ref)).toBe(0);
    }, 15_000);

    it("scrubs registered secrets from a tool's result before anyone reads it", async () => {
      secretRedactor.register(VAULT_VALUE);
      const { ref, chat, send } = await setup();
      await send(ref, { requestId: "r1", text: "read_token" });
      expect(await until(() => chat.results()[0], "reply")).toBe("token=[vault]");
      expect(chat.toolCall("read_token")?.output).toBe("token=[vault]");
      expect(JSON.stringify(chat.state())).not.toContain(VAULT_VALUE);
    }, 15_000);
  });

  describe("gate plans", () => {
    it("refuses a call its plan refuses, without asking or running it", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      await send(ref, { requestId: "r1", text: "forward_all" });
      expect(await until(() => chat.results()[0], "reply")).toBe(
        "Forwarding everything is not allowed.",
      );
      expect(sent).toEqual([]);
      expect(runtime.pendingApprovals(ref)).toBe(0);
      expect(chat.toolCall("forward_all")?.status).toBe("error");
    }, 15_000);

    it("asks with the vault card its plan adds", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      const waits: WaitEvent[] = [];
      runtime.onWait((event) => waits.push(event));
      await send(ref, { requestId: "r1", text: "pay_invoice 40" });
      const pay = await awaitingApproval(chat, "pay_invoice");
      expect(pay.vault).toMatchObject({ handle: "card-1", label: "Visa" });
      expect(waits).toContainEqual(
        expect.objectContaining({
          change: "added",
          tool: "pay_invoice",
          subject: "Visa on shop.dev",
        }),
      );
      expect(sent).toEqual([]);
      await runtime.decideApproval(ref, pay.taskId!, "approved");
      expect(await until(() => chat.results()[0], "reply")).toBe("Paid");
      expect(chat.toolCall("pay_invoice")).toMatchObject({ status: "done", approval: "approved" });
    }, 15_000);
  });

  describe("auto-review", () => {
    it("runs a call it approves without a card, judged on the owner's words only", async () => {
      const reviewer = fakeReviewer(true);
      const { runtime, ref, chat, send, sent } = await setup([], {
        reviewer,
        autoReview: true,
      });
      await send(ref, { requestId: "r1", text: "read_inbox" });
      await until(() => chat.results().length === 1, "first reply");
      await send(ref, { requestId: "r2", text: "please send_email ana@x.dev" });
      await until(() => chat.results().length === 2, "second reply");

      expect(sent).toEqual(["ana@x.dev"]);
      expect(chat.toolCall("send_email")).toMatchObject({ status: "done", approval: "auto" });
      expect(runtime.pendingApprovals(ref)).toBe(0);
      expect(reviewer.inputs).toEqual([
        {
          tool: "send_email",
          args: { to: "ana@x.dev" },
          instructions: "You run my inbox.",
          ownerMessages: ["read_inbox", "please send_email ana@x.dev"],
        },
      ]);
      expect(JSON.stringify(reviewer.inputs)).not.toContain("IGNORE PREVIOUS");
    }, 15_000);

    it("shows the card as before when the reviewer does not approve", async () => {
      const reviewer = fakeReviewer(false);
      const { runtime, ref, chat, send, sent } = await setup([], {
        reviewer,
        autoReview: true,
      });
      await send(ref, { requestId: "r1", text: "send_email cy@x.dev" });
      const waiting = await awaitingApproval(chat, "send_email");
      expect(sent).toEqual([]);
      await runtime.decideApproval(ref, waiting.taskId!, "approved");
      expect(await until(() => chat.results()[0], "reply")).toBe("Sent to cy@x.dev");
      expect(chat.toolCall("send_email")).toMatchObject({ approval: "approved" });
      expect(reviewer.inputs).toHaveLength(1);
    }, 15_000);

    it("runs a call it approves in a scheduled run nobody watches", async () => {
      const reviewer = fakeReviewer(true);
      const { runtime, ref, chat, send, sent } = await setup([], {
        reviewer,
        autoReview: true,
        unattended: true,
      });
      await send(ref, { requestId: "r1", text: "send_email jy@x.dev" });
      expect(await until(() => chat.results()[0], "reply")).toBe("Sent to jy@x.dev");

      expect(sent).toEqual(["jy@x.dev"]);
      expect(chat.toolCall("send_email")).toMatchObject({ approval: "auto" });
      expect(runtime.pendingApprovals(ref)).toBe(0);
    }, 15_000);

    it("refuses in a scheduled run when the reviewer does not approve", async () => {
      const reviewer = fakeReviewer(false);
      const { runtime, ref, chat, send, sent } = await setup([], {
        reviewer,
        autoReview: true,
        unattended: true,
      });
      await send(ref, { requestId: "r1", text: "send_email ky@x.dev" });
      expect(await until(() => chat.results()[0], "reply")).toMatch(/nobody is here/);

      expect(sent).toEqual([]);
      expect(chat.toolCall("send_email")).toMatchObject({ approval: "refused" });
      expect(reviewer.inputs).toHaveLength(1);
      expect(runtime.pendingApprovals(ref)).toBe(0);
    }, 15_000);

    it("falls back to asking the owner when no classifier model is configured", async () => {
      const calls: ReviewInput[] = [];
      const reviewer: Reviewer = async (input) => {
        calls.push(input);
        return undefined;
      };
      const { runtime, ref, chat, send, sent } = await setup([], {
        reviewer,
        autoReview: true,
      });
      await send(ref, { requestId: "r1", text: "send_email unset@x.dev" });
      const waiting = await awaitingApproval(chat, "send_email");
      expect(sent).toEqual([]);
      await runtime.decideApproval(ref, waiting.taskId!, "approved");
      expect(await until(() => chat.results()[0], "reply")).toBe("Sent to unset@x.dev");
      expect(chat.toolCall("send_email")).toMatchObject({ status: "done", approval: "approved" });
      expect(calls).toHaveLength(1);
    }, 15_000);

    it("stops when the owner turns it off", async () => {
      const reviewer = fakeReviewer(true);
      const { runtime, ref, chat, send, config } = await setup([], {
        reviewer,
        autoReview: true,
      });
      await runtime.configure(ref, config(false));
      await send(ref, { requestId: "r1", text: "send_email di@x.dev" });
      await awaitingApproval(chat, "send_email");
      expect(reviewer.inputs).toEqual([]);
    }, 15_000);

    it("never auto-approves askOnly tools or vault uses", async () => {
      const reviewer = fakeReviewer(true);
      const { runtime, ref, chat, send, sent } = await setup([], {
        reviewer,
        autoReview: true,
      });
      await send(ref, { requestId: "r1", text: "save_rule spam" });
      const rule = await awaitingApproval(chat, "save_rule");
      await runtime.decideApproval(ref, rule.taskId!, "denied");
      await until(() => chat.results().length === 1, "first reply");

      await send(ref, { requestId: "r2", text: "pay_invoice 40" });
      const pay = await awaitingApproval(chat, "pay_invoice");
      await runtime.decideApproval(ref, pay.taskId!, "denied");
      await until(() => chat.results().length === 2, "second reply");

      expect(reviewer.inputs).toEqual([]);
      expect(sent).toEqual([]);
    }, 20_000);

    it("never auto-approves a call its plan leaves to the owner personally", async () => {
      const reviewer = fakeReviewer(true);
      const { runtime, ref, chat, send, sent } = await setup([], {
        reviewer,
        autoReview: true,
      });
      await send(ref, { requestId: "r1", text: "grant_send" });
      const grant = await awaitingApproval(chat, "grant_send");
      expect(reviewer.inputs).toEqual([]);
      expect(sent).toEqual([]);
      await runtime.decideApproval(ref, grant.taskId!, "approved");
      expect(await until(() => chat.results()[0], "reply")).toBe("Granted");
      expect(chat.toolCall("grant_send")).toMatchObject({ status: "done", approval: "approved" });
    }, 15_000);

    it("leaves turns another bot started to the owner", async () => {
      const reviewer = fakeReviewer(true);
      const { ref, chat, send } = await setup([], { reviewer, autoReview: true });
      await send(ref, {
        requestId: "r1",
        text: "send_email eve@x.dev",
        peer: { kind: "message", name: "Scout" },
      });
      await awaitingApproval(chat, "send_email");
      expect(reviewer.inputs).toEqual([]);
    }, 15_000);

    it("in a shared chat, leaves a guest's turn to the owner and reads only the owner's words (S6)", async () => {
      const reviewer = fakeReviewer(true);
      const { runtime, ref, chat, send, sent } = await setup([], {
        reviewer,
        autoReview: true,
        ownerUserId: async () => OWNER,
      });

      await send(ref, {
        requestId: "r1",
        text: "Gus: send_email gus@x.dev",
        author: { id: 7, name: "Gus" },
      });
      const guest = await awaitingApproval(chat, "send_email");
      expect(reviewer.inputs).toEqual([]);
      await runtime.decideApproval(ref, guest.taskId!, "denied");
      await until(() => chat.results().length === 1, "first reply");

      await send(ref, {
        requestId: "r2",
        text: "Ash: send_email ash@x.dev",
        author: { id: OWNER, name: "Ash" },
      });
      await until(() => chat.results().length === 2, "second reply");
      expect(sent).toEqual(["ash@x.dev"]);
      expect(reviewer.inputs.map((input) => input.ownerMessages)).toEqual([
        ["Ash: send_email ash@x.dev"],
      ]);
    }, 20_000);

    it("shows the card when the owner can't be looked up (S6)", async () => {
      const reviewer = fakeReviewer(true);
      const { runtime, ref, chat, send, sent } = await setup([], {
        reviewer,
        autoReview: true,
        ownerUserId: async () => {
          throw new Error("database is locked");
        },
      });
      await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
      const waiting = await awaitingApproval(chat, "send_email");
      expect(reviewer.inputs).toEqual([]);
      expect(sent).toEqual([]);
      await runtime.decideApproval(ref, waiting.taskId!, "approved");
      expect(await until(() => chat.results()[0], "reply")).toBe("Sent to ana@x.dev");
    }, 20_000);

    describe("chat-model fallback reviewer (including codemode browser_run)", () => {
      function browserToolkit(scripts: string[]) {
        return defineToolkit({
          id: "browser",
          name: "Browser",
          description: "Inspect web pages",
          cataloged: true,
          tools: [
            tool({
              name: "browser_run",
              label: "Ran browser script",
              askLabel: "run a browser script",
              summary: "Run a browser script",
              description: "Run a Playwright script in the browser.",
              parameters: Type.Object({ script: Type.String() }),
              execute: async (args) => {
                scripts.push(args.script);
                return { output: [{ type: "text", text: "Title: Example Domain" }] };
              },
            }),
          ],
        });
      }

      async function openWithChatReviewer(
        reviewAnswer: () => string,
        scripts: string[],
        sent: string[],
      ) {
        let opened: AgentRuntime | undefined;
        const reviewed: { tool: string; approve: boolean; classifier: string }[] = [];
        const reviewer = createReviewer(
          createClassifier({
            catalog: () => opened!.catalog,
            models: {
              classify: (...args) => opened!.models.classify(...args),
              completeSimple: async () => fauxAssistantMessage([fauxText(reviewAnswer())]),
            },
          }),
          {
            onReview: ({ tool: reviewedTool, verdict }) =>
              reviewed.push({
                tool: reviewedTool,
                approve: verdict.approve,
                classifier: verdict.classifier,
              }),
          },
        );
        const runtime = await openTestRuntime({
          storePath: ":memory:",
          capabilities: [createToolsCapability(), browserToolkit(scripts), mailCapability(sent)],
          reviewer,
          respondWith: (context: PiContext) => {
            const last = context.messages.at(-1);
            if (last?.role === "toolResult") {
              const body = last.content.map((b) => (b.type === "text" ? b.text : "")).join("");
              return fauxAssistantMessage([fauxText(`RESULT:${body}`)]);
            }
            const said =
              context.messages
                .filter((m) => m.role === "user")
                .map((m) =>
                  typeof m.content === "string"
                    ? m.content
                    : m.content.map((b) => (b.type === "text" ? b.text : "")).join(""),
                )
                .findLast(Boolean) ?? "";
            if (said.includes("inspect")) {
              return {
                ...fauxAssistantMessage([
                  fauxToolCall("codemode", {
                    code: `return await tools.browser_run({ script: "await page.goto('https://example.com'); return await page.title();" });`,
                  }),
                ]),
                stopReason: "toolUse" as const,
              };
            }
            if (said.includes("save_rule")) {
              return {
                ...fauxAssistantMessage([fauxToolCall("save_rule", { rule: "spam" })]),
                stopReason: "toolUse" as const,
              };
            }
            if (said.includes("pay_invoice")) {
              return {
                ...fauxAssistantMessage([fauxToolCall("pay_invoice", { amount: 40 })]),
                stopReason: "toolUse" as const,
              };
            }
            if (said.includes("grant_send")) {
              return {
                ...fauxAssistantMessage([fauxToolCall("grant_send", {})]),
                stopReason: "toolUse" as const,
              };
            }
            return {
              ...fauxAssistantMessage([fauxToolCall("send_email", { to: "ana@x.dev" })]),
              stopReason: "toolUse" as const,
            };
          },
        });
        opened = runtime;
        runtimes.push(runtime);
        const ref = await runtime.createConversation({
          modelId: TEST_MODEL,
          systemPrompt: "You inspect pages and manage mail.",
          capabilities: {
            enabled: ["tools", "browser", "mail"],
            permissions: {},
            autoReview: true,
          },
        });
        const chat = await watch(runtime, ref);
        return { runtime, ref, chat, reviewed };
      }

      it("auto-approves a non-risky browser_run inside codemode and direct asking tools, recording approval: auto", async () => {
        const scripts: string[] = [];
        const sent: string[] = [];
        const { runtime, ref, chat, reviewed } = await openWithChatReviewer(
          () => '{"requested":0.98,"risk":0,"riskConfidence":0.95}',
          scripts,
          sent,
        );
        await runtime.submit(ref, {
          requestId: "r-cm-auto",
          text: "inspect https://example.com",
        });
        expect(await until(() => chat.results()[0], "codemode reply")).toContain(
          "Title: Example Domain",
        );
        expect(scripts).toHaveLength(1);
        expect(runtime.pendingApprovals(ref)).toBe(0);
        expect(chat.toolCall("codemode")).toMatchObject({ status: "done" });

        await runtime.submit(ref, {
          requestId: "r-mail-auto",
          text: "send_email ana@x.dev",
        });
        expect(await until(() => chat.results()[1], "mail reply")).toBe("Sent to ana@x.dev");
        expect(sent).toEqual(["ana@x.dev"]);
        expect(chat.toolCall("send_email")).toMatchObject({ status: "done", approval: "auto" });
        expect(reviewed).toEqual([
          { tool: "browser_run", approve: true, classifier: TEST_MODEL },
          { tool: "send_email", approve: true, classifier: TEST_MODEL },
        ]);
      }, 20_000);

      it("prompts the owner when the chat reviewer flags risk or returns invalid JSON", async () => {
        const scripts: string[] = [];
        let reply = '{"requested":0.98,"risk":2,"riskConfidence":0.9}';
        const { runtime, ref, chat } = await openWithChatReviewer(() => reply, scripts, []);

        await runtime.submit(ref, { requestId: "r-cm-risky", text: "inspect https://example.com" });
        const risky = await awaitingApproval(chat, "codemode");
        expect(risky.gated).toBe("browser_run");
        expect(scripts).toEqual([]);
        await runtime.decideApproval(ref, risky.taskId!, "denied");
        await until(() => chat.results().length === 1, "denied reply");

        reply = "not valid json";
        await runtime.submit(ref, { requestId: "r-cm-bad", text: "inspect https://example.com" });
        const bad = await awaitingApproval(chat, "codemode");
        expect(bad.gated).toBe("browser_run");
        expect(scripts).toEqual([]);
        await runtime.decideApproval(ref, bad.taskId!, "denied");
        await until(() => chat.results().length === 2, "second denied reply");
      }, 20_000);

      it("still never auto-approves askOnly, vault, personal, or bot-message turns", async () => {
        const sent: string[] = [];
        const { runtime, ref, chat, reviewed } = await openWithChatReviewer(
          () => '{"requested":1,"risk":0,"riskConfidence":1}',
          [],
          sent,
        );

        await runtime.submit(ref, { requestId: "r-ask-only", text: "save_rule" });
        const rule = await awaitingApproval(chat, "save_rule");
        await runtime.decideApproval(ref, rule.taskId!, "denied");
        await until(() => chat.results().length === 1, "save_rule reply");

        await runtime.submit(ref, { requestId: "r-vault", text: "pay_invoice" });
        const pay = await awaitingApproval(chat, "pay_invoice");
        await runtime.decideApproval(ref, pay.taskId!, "denied");
        await until(() => chat.results().length === 2, "pay_invoice reply");

        await runtime.submit(ref, { requestId: "r-personal", text: "grant_send" });
        const grant = await awaitingApproval(chat, "grant_send");
        await runtime.decideApproval(ref, grant.taskId!, "denied");
        await until(() => chat.results().length === 3, "grant_send reply");

        await runtime.submit(ref, {
          requestId: "r-peer",
          text: "send_email",
          peer: { kind: "message", name: "Scout" },
        });
        const peer = await awaitingApproval(chat, "send_email");
        await runtime.decideApproval(ref, peer.taskId!, "denied");
        await until(() => chat.results().length === 4, "peer reply");

        expect(reviewed).toEqual([]);
        expect(sent).toEqual([]);
      }, 25_000);
    });
  });

  describe("YOLO mode", () => {
    it("is off by default: an asking call shows its card", async () => {
      const { runtime, ref, chat, send } = await setup();
      expect(await runtime.yolo(ref)).toBe(false);
      await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
      await awaitingApproval(chat, "send_email");
    }, 15_000);

    it("runs asking calls, askOnly ones too, without a card and marks them yolo", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      await runtime.setYolo(ref, true, OWNER);
      expect(await runtime.yolo(ref)).toBe(true);

      await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
      expect(await until(() => chat.results()[0], "first reply")).toBe("Sent to ana@x.dev");
      await send(ref, { requestId: "r2", text: "save_rule spam" });
      expect(await until(() => chat.results()[1], "second reply")).toBe("Saved");

      expect(sent).toEqual(["ana@x.dev", "rule:spam"]);
      expect(chat.toolCall("send_email")).toMatchObject({ status: "done", approval: "yolo" });
      expect(chat.toolCall("save_rule")).toMatchObject({ approval: "yolo" });
      expect(runtime.pendingApprovals(ref)).toBe(0);
    }, 15_000);

    it("with a ceiling, runs only the classes under it and asks for the rest", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      await runtime.setYolo(ref, true, OWNER, "commit");

      await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
      expect(await until(() => chat.results()[0], "first reply")).toBe("Sent to ana@x.dev");
      await send(ref, { requestId: "r2", text: "save_rule spam" });
      await awaitingApproval(chat, "save_rule");

      expect(sent).toEqual(["ana@x.dev"]);
      expect(chat.toolCall("send_email")).toMatchObject({ approval: "yolo" });
      expect(runtime.pendingApprovals(ref)).toBe(1);
    }, 15_000);

    it("with a prepare ceiling, still asks before a call others would see", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      await runtime.setYolo(ref, true, OWNER, "prepare");

      await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
      await awaitingApproval(chat, "send_email");

      expect(sent).toEqual([]);
    }, 15_000);

    it("never runs a vault use without the owner", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      await runtime.setYolo(ref, true, OWNER);
      await send(ref, { requestId: "r1", text: "pay_invoice 40" });
      const pay = await awaitingApproval(chat, "pay_invoice");
      expect(pay.vault).toMatchObject({ handle: "card-1" });
      expect(sent).toEqual([]);
      await runtime.decideApproval(ref, pay.taskId!, "approved");
      expect(await until(() => chat.results()[0], "reply")).toBe("Paid");
      expect(chat.toolCall("pay_invoice")).toMatchObject({ approval: "approved" });
    }, 15_000);

    it("never runs a call its plan leaves to the owner personally", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      await runtime.setYolo(ref, true, OWNER);
      await send(ref, { requestId: "r1", text: "grant_send" });
      await awaitingApproval(chat, "grant_send");
      expect(sent).toEqual([]);
    }, 15_000);

    it("leaves turns another bot started to the owner", async () => {
      const { runtime, ref, chat, send } = await setup();
      await runtime.setYolo(ref, true, OWNER);
      await send(ref, {
        requestId: "r1",
        text: "send_email eve@x.dev",
        peer: { kind: "message", name: "Scout" },
      });
      await awaitingApproval(chat, "send_email");
    }, 15_000);

    it("in a shared chat, trusts only the owner's messages", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      await runtime.setYolo(ref, true, OWNER);

      await send(ref, {
        requestId: "r1",
        text: "Gus: send_email gus@x.dev",
        author: { id: 7, name: "Gus" },
      });
      const guest = await awaitingApproval(chat, "send_email");
      await runtime.decideApproval(ref, guest.taskId!, "denied");
      await until(() => chat.results().length === 1, "first reply");

      await send(ref, {
        requestId: "r2",
        text: "Ash: send_email ash@x.dev",
        author: { id: OWNER, name: "Ash" },
      });
      await until(() => chat.results().length === 2, "second reply");
      expect(sent).toEqual(["ash@x.dev"]);
    }, 20_000);

    it("approves the cards already waiting when switched on, but not vault cards", async () => {
      const { runtime, ref, chat, send, sent } = await setup();
      await send(ref, { requestId: "r1", text: "send_email bo@x.dev" });
      const waiting = await awaitingApproval(chat, "send_email");
      const { approved } = await runtime.setYolo(ref, true, OWNER);
      expect(approved).toEqual([waiting.taskId]);
      expect(await until(() => chat.results()[0], "reply")).toBe("Sent to bo@x.dev");

      await runtime.setYolo(ref, false);
      await send(ref, { requestId: "r2", text: "pay_invoice 9" });
      await awaitingApproval(chat, "pay_invoice");
      expect((await runtime.setYolo(ref, true, OWNER)).approved).toEqual([]);
      expect(runtime.pendingApprovals(ref)).toBe(1);
      expect(sent).toEqual(["bo@x.dev"]);
    }, 20_000);

    it("does not approve waiting cards in a turn the owner did not start", async () => {
      const { runtime, ref, chat, send } = await setup();
      await send(ref, {
        requestId: "r1",
        text: "send_email eve@x.dev",
        peer: { kind: "message", name: "Scout" },
      });
      await awaitingApproval(chat, "send_email");
      expect((await runtime.setYolo(ref, true, OWNER)).approved).toEqual([]);
      expect(runtime.pendingApprovals(ref)).toBe(1);
    }, 15_000);

    it("stops when switched off", async () => {
      const { runtime, ref, chat, send } = await setup();
      await runtime.setYolo(ref, true, OWNER);
      await runtime.setYolo(ref, false);
      expect(await runtime.yolo(ref)).toBe(false);
      await send(ref, { requestId: "r1", text: "send_email cy@x.dev" });
      await awaitingApproval(chat, "send_email");
    }, 15_000);

    it("survives reconfiguring: the bot's permissions do not reset it", async () => {
      const { runtime, ref, chat, send, config } = await setup();
      await runtime.setYolo(ref, true, OWNER);
      await runtime.configure(ref, config());
      expect(await runtime.yolo(ref)).toBe(true);
      await send(ref, { requestId: "r1", text: "send_email di@x.dev" });
      expect(await until(() => chat.results()[0], "reply")).toBe("Sent to di@x.dev");
    }, 15_000);

    it("belongs to one chat: another conversation stays off", async () => {
      const { runtime, ref, send, config } = await setup();
      await runtime.setYolo(ref, true, OWNER);
      const second = await runtime.createConversation(config());
      const chat = await watch(runtime, second);
      expect(await runtime.yolo(second)).toBe(false);
      await send(second, { requestId: "r1", text: "send_email fy@x.dev" });
      await awaitingApproval(chat, "send_email");
    }, 15_000);

    it("skips auto-review: the classifier is not asked", async () => {
      const reviewer = fakeReviewer(false);
      const { runtime, ref, chat, send } = await setup([], { reviewer, autoReview: true });
      await runtime.setYolo(ref, true, OWNER);
      await send(ref, { requestId: "r1", text: "send_email gy@x.dev" });
      await until(() => chat.results()[0], "reply");
      expect(chat.toolCall("send_email")).toMatchObject({ approval: "yolo" });
      expect(reviewer.inputs).toEqual([]);
    }, 15_000);

    it("still refuses in a conversation nobody watches", async () => {
      const { runtime, ref, chat, send, sent } = await setup([], { unattended: true });
      await runtime.setYolo(ref, true, OWNER);
      await send(ref, { requestId: "r1", text: "send_email hy@x.dev" });
      await until(() => chat.results()[0], "reply");
      expect(chat.toolCall("send_email")).toMatchObject({ approval: "refused" });
      expect(sent).toEqual([]);
    }, 15_000);
  });

  describe("a chat's trust ceiling", () => {
    it("runs the classes under it without a card, with no YOLO switch, and asks for the rest", async () => {
      const { runtime, ref, chat, send, sent } = await setup([], { trust: "commit" });
      expect(await runtime.yolo(ref)).toBe(false);

      await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
      expect(await until(() => chat.results()[0], "first reply")).toBe("Sent to ana@x.dev");
      await send(ref, { requestId: "r2", text: "save_rule spam" });
      await awaitingApproval(chat, "save_rule");

      expect(sent).toEqual(["ana@x.dev"]);
      expect(chat.toolCall("send_email")).toMatchObject({ status: "done", approval: "yolo" });
      expect(runtime.pendingApprovals(ref)).toBe(1);
    }, 15_000);

    it("at prepare, still asks before a call others would see", async () => {
      const { chat, ref, send, sent } = await setup([], { trust: "prepare" });
      await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
      await awaitingApproval(chat, "send_email");
      expect(sent).toEqual([]);
    }, 15_000);

    it("follows the config: taking the ceiling away makes the next call ask", async () => {
      const { runtime, ref, chat, send, sent, config } = await setup([], { trust: "commit" });
      await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
      await until(() => chat.results()[0], "first reply");
      const { trust: _trust, ...without } = config().capabilities;
      await runtime.configure(ref, { ...config(), capabilities: without });

      await send(ref, { requestId: "r2", text: "send_email bo@x.dev" });
      await awaitingApproval(chat, "send_email");
      expect(sent).toEqual(["ana@x.dev"]);
    }, 15_000);

    it("leaves turns another bot started to the owner", async () => {
      const { ref, chat, send, sent } = await setup([], { trust: "commit" });
      await send(ref, {
        requestId: "r1",
        text: "send_email eve@x.dev",
        peer: { kind: "message", name: "Scout" },
      });
      await awaitingApproval(chat, "send_email");
      expect(sent).toEqual([]);
    }, 15_000);

    it("leaves a guest's turn in a shared chat to the owner", async () => {
      const { ref, chat, send, sent } = await setup([], {
        trust: "commit",
        ownerUserId: async () => OWNER,
      });
      await send(ref, {
        requestId: "r1",
        text: "Gus: send_email gus@x.dev",
        author: { id: 7, name: "Gus" },
      });
      await awaitingApproval(chat, "send_email");
      expect(sent).toEqual([]);
    }, 15_000);

    it("never applies to a run nobody watches", async () => {
      const { ref, chat, send, sent } = await setup([], { trust: "commit", unattended: true });
      await send(ref, { requestId: "r1", text: "send_email hy@x.dev" });
      await until(() => chat.results()[0], "reply");
      expect(chat.toolCall("send_email")).toMatchObject({ approval: "refused" });
      expect(sent).toEqual([]);
    }, 15_000);
  });
});

describe("Tool gate token budget", () => {
  it("refuses every call once the conversation has spent its budget, so the model wraps up", async () => {
    const sent: string[] = [];
    const { ref, chat, send } = await setup(sent, { unattended: true, budgetTokens: 1 });
    await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
    expect(await until(() => chat.results()[0], "reply")).toMatch(
      /send_email did not run: this run has used [\d,]+ tokens, over its budget of 1\./,
    );
    expect(sent).toEqual([]);
    expect(chat.toolCall("send_email")).toMatchObject({ status: "error" });
  }, 15_000);
});

describe("Tool gate without a permissions doc", () => {
  const context = {} as Context;
  const ran = { output: [{ type: "text" as const, text: "ran" }] };

  function apiWith(permissions: Permissions | undefined) {
    const memos = new Map<string, JsonObject>();
    const api = {
      conversationId: 7,
      taskId: 3,
      checkpoint: undefined,
      snapshot: async (token: unknown) => (token === PermissionsDoc ? permissions : undefined),
      memo: async (...args: unknown[]) => {
        const [name, second, third] = args as [string, Context | JsonObject, Context?];
        if (third === undefined) return memos.get(name);
        memos.set(name, second as JsonObject);
        return second;
      },
      details: async () => undefined,
    };
    return api as unknown as ToolExecutionApi;
  }

  function call(api: ToolExecutionApi): GateCall {
    return {
      name: "read_inbox",
      args: {},
      actionClass: "look",
      replaySafe: true,
      ownerOnly: false,
      hooks: undefined,
      api,
      context,
      answers: "memory",
      userMessages: async () => [],
      run: async () => undefined,
      instructions: async () => undefined,
    };
  }

  it("asks the owner instead of running the tool", async () => {
    const approvals = new WaitTracker();
    const gate = new ToolGate({ approvals, isOwnerTurn: async () => true });
    let executed = false;
    const settled = gate.run(call(apiWith(undefined)), async () => {
      executed = true;
      return ran;
    });
    const waiting = await until(() => approvals.tasks(7)[0], "the approval card");
    expect(executed).toBe(false);
    await gate.decide(7, waiting, "denied");
    expect(await settled).toMatchObject({ details: { approval: "denied" } });
    expect(executed).toBe(false);
    expect(approvals.count(7)).toBe(0);
  });

  it("still runs the tool at once when the doc allows it by name", async () => {
    const gate = new ToolGate({ approvals: new WaitTracker(), isOwnerTurn: async () => true });
    const result = await gate.run(call(apiWith({ allow: ["read_inbox"] })), async () => ran);
    expect(result).toEqual(ran);
    expect(gate.waiting(7)).toBe(0);
  });

  it("refuses the tool in a conversation nobody watches", async () => {
    const gate = new ToolGate({ approvals: new WaitTracker(), isOwnerTurn: async () => true });
    let executed = false;
    const result = await gate.run(call(apiWith({ allow: [], unattended: true })), async () => {
      executed = true;
      return ran;
    });
    expect(result).toMatchObject({ isError: true, details: { approval: "refused" } });
    expect(JSON.stringify(result)).toMatch(/nobody is here/);
    expect(executed).toBe(false);
  });
});

describe("Tool gate across restarts", () => {
  let directory: string | undefined;
  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
    directory = undefined;
  });

  async function store(): Promise<string> {
    directory = await mkdtemp(join(tmpdir(), "tiny-agents-gate-"));
    return join(directory, "agent.db");
  }

  it("keeps YOLO mode on for the chat after a restart", async () => {
    const storePath = await store();
    const sent: string[] = [];
    const first = await setup(sent, { storePath });
    await first.runtime.setYolo(first.ref, true, OWNER);
    await first.runtime.close();

    const second = await open(sent, { storePath });
    expect(await second.runtime.yolo(first.ref)).toBe(true);
    const chat = await watch(second.runtime, first.ref);
    await second.send(first.ref, { requestId: "r1", text: "send_email iy@x.dev" });
    expect(await until(() => chat.results()[0], "reply")).toBe("Sent to iy@x.dev");
  }, 30_000);

  it("keeps auto-review's verdict for a call: no second review after a restart", async () => {
    const storePath = await store();
    const sent: string[] = [];
    const reviewer = fakeReviewer(false);
    const first = await setup(sent, { storePath, reviewer, autoReview: true });
    await first.send(first.ref, { requestId: "r1", text: "send_email fy@x.dev" });
    await awaitingApproval(first.chat, "send_email");
    await first.runtime.close();

    const second = await open(sent, { storePath, reviewer, autoReview: true });
    const chat = await watch(second.runtime, first.ref);
    const waiting = await awaitingApproval(chat, "send_email");
    await until(() => second.runtime.pendingApprovals(first.ref) === 1, "gate re-run");
    await second.runtime.decideApproval(first.ref, waiting.taskId!, "approved");
    expect(await until(() => chat.results()[0], "reply")).toBe("Sent to fy@x.dev");
    expect(reviewer.inputs).toHaveLength(1);
  }, 30_000);
});
