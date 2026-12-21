import { createModels } from "@earendil-works/pi-ai/models";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { AgentRuntime } from "../../../../packages/agent/src/runtime";
import { createWebToolkit } from "../../../../packages/agent/src/toolkits/web";
import {
  buildProviders,
  sanitizeOpenAICompletionsPayload,
  supportsAssistantReasoningFields,
  type ModelConfig,
} from "../../../../packages/models/src/index";
import { until } from "../../fixtures/until";

function sseResponse(chunks: unknown[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

function textSse(
  text: string,
  reasoning?: { field: "reasoning_content" | "reasoning"; text: string },
) {
  const chunks: unknown[] = [];
  if (reasoning) {
    chunks.push({
      id: "chatcmpl-1",
      object: "chat.completion.chunk",
      created: 1,
      model: "test",
      choices: [
        {
          index: 0,
          delta: { role: "assistant", [reasoning.field]: reasoning.text },
          finish_reason: null,
        },
      ],
    });
  }
  chunks.push(
    {
      id: "chatcmpl-1",
      object: "chat.completion.chunk",
      created: 1,
      model: "test",
      choices: [{ index: 0, delta: { content: text }, finish_reason: null }],
    },
    {
      id: "chatcmpl-1",
      object: "chat.completion.chunk",
      created: 1,
      model: "test",
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    },
  );
  return sseResponse(chunks);
}

function toolCallSse(id: string, name: string, args: Record<string, unknown>) {
  return sseResponse([
    {
      id: "chatcmpl-tc",
      object: "chat.completion.chunk",
      created: 1,
      model: "test",
      choices: [
        {
          index: 0,
          delta: {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id,
                type: "function",
                function: { name, arguments: JSON.stringify(args) },
              },
            ],
          },
          finish_reason: null,
        },
      ],
    },
    {
      id: "chatcmpl-tc",
      object: "chat.completion.chunk",
      created: 1,
      model: "test",
      choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    },
  ]);
}

function jsonError(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface RecordedBody {
  url: string;
  body: {
    model: string;
    messages: Record<string, unknown>[];
    tools?: { function?: { name?: string } }[];
  };
}

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const fn of cleanup.splice(0)) await fn();
});

const credentials = { resolve: async () => "test-key" };

