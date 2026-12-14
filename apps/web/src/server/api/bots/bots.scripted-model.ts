import type { Context as PiContext, ToolCall } from "@earendil-works/pi-ai";
import {
  fauxAssistantMessage,
  fauxText,
  fauxThinking,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import type { AppEnv } from "../../env";

const FAUX_MODEL = "test-model";

const FAUX_ASK: ToolCall["arguments"] = {
  questions: [
    {
      question: "Which stack should the project use?",
      options: [
        { label: "React", description: "With Vite and Tailwind" },
        { label: "Svelte" },
        { label: "Plain HTML" },
      ],
    },
    {
      question: "Which extras do you want?",
      description: "Pick as many as you like.",
      options: [{ label: "Auth" }, { label: "Dark mode" }, { label: "Tests" }],
      multiple: true,
    },
    { question: "Anything else I should know?" },
  ],
};

function fauxCodingCall(text: string): ToolCall | undefined {
  const [, command = "", rest = ""] =
    /^\/(bash|sleep|read|find|write|edit)\s+([\s\S]+)/m.exec(text) ?? [];
  const [path = "", body = ""] = rest.split(/\s+([\s\S]*)/);
  switch (command) {
    case "bash":
      return fauxToolCall("bash", { command: rest });
    case "sleep":
      return fauxToolCall("bash", {
        command: `sleep ${Number.parseFloat(rest) >= 0 ? Number.parseFloat(rest) : 1}`,
      });
    case "read":
      return fauxToolCall("read", { path: rest.trim() });
    case "find":
      return fauxToolCall("find", { query: rest.trim() });
    case "write":
      return fauxToolCall("write", { path, content: body });
    case "edit": {
      const [oldText = "", newText = ""] = body.split(" => ");
      return fauxToolCall("edit", { path, old_text: oldText, new_text: newText });
    }
    default:
      return undefined;
  }
}

const FAUX_PAGE =
  '<!doctype html><html><body style="font-family:sans-serif"><h1 id="t">Counter</h1>' +
  '<button onclick="n.textContent=++c">Add</button> <span id="n">0</span>' +
  "<p id=\"probe\"></p><script>var c=0;var p=document.getElementById('probe');" +
  "try{p.textContent='cookie:'+document.cookie+' storage:'+localStorage.length}" +
  "catch(e){p.textContent='blocked: '+e.name}</script></body></html>";

type FauxArgs = Parameters<typeof fauxToolCall>[1];

function fauxArtifactCall(
  text: string,
  earlier: string,
  tool: (name: string, args: FauxArgs) => ToolCall,
): ToolCall | undefined {
  const match = /^\/artifact\s+(html|markdown)(?:\s+v(\d+))?/.exec(text);
  if (!match) return undefined;
  const [, kind, base] = match;
  const title = kind === "html" ? "Counter page" : "Trip plan";
  const content =
    kind === "html" ? FAUX_PAGE : `# Trip plan\n\n- Pack\n- ${base ? "Take the train" : "Fly"}\n`;
  const made = [...earlier.matchAll(/Saved (art_[a-z0-9]+) v\d+ "([^"]+)"/g)].findLast(
    (m) => m[2] === title,
  );
  if (base && made) return tool("artifact_write", { id: made[1]!, content });
  return tool("artifact_write", {
    title,
    name: kind === "html" ? "counter.html" : "trip-plan.md",
    content,
  });
}

function hasDirectTool(context: PiContext, name: string): boolean {
  if ((context.tools ?? []).some((t) => t.name === name)) return true;
  const names = new Set<string>();
  for (const message of context.messages as {
    role: string;
    toolsAdded?: { name: string }[];
    toolsRemoved?: { name: string }[];
  }[]) {
    if (message.role !== "system") continue;
    for (const t of message.toolsRemoved ?? []) names.delete(t.name);
    for (const t of message.toolsAdded ?? []) names.add(t.name);
  }
  return names.has(name);
}

