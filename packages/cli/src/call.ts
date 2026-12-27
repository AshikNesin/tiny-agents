import type { Client } from "@modelcontextprotocol/client";
import { sleep } from "@tiny-agents/std";

const CALL_TIMEOUT_MS = 90_000;
const REPEAT_AFTER_MS = 1_000;
export const HINT_AFTER_MS = 4_000;
const PENDING = "tiny-agents/pending";
const BROWSER = "browser_run";

const NO_BROWSER =
  "This connection has no bot with a browser. In tiny-agents, open Settings → Use from other apps " +
  "and choose a bot for tiny-agents CLI.";
const APPROVAL =
  "Waiting for your approval in tiny-agents (Settings → Use from other apps). Ctrl+C stops waiting.";

export const HINT =
  "Still working. If this bot asks before it uses the browser, approve it in tiny-agents " +
  "(Settings → Use from other apps).";

export interface CallOutcome {
  text: string;
  images: Uint8Array[];
  failed: boolean;
}

export async function runInBrowser(
  client: Client,
  code: string,
  say: (line: string) => void,
): Promise<CallOutcome> {
  const { tools } = await client.listTools();
  if (!tools.some((tool) => tool.name === BROWSER)) throw new Error(NO_BROWSER);
  let said = false;
  const hint = setTimeout(() => say(HINT), HINT_AFTER_MS);
  for (;;) {
    const result = await client
      .callTool({ name: BROWSER, arguments: { code } }, { timeout: CALL_TIMEOUT_MS })
      .finally(() => clearTimeout(hint));
    const pending = result._meta?.[PENDING];
    if (pending === undefined) {
      return {
        text: result.content
          .flatMap((part) => (part.type === "text" ? [part.text] : []))
          .join("\n")
          .replace(/^Script returned: (?:done$\n?)?/m, ""),
        images: result.content.flatMap((part) =>
          part.type === "image" ? [Buffer.from(part.data, "base64")] : [],
        ),
        failed: result.isError === true,
      };
    }
    if (pending === "approval" && !said) say(APPROVAL);
    said ||= pending === "approval";
    await sleep(REPEAT_AFTER_MS);
  }
}
