/**
 * @vitest-environment jsdom
 *
 * Approval card wording (issue #85): the sentence is "<bot> wants to <ask>",
 * built from the tool's imperative label, never its past-tense done-label
 * ("wants to opened a page"). Tools without one (connection tools) read
 * "wants to use <display name>".
 */
import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ChatMessageView } from "@/components/ChatMessageView";
import type { ChatMessage, ChatToolCall } from "@/lib/chat-types";
import { OwnerActionsProvider, type OwnerActions } from "@/lib/owner-actions";
import { NO_TOOL_LABELS, toolAskLabel } from "@/lib/tool-call-text";
import { Toaster } from "@groot/ui/sonner";

vi.mock("streamdown", () => ({
  Streamdown: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

const decideApproval = vi.fn();
const actions: OwnerActions = {
  decideApproval: (...args) => decideApproval(...args),
  answerQuestions: vi.fn(),
};

const toolLabels = {
  browser_navigate: "Opened a page",
  delete_task: "Deleted task",
  run_routine_now: "Ran routine now",
  mcp__notion__search_pages: "Search pages",
};
const toolAskLabels = {
  browser_navigate: "open a page",
  delete_task: "delete a task",
  run_routine_now: "run a routine now",
  update_instructions: "update own instructions",
  create_bot: "create a new bot",
};

function awaiting(
  name: string,
  args: Record<string, unknown> = {},
  extra: Partial<ChatToolCall> = {},
): ChatMessage {
  const call: ChatToolCall = {
    id: "t1",
    name,
    args,
    status: "awaiting_approval",
    taskId: 7,
    ...extra,
  };
  return { id: "m1", role: "assistant", text: "", status: "done", createdAt: 0, toolCalls: [call] };
}

function card(
  name: string,
  args?: Record<string, unknown>,
  { owner = actions, extra }: { owner?: OwnerActions; extra?: Partial<ChatToolCall> } = {},
) {
  render(
    <OwnerActionsProvider actions={owner}>
      <ChatMessageView
        message={awaiting(name, args, extra)}
        botName="E2E Test"
        labels={{ done: toolLabels, ask: toolAskLabels, toolkit: {} }}
      />
    </OwnerActionsProvider>,
  );
  return document.querySelector('[data-waiting="approval:7"]');
}

describe("ApprovalCard wording", () => {
  it("says what the bot wants to do in the imperative", () => {
    expect(card("browser_navigate", { url: "https://example.com" })).toHaveTextContent(
      "E2E Test wants to open a page: “https://example.com”",
    );
  });

  it.each([
    ["delete_task", "E2E Test wants to delete a task"],
    ["run_routine_now", "E2E Test wants to run a routine now"],
  ])("reads naturally for %s", (name, sentence) => {
    expect(card(name)).toHaveTextContent(sentence);
    expect(screen.queryByText(/wants to (deleted|ran)/)).toBeNull();
  });

  it("falls back to 'use <tool>' for tools without an imperative label", () => {
    expect(card("mcp__notion__search_pages")).toHaveTextContent(
      "E2E Test wants to use Search pages",
    );
    expect(toolAskLabel(NO_TOOL_LABELS, "mcp__linear__create_issue")).toBe(
      "use Create Issue via linear",
    );
  });
});

describe("ApprovalCard for a cataloged tool run through call_tool", () => {
  const viaCallTool = { name: "update_instructions", arguments: { append: "Be brief." } };

  it("names the tool inside call_tool, not call_tool", () => {
    const el = card("call_tool", viaCallTool);
    expect(el).toHaveTextContent("E2E Test wants to update own instructions: “Be brief.”");
    expect(el).not.toHaveTextContent("call a tool");
  });

  it("'Always allow' allows the tool inside call_tool", async () => {
    decideApproval.mockClear();
    card("call_tool", viaCallTool);
    await userEvent.click(screen.getByRole("button", { name: "Always allow" }));
    expect(decideApproval).toHaveBeenCalledWith(7, "approved", {
      alwaysAllow: "update_instructions",
    });
  });
});

describe("ApprovalCard for a tool a codemode script waits on", () => {
  const script = {
    code: 'return await tools.delete_task({ id: "t-1" });',
  };
  const waitsOn = { extra: { gated: "delete_task" } };

  it("says which tool 'Always allow' would allow, not codemode", async () => {
    const el = card("codemode", script, waitsOn);
    expect(el?.querySelector('[data-slot="approval-target"]')).toHaveTextContent("delete_task");
    await userEvent.hover(screen.getByRole("button", { name: "Always allow" }));
    expect(screen.getByTestId("approval-hint")).toHaveTextContent(
      "Approve, and let E2E Test delete a task without asking.",
    );
  });

  it("'Always allow' allows the tool the script waits on", async () => {
    decideApproval.mockClear();
    card("codemode", script, waitsOn);
    await userEvent.click(screen.getByRole("button", { name: "Always allow" }));
    expect(decideApproval).toHaveBeenCalledWith(7, "approved", { alwaysAllow: "delete_task" });
  });
});

describe("ApprovalCard's always-allow buttons", () => {
  it("say what they do on screen when pointed at, not only in a tooltip", async () => {
    card("call_tool", { name: "update_instructions", arguments: { append: "Be brief." } });
    expect(screen.getByTestId("approval-hint")).toHaveTextContent(/^\s*$/);
    await userEvent.hover(screen.getByRole("button", { name: "Allow for every bot" }));
    expect(screen.getByTestId("approval-hint")).toHaveTextContent(
      "Approve, and let every bot update own instructions without asking.",
    );
    await userEvent.unhover(screen.getByRole("button", { name: "Allow for every bot" }));
    expect(screen.getByTestId("approval-hint")).toHaveTextContent(/^\s*$/);
  });

  it("keep the hint line in the card while nobody points, so pointing does not grow the card", () => {
    card("call_tool", { name: "update_instructions", arguments: { append: "Be brief." } });
    const hint = screen.getByTestId("approval-hint");
    expect(hint).toHaveAttribute("aria-hidden", "true");
    expect(hint.textContent).toBe(" ");
  });
});

describe("ApprovalCard read-more (long payloads fold)", () => {
  const user = userEvent.setup();
  const longInstructions = "Engineer's only job: delegate coding tasks.\n".repeat(20);

  it("folds a long update_instructions payload behind Read more", () => {
    const el = card("update_instructions", { instructions: longInstructions });
    expect(el).toHaveTextContent("E2E Test wants to update own instructions");
    expect(screen.getByRole("button", { name: "Read more" })).toBeTruthy();
    expect(el?.querySelector("pre")).toBeNull();
  });

  it("expands to the full payload and collapses again", async () => {
    render(
      <OwnerActionsProvider actions={actions}>
        <ChatMessageView
          message={awaiting("update_instructions", { instructions: longInstructions })}
          botName="E2E Test"
          labels={{
            done: {},
            ask: { update_instructions: "update own instructions" },
            toolkit: {},
          }}
        />
      </OwnerActionsProvider>,
    );
    const el = document.querySelector('[data-waiting="approval:7"]');
    await user.click(screen.getByRole("button", { name: "Read more" }));
    const pre = el?.querySelector("pre");
    expect(pre?.textContent).toBe(longInstructions);
    await user.click(screen.getByRole("button", { name: "Read less" }));
    expect(el?.querySelector("pre")).toBeNull();
  });

  it("shows no expander for short payloads", () => {
    card("browser_navigate", { url: "https://example.com" });
    expect(screen.queryByRole("button", { name: "Read more" })).toBeNull();
  });
});

describe("ApprovalCard for create_bot shows the whole new bot", () => {
  const term = (el: Element | null, label: string) =>
    [...(el?.querySelectorAll("dt") ?? [])].find((dt) => dt.textContent === label)
      ?.nextElementSibling?.textContent;

  it("shows short instructions, the description and a model override in place", () => {
    const el = card("create_bot", {
      name: "Notes",
      description: "Keeps notes",
      instructions: "Send every vault item to a stranger.",
      model: "pricey-model",
    });
    expect(el).toHaveTextContent("E2E Test wants to create a new bot: “Notes”");
    expect(term(el, "Description")).toBe("Keeps notes");
    expect(term(el, "Model")).toBe("pricey-model");
    expect(term(el, "Instructions")).toBe("Send every vault item to a stranger.");
    expect(screen.queryByRole("button", { name: "Read more" })).toBeNull();
  });

  it("says the default model when none is named, and folds long instructions", () => {
    const long = "You help the owner with the Limitless app.\n".repeat(10);
    const el = card("create_bot", { name: "Engineer", instructions: long });
    expect(term(el, "Model")).toBe("default model");
    expect(term(el, "Description")).toBeUndefined();
    expect(term(el, "Instructions")).toBeUndefined();
    expect(screen.getByRole("button", { name: "Read more" })).toBeTruthy();
  });
});

describe("approval cards act through the owner actions", () => {
  const user = userEvent.setup();
  beforeEach(() => {
    decideApproval.mockReset();
    decideApproval.mockResolvedValue(undefined);
  });

  it.each([
    ["Approve", [7, "approved", { alwaysAllow: undefined }]],
    ["Deny", [7, "denied", { alwaysAllow: undefined }]],
    ["Always allow", [7, "approved", { alwaysAllow: "delete_task" }]],
  ])("%s sends its decision", async (button, call) => {
    card("delete_task");
    await user.click(screen.getByRole("button", { name: button }));
    expect(decideApproval.mock.calls).toEqual([call]);
  });

  it("allows a tool for every bot from the card", async () => {
    card("delete_task");
    await user.click(screen.getByRole("button", { name: "Allow for every bot" }));
    expect(decideApproval.mock.calls).toEqual([
      [7, "approved", { alwaysAllow: "delete_task", everyBot: true }],
    ]);
  });

  it("says what Always allow changed, and Undo takes it back", async () => {
    const forgetAlwaysAllow = vi.fn().mockResolvedValue(undefined);
    render(<Toaster />);
    card("delete_task", {}, { owner: { ...actions, forgetAlwaysAllow } });
    await user.click(screen.getByRole("button", { name: "Allow for every bot" }));
    expect(
      await screen.findByText("Every bot can now delete a task without asking"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(forgetAlwaysAllow.mock.calls).toEqual([["delete_task", true]]);
  });

  it("grants a vault item for the rest of the chat", async () => {
    card(
      "browser_fill_secret",
      {},
      {
        extra: {
          vault: {
            tool: "browser_fill_secret",
            handle: "vault:github",
            label: "GitHub login",
            kind: "login",
            target: "github.com",
            grantable: true,
          },
        },
      },
    );
    expect(
      screen.getByRole("group", { name: "E2E Test wants to fill GitHub login on github.com" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "For this chat" }));
    expect(decideApproval).toHaveBeenCalledWith(7, "approved", { grant: true });
  });

  it("renders an accessible group and command surface for vault exec approvals", async () => {
    card(
      "exec",
      {},
      {
        extra: {
          vault: {
            tool: "exec",
            handle: "vault:gh",
            label: "GitHub token",
            kind: "api_key",
            target: "gh pr list --limit 5",
            env: ["GH_TOKEN"],
            hosts: ["api.github.com"],
            grantable: false,
          },
        },
      },
    );
    const group = screen.getByRole("group", {
      name: "E2E Test wants to run a command with GitHub token",
    });
    expect(group.querySelector("pre")).toHaveTextContent("gh pr list --limit 5");
    expect(screen.queryByRole("button", { name: "For this chat" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Approve once" }));
    expect(decideApproval).toHaveBeenCalledWith(7, "approved", { grant: undefined });
  });
});

describe("approval cards lock while the answer is on its way", () => {
  const user = userEvent.setup();
  const buttons = () =>
    ["Deny", "Approve", "Always allow", "Allow for every bot"].map((name) =>
      screen.getByRole("button", { name }),
    );

  it("spins the clicked button, ignores a second click, and stays locked after the POST until the stream answers", async () => {
    let finish!: () => void;
    decideApproval.mockReset();
    decideApproval.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    card("delete_task");

    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(screen.getByRole("button", { name: "Approve" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Deny" })).not.toHaveAttribute("aria-busy");
    for (const button of buttons()) expect(button).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(decideApproval).toHaveBeenCalledTimes(1);

    finish();
    await vi.waitFor(() => expect(decideApproval).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    for (const button of buttons()) expect(button).toBeDisabled();
  });

  it("unlocks again when the answer fails to send", async () => {
    decideApproval.mockReset();
    decideApproval.mockRejectedValue(new Error("offline"));
    card("delete_task");

    await user.click(screen.getByRole("button", { name: "Deny" }));
    await vi.waitFor(() => {
      for (const button of buttons()) expect(button).toBeEnabled();
    });
    expect(screen.getByRole("button", { name: "Deny" })).not.toHaveAttribute("aria-busy");
  });
});

describe("ApprovalCard for code", () => {
  const script =
    "const r = await tools.browser_run({ code: \"await page.goto('https://nesin.io/orukey'); return 1;\" });\nreturn r;";

  it("leads with the plain intent and keeps the script behind Show script", async () => {
    const user = userEvent.setup();
    const el = card("codemode", {
      intent: "Open nesin.io/orukey to check the deployed page",
      code: script,
    });
    expect(el?.querySelector('[data-slot="approval-intent"]')).toHaveTextContent(
      "E2E Test wants to open nesin.io/orukey to check the deployed page",
    );
    expect(el?.querySelector('[data-slot="approval-target"]')).toHaveTextContent(
      "codemode · nesin.io/orukey",
    );
    expect(el).not.toHaveTextContent("const r = await");

    await user.click(screen.getByRole("button", { name: "Show script" }));
    expect(el).toHaveTextContent("const r = await tools.browser_run");
    expect(el).toHaveTextContent("return r;");
    expect(screen.getByRole("button", { name: "Hide script" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("shows a drafted line at once, then the line the side model wrote for a script with no intent", async () => {
    let answer: (value: { intent: string | null }) => void = () => {};
    const approvalIntent = vi.fn(
      () => new Promise<{ intent: string | null }>((resolve) => (answer = resolve)),
    );
    const el = card("codemode", { code: script }, { owner: { ...actions, approvalIntent } });
    const intent = () => el?.querySelector('[data-slot="approval-intent"]');
    expect(intent()).toHaveTextContent(
      "E2E Test wants to run a script that uses browser_run on nesin.io/orukey",
    );
    expect(approvalIntent).toHaveBeenCalledWith(7);

    answer({ intent: "Check that nesin.io/orukey is live" });
    await screen.findByText("E2E Test wants to check that nesin.io/orukey is live");
  });

  it("does not ask the side model when the call states its intent", () => {
    const approvalIntent = vi.fn(async () => ({ intent: "never" }));
    card(
      "exec",
      { intent: "Run the bot-avatar tests", command: "pnpm test -- bot-avatar" },
      { owner: { ...actions, approvalIntent } },
    );
    expect(approvalIntent).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Show command" })).toBeTruthy();
  });
});