export async function createScriptedModels(env: AppEnv) {
  const { createModels } = await import("@earendil-works/pi-ai/models");
  const { fauxProvider } = await import("@earendil-works/pi-ai/providers/faux");

  const textOf = (message: PiContext["messages"][number]) =>
    typeof message.content === "string"
      ? message.content
      : message.content
          .filter((b) => b.type === "text")
          .map((b) => (b as { text: string }).text)
          .join("");
  const echo = (context: PiContext) => {
    const last = context.messages.at(-1);
    let text = "";
    let toolResults = 0;
    for (let i = context.messages.length - 1; i >= 0; i--) {
      const message = context.messages[i];
      if (message.role === "toolResult") toolResults++;
      if (message.role !== "user") continue;
      text = textOf(message);
      break;
    }
    const browse = /^\/browse(?:\s+(\d+))?(\s+shots)?/.exec(text);
    if (browse && toolResults < Math.min(Number(browse[1] ?? 1), 10)) {
      const call = fauxAssistantMessage(
        fauxToolCall("call_tool", {
          name: "browser_run",
          arguments: {
            code: browse[2] ? "await page.screenshot();" : "return await page.snapshot();",
          },
        }),
      );
      return { ...call, stopReason: "toolUse" as const };
    }
    const scriptRun = /^\/run-script\s+([\s\S]+)/.exec(text);
    if (scriptRun && toolResults === 0) {
      const call = fauxAssistantMessage(
        fauxToolCall("call_tool", {
          name: "browser_run",
          arguments: { code: scriptRun[1] },
        }),
      );
      return { ...call, stopReason: "toolUse" as const };
    }
    const reach = (name: string, args: FauxArgs) =>
      hasDirectTool(context, name)
        ? fauxToolCall(name, args)
        : fauxToolCall("call_tool", { name, arguments: args });
    const cataloged = (name: string, args: Record<string, string>) => ({
      ...fauxAssistantMessage(fauxToolCall("call_tool", { name, arguments: args })),
      stopReason: "toolUse" as const,
    });
    const improve = /^\/improve(?:\s+(long))?/.exec(text);
    if (improve && toolResults === 0) {
      const append = improve[1]
        ? "Self-improvement e2e: a deliberately long change so the approval " +
          "card folds it behind Read more.\n" +
          "The owner must be able to read the whole proposal before " +
          "approving it — a 60-character slice of a 700-word rewrite is " +
          "rubber-stamping.\n" +
          "This line exists only to push the payload over the fold threshold."
        : "Self-improvement e2e: append this line.";
      return cataloged("update_instructions", { append });
    }
    const newBot = /^\/newbot\s+(.+)/.exec(text);
    if (newBot && toolResults === 0) {
      return cataloged("create_bot", {
        name: newBot[1],
        description: "Made by the bot-builder e2e",
        instructions: "You help the owner with the bot-builder e2e.",
      });
    }
    if (text.startsWith("/trace")) {
      if (toolResults === 0) {
        const direct = hasDirectTool(context, "list_tasks");
        const call = fauxAssistantMessage([
          fauxThinking("The owner wants a status check. Their open tasks are the place to start."),
          fauxText("Let me look at your open tasks first."),
          direct
            ? fauxToolCall("list_tasks", { status: "todo" })
            : fauxToolCall("call_tool", { name: "list_tasks", arguments: { status: "todo" } }),
        ]);
        return { ...call, stopReason: "toolUse" as const };
      }
      return fauxAssistantMessage([
        fauxThinking("The tasks are listed. Summarize them in one line."),
        fauxText(`Here is where things stand:\n\n- **Tasks:** ${textOf(last!)}`),
      ]);
    }
    if (last?.role === "toolResult") return fauxAssistantMessage(fauxText(`Echo: ${textOf(last)}`));
    if (text.startsWith("/ask")) {
      const ask = fauxAssistantMessage(fauxToolCall("ask_owner", FAUX_ASK));
      return { ...ask, stopReason: "toolUse" as const };
    }
    const recall = /^\/recall\s+(.+)/.exec(text);
    if (recall && toolResults === 0) {
      const call = fauxAssistantMessage(reach("search_past_chats", { query: recall[1]! }));
      return { ...call, stopReason: "toolUse" as const };
    }
    const coding = toolResults === 0 ? fauxCodingCall(text) : undefined;
    if (coding) return { ...fauxAssistantMessage(coding), stopReason: "toolUse" as const };
    const code = /^\/code\s+(?:project=(\S+)\s+)?([\s\S]+)/.exec(text);
    if (code && toolResults === 0) {
      const call = fauxAssistantMessage(
        reach("code_start", { task: code[2], ...(code[1] ? { project: code[1] } : {}) }),
      );
      return { ...call, stopReason: "toolUse" as const };
    }
    const earlier = context.messages
      .filter((m) => m.role === "toolResult")
      .map(textOf)
      .join("\n");
    const artifact = fauxArtifactCall(text, earlier, reach);
    if (artifact && toolResults === 0) {
      return { ...fauxAssistantMessage(artifact), stopReason: "toolUse" as const };
    }
    return fauxAssistantMessage(fauxText(`Echo: ${text}`));
  };

  const models = createModels();
  const tokensPerSecond = Number(env.TINY_AGENTS_FAUX_TOKENS_PER_SECOND);
  const faux = fauxProvider({
    provider: "faux",
    models: [{ id: FAUX_MODEL, name: "Test Model (faux)", reasoning: true }],
    ...(Number.isFinite(tokensPerSecond) && tokensPerSecond > 0 ? { tokensPerSecond } : {}),
  });
  faux.setResponses(Array.from({ length: 1000 }, () => echo));
  models.setProvider(faux.provider);

  return models;
}