describe("OpenAI-completions compatibility recovery", () => {
  it("recovers when a strict provider rejects a direct call to a cataloged tool not in request.tools", async () => {
    const requests: RecordedBody[] = [];
    const customFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body)) as RecordedBody["body"];
      requests.push({ url, body });
      if (requests.length === 1) {
        return jsonError(400, {
          error: {
            message:
              "Tool call validation failed: attempted to call tool 'web_search' which was not in request.tools",
            type: "invalid_request_error",
            code: "tool_use_failed",
          },
        });
      }
      if (requests.length === 2) {
        return toolCallSse("call_1", "call_tool", {
          name: "web_search",
          arguments: { query: "BSNL SIM 2026 requirements" },
        });
      }
      return textSse("BSNL requires Aadhaar or passport for KYC.");
    };

    const webFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          results: [
            {
              url: "https://bsnl.co.in/sim",
              title: "BSNL SIM KYC 2026",
              snippet: "Aadhaar or passport required for new SIM.",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    const modelConfig: ModelConfig = {
      providers: [
        {
          id: "groq-acct",
          name: "Groq",
          kind: "openai-chat",
          baseUrl: "https://api.groq.com/openai/v1",
          hasCredential: true,
          viaProviderId: null,
          settings: {},
          enabled: true,
          status: "ok",
          statusDetail: null,
        },
      ],
      models: [
        {
          id: "groq-oss",
          providerId: "groq-acct",
          upstreamId: "openai/gpt-oss-120b",
          name: "GPT OSS 120B",
          type: "chat",
          enabled: true,
          contextWindow: 131_072,
          maxOutputTokens: 16_384,
          imageInput: false,
          reasoning: true,
          compat: null,
          missing: false,
        },
      ],
      roles: { bot_default: "groq-oss" },
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(customFetch);

    const runtime = await AgentRuntime.open({
      storePath: ":memory:",
      modelConfig,
      credentials,
      capabilities: [createWebToolkit({ apiKey: "tf-key", fetch: webFetch })],
      isOwnerTurn: async () => true,
      settings: { retry: { enabled: false } },
    });
    cleanup.push(() => runtime.close());

    const ref = await runtime.createConversation({
      modelId: "groq-oss",
      systemPrompt: "You are Chief.",
      capabilities: { enabled: ["web", "tools"], permissions: {} },
    });
    await runtime.submit(ref, { requestId: "bsnl-1", text: "Gather BSNL SIM 2026 requirements" });

    const final = await until(async () => {
      const state = await runtime.readChat(ref);
      const last = state.messages.at(-1);
      return !state.busy && last?.role === "assistant" ? last : undefined;
    }, "Chief to finish after recovering from tool validation error");

    expect(final.status).toBe("done");
    expect(final.text).toBe("BSNL requires Aadhaar or passport for KYC.");
    expect(requests).toHaveLength(3);

    const declaredOnFirst = (requests[0]!.body.tools ?? []).map((t) => t.function?.name).sort();
    expect(declaredOnFirst).toEqual(["call_tool", "codemode", "find_tools"]);
    expect(declaredOnFirst).not.toContain("web_search");

    const retryMessages = requests[1]!.body.messages;
    const retryUser = retryMessages.findLast((m) => m.role === "user");
    expect(String(retryUser?.content)).toContain('"web_search" is NOT in your direct tool list');
    expect(String(retryUser?.content)).toContain("call_tool");
    expect(String(retryUser?.content)).toContain("codemode");

    const toolResult = requests[2]!.body.messages.find((m) => m.role === "tool");
    expect(String(toolResult?.content)).toContain("BSNL SIM KYC 2026");
  });

  it("stops retrying after the bounded limit when a provider keeps rejecting undeclared tools", async () => {
    let calls = 0;
    const customFetch: typeof fetch = async () => {
      calls++;
      return jsonError(400, {
        error: {
          message:
            "Tool call validation failed: attempted to call tool 'web_search' which was not in request.tools",
          type: "invalid_request_error",
          code: "tool_use_failed",
        },
      });
    };

    const config: ModelConfig = {
      providers: [
        {
          id: "groq-acct",
          name: "Groq",
          kind: "openai-chat",
          baseUrl: "https://api.groq.com/openai/v1",
          hasCredential: true,
          viaProviderId: null,
          settings: {},
          enabled: true,
          status: "ok",
          statusDetail: null,
        },
      ],
      models: [
        {
          id: "groq-llama",
          providerId: "groq-acct",
          upstreamId: "llama-3.3-70b-versatile",
          name: "Llama 3.3 70B",
          type: "chat",
          enabled: true,
          contextWindow: 131_072,
          maxOutputTokens: 16_384,
          imageInput: false,
          reasoning: false,
          compat: null,
          missing: false,
        },
      ],
      roles: {},
    };

    const models = createModels();
    for (const provider of buildProviders(config, credentials)) models.setProvider(provider);
    const model = models.getModel("groq-acct", "llama-3.3-70b-versatile")!;
    const result = await models.completeSimple(
      model,
      { messages: [{ role: "user", content: "search the web", timestamp: 1 }] },
      { fetch: customFetch, maxRetries: 0 } as Parameters<typeof models.completeSimple>[2],
    );

    expect(calls).toBe(3);
    expect(result.stopReason).toBe("error");
    expect(result.errorMessage).toContain("attempted to call tool 'web_search'");
  });

  it("strips reasoning_content on replay to Groq across mid-thread switches and same-model turns while keeping it for DeepSeek", async () => {
    const requests: RecordedBody[] = [];
    const customFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body)) as RecordedBody["body"];
      requests.push({ url, body });
      if (url.includes("api.deepseek.com")) {
        return textSse(`deepseek-reply-${requests.length}`, {
          field: "reasoning_content",
          text: "deepseek thinking",
        });
      }
      return textSse(`groq-reply-${requests.length}`, {
        field: "reasoning_content",
        text: "groq thinking",
      });
    };

    const modelConfig: ModelConfig = {
      providers: [
        {
          id: "ds-acct",
          name: "DeepSeek",
          kind: "openai-chat",
          baseUrl: "https://api.deepseek.com",
          hasCredential: true,
          viaProviderId: null,
          settings: {},
          enabled: true,
          status: "ok",
          statusDetail: null,
        },
        {
          id: "groq-acct",
          name: "Groq",
          kind: "openai-chat",
          baseUrl: "https://api.groq.com/openai/v1",
          hasCredential: true,
          viaProviderId: null,
          settings: {},
          enabled: true,
          status: "ok",
          statusDetail: null,
        },
      ],
      models: [
        {
          id: "ds-r",
          providerId: "ds-acct",
          upstreamId: "deepseek-reasoner",
          name: "DeepSeek Reasoner",
          type: "chat",
          enabled: true,
          contextWindow: 128_000,
          maxOutputTokens: 16_384,
          imageInput: false,
          reasoning: true,
          compat: { requiresReasoningContentOnAssistantMessages: true, thinkingFormat: "deepseek" },
          missing: false,
        },
        {
          id: "groq-r",
          providerId: "groq-acct",
          upstreamId: "openai/gpt-oss-120b",
          name: "GPT OSS 120B",
          type: "chat",
          enabled: true,
          contextWindow: 131_072,
          maxOutputTokens: 16_384,
          imageInput: false,
          reasoning: true,
          compat: { requiresReasoningContentOnAssistantMessages: true },
          missing: false,
        },
      ],
      roles: { bot_default: "ds-r" },
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(customFetch);

    const runtime = await AgentRuntime.open({
      storePath: ":memory:",
      modelConfig,
      credentials,
      isOwnerTurn: async () => true,
      settings: { retry: { enabled: false } },
    });
    cleanup.push(() => runtime.close());

    const ref = await runtime.createConversation({ modelId: "ds-r", systemPrompt: "Be helpful." });
    const sendAndWait = async (requestId: string, text: string, expectedRequests: number) => {
      await runtime.submit(ref, { requestId, text });
      await until(() => requests.length >= expectedRequests && !runtime.isBusy(ref), requestId);
    };

    await sendAndWait("t1", "first turn on deepseek", 1);
    await sendAndWait("t2", "second turn on deepseek", 2);

    const dsReplayAssistants = requests[1]!.body.messages.filter((m) => m.role === "assistant");
    expect(dsReplayAssistants).toHaveLength(1);
    expect(dsReplayAssistants[0]!.reasoning_content).toBe("deepseek thinking");

    await runtime.configure(ref, { modelId: "groq-r", systemPrompt: "Be helpful." });
    await sendAndWait("t3", "switched mid-thread to groq", 3);

    const groqAfterSwitch = requests[2]!.body.messages.filter((m) => m.role === "assistant");
    expect(groqAfterSwitch).toHaveLength(2);
    for (const msg of groqAfterSwitch) {
      expect("reasoning_content" in msg).toBe(false);
      expect("reasoning" in msg).toBe(false);
      expect("reasoning_text" in msg).toBe(false);
    }

    await sendAndWait("t4", "second turn on groq replaying groq thinking", 4);
    const groqSameModelReplay = requests[3]!.body.messages.filter((m) => m.role === "assistant");
    expect(groqSameModelReplay).toHaveLength(3);
    for (const msg of groqSameModelReplay) {
      expect("reasoning_content" in msg).toBe(false);
      expect("reasoning" in msg).toBe(false);
      expect("reasoning_text" in msg).toBe(false);
    }
  });

  it("retries once with stripped reasoning_content if an unrecognized custom proxy rejects it with 400", async () => {
    const bodies: Record<string, unknown>[] = [];
    const customFetch: typeof fetch = async (_input, init) => {
      const parsed = JSON.parse(String(init?.body)) as { messages: Record<string, unknown>[] };
      bodies.push(parsed);
      if (bodies.length === 1) {
        return jsonError(400, {
          code: "bad_request",
          message:
            "messages.4' : for 'role:assistant' the following must be satisfied[('messages.4' : property 'reasoning_content' is unsupported)]",
          type: "invalid_request_error",
        });
      }
      return textSse("recovered");
    };

    const config: ModelConfig = {
      providers: [
        {
          id: "proxy",
          name: "Custom Proxy",
          kind: "openai-chat",
          baseUrl: "https://llm.custom-proxy.example/v1",
          hasCredential: true,
          viaProviderId: null,
          settings: {},
          enabled: true,
          status: "ok",
          statusDetail: null,
        },
      ],
      models: [
        {
          id: "proxy-r",
          providerId: "proxy",
          upstreamId: "custom-reasoning",
          name: "Custom Reasoning",
          type: "chat",
          enabled: true,
          contextWindow: 128_000,
          maxOutputTokens: 16_384,
          imageInput: false,
          reasoning: true,
          compat: { requiresReasoningContentOnAssistantMessages: true },
          missing: false,
        },
      ],
      roles: {},
    };

    const models = createModels();
    for (const provider of buildProviders(config, credentials)) models.setProvider(provider);
    const model = models.getModel("proxy", "custom-reasoning")!;
    const result = await models.completeSimple(
      model,
      {
        messages: [
          { role: "user", content: "hi", timestamp: 1 },
          {
            role: "assistant",
            content: [
              { type: "thinking", thinking: "plan", thinkingSignature: "reasoning_content" },
              { type: "text", text: "hello" },
            ],
            api: "openai-completions",
            provider: "proxy",
            model: "custom-reasoning",
            usage: {
              input: 1,
              output: 1,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 2,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
            stopReason: "stop",
            timestamp: 2,
          },
          { role: "user", content: "continue", timestamp: 3 },
        ],
      },
      { fetch: customFetch, maxRetries: 0 } as Parameters<typeof models.completeSimple>[2],
    );

    expect(result.stopReason).toBe("stop");
    expect(bodies).toHaveLength(2);
    const firstAssistant = (bodies[0]!.messages as Record<string, unknown>[]).find(
      (m) => m.role === "assistant",
    );
    const secondAssistant = (bodies[1]!.messages as Record<string, unknown>[]).find(
      (m) => m.role === "assistant",
    );
    expect(firstAssistant?.reasoning_content).toBe("plan");
    expect("reasoning_content" in secondAssistant!).toBe(false);
  });

  it("identifies strict gateway and non-reasoning targets in supportsAssistantReasoningFields", () => {
    const baseModel = {
      api: "openai-completions" as const,
      name: "M",
      input: ["text" as const],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 128_000,
      maxTokens: 16_384,
    };

    const cfGroq = {
      ...baseModel,
      id: "groq/openai/gpt-oss-120b",
      provider: "gw-1",
      baseUrl: "https://gateway.ai.cloudflare.com/v1/acc/gate/compat",
      reasoning: true,
    };
    expect(supportsAssistantReasoningFields(cfGroq)).toBe(false);

    const payload = {
      model: cfGroq.id,
      messages: [
        { role: "user", content: "hi" },
        { role: "assistant", content: "ok", reasoning_content: "secret", reasoning: "secret" },
      ],
    };
    const sanitized = sanitizeOpenAICompletionsPayload(cfGroq, payload) as {
      messages: Record<string, unknown>[];
    };
    expect(sanitized.messages[1]).toEqual({ role: "assistant", content: "ok" });

    const nonReasoningDeepSeek = {
      ...baseModel,
      id: "deepseek-chat",
      provider: "ds-1",
      baseUrl: "https://api.deepseek.com",
      reasoning: false,
    };
    expect(supportsAssistantReasoningFields(nonReasoningDeepSeek)).toBe(false);
  });
});
