import { describe, expect, it } from "vite-plus/test";
import { workerProblems } from "@tiny-agents/code/contracts";
import { createAmpWorker } from "../../../../packages/amp/src/index";

interface Sent {
  url: string;
  method: string | undefined;
  headers: Record<string, string>;
  body: unknown;
}

function setup(
  replies: Array<{ status: number; body: unknown }>,
  token: string | undefined = "tok",
) {
  const sent: Sent[] = [];
  const queue = [...replies];
  const fakeFetch: typeof fetch = async (input, init) => {
    sent.push({
      url: String(input),
      method: init?.method,
      headers: init?.headers as Record<string, string>,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    const reply = queue.shift();
    if (!reply) throw new Error("no reply queued");
    const text = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
    return new Response(text, { status: reply.status });
  };
  return { sent, worker: createAmpWorker({ token: () => token, fetch: fakeFetch }) };
}

const metadata = (agentState?: { state: string; updatedAt: string }) => ({
  status: 200,
  body: {
    id: "T-1",
    title: "Fix login",
    labels: ["tiny-agents"],
    ...(agentState ? { agentState } : {}),
    stats: { messageCount: 1, userMessageCount: 1 },
  },
});

const at = "2026-12-12T12:31:02.185Z";

describe("amp worker", () => {
  it("declares what Amp can do and passes the contract's own checks", () => {
    const { worker } = setup([]);
    expect(worker.id).toBe("amp");
    expect(worker.label).toBe("Amp");
    expect(worker.capabilities).toEqual({ cancel: false, steer: true, idempotentStart: false });
    expect(worker.cancel).toBeUndefined();
    expect(worker.binding.label).toBe("Amp project");
    expect(workerProblems(worker)).toEqual([]);
  });

  it("reports a missing token as a problem and none once it is set", () => {
    expect(setup([], "").worker.problem()).toBe(
      "Add the Amp access token in Settings, Projects, Outside workers.",
    );
    expect(setup([], "tok").worker.problem()).toBeUndefined();
  });

  it("accepts namespace/name and ids as the project and refuses other values", () => {
    const problem = setup([]).worker.binding.problem!;
    expect(problem("acme/website")).toBeUndefined();
    expect(problem("0199d0c4-7a1b-7c3e-9f00-0123456789ab")).toBeUndefined();
    expect(problem("")).toBe("Enter the Amp project, as namespace/name or its id.");
    expect(problem("https://ampcode.com/acme/website")).toBe(
      "The Amp project is namespace/name (for example acme/website) or the project's id, not a URL.",
    );
    expect(problem("website")).toBe(
      "The Amp project is namespace/name (for example acme/website) or the project's id, not a URL.",
    );
  });

  it("starts a thread in the project with the branch instructions before the brief", async () => {
    const { worker, sent } = setup([
      {
        status: 201,
        body: {
          thread: {
            id: "T-01a26a3c",
            url: "https://ampcode.com/threads/T-01a26a3c",
            model: "some/model",
            agentMode: "some/model",
          },
        },
      },
    ]);

    const started = await worker.start({
      key: "0f3A_9c",
      binding: " acme/website ",
      repo: "acme/website",
      branch: "code/fix-login",
      baseRef: "main",
      title: "Fix login",
      brief: "Make the login button work.",
      model: "some/model",
    });

    expect(started).toEqual({ ref: "T-01a26a3c", url: "https://ampcode.com/threads/T-01a26a3c" });
    expect(sent).toEqual([
      {
        url: "https://ampcode.com/api/v2/threads",
        method: "POST",
        headers: {
          authorization: "Bearer tok",
          accept: "application/json",
          "content-type": "application/json",
        },
        body: {
          message:
            "Repository: acme/website\n" +
            "Create the branch code/fix-login starting from main and do all the work on it.\n" +
            "Commit your changes there and push the branch code/fix-login to the remote.\n" +
            "Do not open a pull request: the app that sent this opens it.\n" +
            "End with a short summary of what changed and how you verified it.\n" +
            "\n" +
            "Task:\n" +
            "Make the login button work.",
          title: "Fix login",
          labels: ["tiny-agents", "key-0f3a-9c"],
          project: "acme/website",
          model: "some/model",
        },
      },
    ]);
  });

  it("leaves project and model out when they are empty", async () => {
    const { worker, sent } = setup([{ status: 201, body: { thread: { id: "T-2" } } }]);

    const started = await worker.start({
      key: "k1",
      binding: "",
      repo: "acme/website",
      branch: "b",
      baseRef: "main",
      title: "T",
      brief: "Do it.",
    });

    expect(started).toEqual({ ref: "T-2" });
    expect(Object.keys(sent[0]!.body as object)).toEqual(["message", "title", "labels"]);
  });

  it("says the Amp project is unknown, and what to set, when Amp answers Project not found", async () => {
    const { worker } = setup([{ status: 404, body: { error: "Project not found" } }]);
    await expect(
      worker.start({
        key: "k1",
        binding: "AshikNesin/tiny-agents",
        repo: "AshikNesin/tiny-agents",
        branch: "b",
        baseRef: "main",
        title: "T",
        brief: "Do it.",
      }),
    ).rejects.toThrow(
      "Amp has no project \"AshikNesin/tiny-agents\" that this token can use. In the project's settings, set Amp project to an Amp project's namespace/name or id as ampcode.com shows it, which is not always the GitHub owner/repo.",
    );
  });

  it("keeps the key label within Amp's 32 characters for the app's 32-character task keys", async () => {
    const { worker, sent } = setup([{ status: 201, body: { thread: { id: "T-3" } } }]);

    await worker.start({
      key: "87272d55a4d440a697eb404b46f1eb47",
      binding: "",
      repo: "acme/website",
      branch: "b",
      baseRef: "main",
      title: "T",
      brief: "Do it.",
    });

    expect((sent[0]!.body as { labels: string[] }).labels).toEqual([
      "tiny-agents",
      "key-87272d55a4d440a697eb404b46f1",
    ]);
  });

  it("sends a follow-up with a message id that is the same for the same key", async () => {
    const accepted = { status: 202, body: { thread: { id: "T-1" }, messageID: "M-x" } };
    const { worker, sent } = setup([accepted, accepted, accepted]);

    await worker.send("T-1", "Reply with the word again.", { key: "check-0001-1", steer: false });
    await worker.send("T-1", "Reply with the word again.", { key: "check-0001-1", steer: true });
    await worker.send("T-1", "Another.", { key: "check-0001-2", steer: false });

    expect(sent[0]).toEqual({
      url: "https://ampcode.com/api/v2/threads/T-1/messages",
      method: "POST",
      headers: {
        authorization: "Bearer tok",
        accept: "application/json",
        "content-type": "application/json",
      },
      body: {
        message: "Reply with the word again.",
        messageID: "M-B7XnSKdVGH8z0pWt4GUxGy",
        steer: false,
      },
    });
    expect(sent[1]!.body).toEqual({
      message: "Reply with the word again.",
      messageID: "M-B7XnSKdVGH8z0pWt4GUxGy",
      steer: true,
    });
    const other = (sent[2]!.body as { messageID: string }).messageID;
    expect(other).toMatch(/^M-[0-9A-Za-z]{22}$/);
    expect(other).not.toBe("M-B7XnSKdVGH8z0pWt4GUxGy");
  });

  it("maps each Amp state to a worker state", async () => {
    const { worker, sent } = setup([
      metadata({ state: "working", updatedAt: at }),
      metadata({ state: "idle", updatedAt: at }),
      metadata({ state: "awaiting_approval", updatedAt: at }),
      metadata({ state: "error", updatedAt: at }),
      metadata(),
    ]);

    expect(await worker.status("T-1")).toEqual({ state: "running" });
    expect(await worker.status("T-1")).toEqual({ state: "idle" });
    expect(await worker.status("T-1")).toEqual({
      state: "needs_input",
      note: "Amp is waiting for an approval. Open the thread to answer it.",
    });
    expect(await worker.status("T-1")).toEqual({
      state: "failed",
      note: "Amp stopped with an error. Open the thread to see it.",
    });
    expect(await worker.status("T-1")).toEqual({ state: "queued" });
    expect(sent[0]).toEqual({
      url: "https://ampcode.com/api/v2/threads/T-1/metadata",
      method: "GET",
      headers: { authorization: "Bearer tok", accept: "application/json" },
      body: undefined,
    });
  });

  it("refuses a state it does not know instead of guessing", async () => {
    const { worker } = setup([metadata({ state: "paused", updatedAt: at })]);
    await expect(worker.status("T-1")).rejects.toThrow(
      "Amp reported a thread state this app does not know: paused.",
    );
  });

  it("takes the summary from the text blocks of the last assistant message", async () => {
    const { worker, sent } = setup([
      {
        status: 200,
        body: {
          messages: [
            {
              messageID: "M-035DOzxS0L7T94kOkRUJYt",
              messageVersion: 0,
              role: "user",
              content: [{ text: "Fix it.", type: "text" }],
            },
            {
              messageID: "M-035DP0rSpd3ohV1MUcpRkK",
              messageVersion: 1,
              role: "assistant",
              content: [{ type: "text", text: "An earlier answer." }],
            },
            {
              messageID: "M-B7XnSKdVGH8z0pWt4GUxGy",
              role: "user",
              content: [{ text: "Again.", type: "text" }],
            },
            {
              messageID: "M-035DP11g3oD7z5qnvvkF22",
              messageVersion: 1,
              role: "assistant",
              content: [
                {
                  type: "thinking",
                  provider: "anthropic",
                  thinking: "The user wants a summary.",
                  blockState: "complete",
                },
                { type: "text", text: "Changed the login button.", blockState: "complete" },
                { type: "tool_use", id: "toolu_1", name: "Bash", input: { cmd: "pnpm test" } },
                { type: "text", text: "Verified with pnpm test." },
              ],
            },
          ],
          eventCursor: 14,
        },
      },
    ]);

    expect(await worker.result("T-1")).toEqual({
      summary: "Changed the login button.\n\nVerified with pnpm test.",
    });
    expect(sent[0]!.url).toBe("https://ampcode.com/api/v2/threads/T-1/messages");
    expect(sent[0]!.method).toBe("GET");
  });

  it("gives an empty summary when no assistant message exists", async () => {
    const { worker } = setup([
      {
        status: 200,
        body: { messages: [{ role: "user", content: [{ type: "text", text: "Hi" }] }] },
      },
    ]);
    expect(await worker.result("T-1")).toEqual({ summary: "" });
  });

  it("passes the check when Amp answers 404 for a thread that cannot exist, which needs a good token", async () => {
    const { worker, sent } = setup([{ status: 404, body: { error: "Thread not found" } }]);
    expect(await worker.check()).toBeUndefined();
    expect(sent).toEqual([
      {
        url: "https://ampcode.com/api/v2/threads/T-00000000-0000-0000-0000-000000000000/metadata",
        method: undefined,
        headers: { authorization: "Bearer tok", accept: "application/json" },
        body: undefined,
      },
    ]);
  });

  it("fails the check with Amp's message and the scopes when the token is refused", async () => {
    const { worker } = setup([
      { status: 401, body: { status: 401, message: "Invalid access token" } },
    ]);
    expect(await worker.check()).toBe(
      "Amp refused the access token: Invalid access token. Make a new one with the scopes amp.api:threads:write, amp.api:threads.meta:read, amp.api:threads.contents:read.",
    );
  });

  it("fails the check on any other answer, naming the status", async () => {
    const { worker } = setup([{ status: 503, body: "Service Unavailable" }]);
    expect(await worker.check()).toBe(
      "Amp answered 503: Service Unavailable when the token was checked.",
    );
  });

  it("fails the check when Amp cannot be reached", async () => {
    const { worker } = setup([]);
    expect(await worker.check()).toBe("Cannot reach Amp: no reply queued");
  });

  it("fails the check without calling Amp when no token is set", async () => {
    const { worker, sent } = setup([], "");
    expect(await worker.check()).toBe(
      "Add the Amp access token in Settings, Projects, Outside workers.",
    );
    expect(sent).toEqual([]);
  });

  it("names Amp, the status, Amp's message and the scopes on a 403", async () => {
    const { worker } = setup([
      {
        status: 403,
        body: { status: 403, message: "Personal access token does not permit this endpoint" },
      },
    ]);
    await expect(worker.status("T-1")).rejects.toThrow(
      "Amp answered 403: Personal access token does not permit this endpoint (GET /threads/T-1/metadata). The Amp access token may be wrong or lack a scope (amp.api:threads:write, amp.api:threads.meta:read, amp.api:threads.contents:read).",
    );
  });

  it("names the status and Amp's message on a rate limit, without the scope advice", async () => {
    const { worker } = setup([
      { status: 429, body: { status: 429, message: "Too many requests" } },
    ]);
    let message = "";
    await worker.send("T-1", "hi", { key: "k", steer: false }).catch((error: Error) => {
      message = error.message;
    });
    expect(message).toBe("Amp answered 429: Too many requests (POST /threads/T-1/messages).");
  });

  it("refuses a response whose shape is not the documented one", async () => {
    const { worker } = setup([{ status: 201, body: { thread: {} } }]);
    await expect(
      worker.start({
        key: "k",
        binding: "acme/website",
        repo: "acme/website",
        branch: "b",
        baseRef: "main",
        title: "T",
        brief: "x",
      }),
    ).rejects.toThrow("Amp answered 201 with a body this app cannot read (POST /threads).");
  });

  it("asks for the token instead of calling Amp when none is set", async () => {
    const { worker, sent } = setup([], "");
    await expect(worker.status("T-1")).rejects.toThrow(
      "Add the Amp access token in Settings, Projects, Outside workers.",
    );
    expect(sent).toEqual([]);
  });
});
