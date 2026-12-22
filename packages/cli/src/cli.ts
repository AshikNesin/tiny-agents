import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { runInBrowser } from "./call";
import { connect, login, serverOrigin } from "./connect";
import { clickScript, openScript, SHOT_SCRIPT, snapshotScript, typeScript } from "./scripts";
import type { LoginStore } from "./store";
import { errorText } from "@tiny-agents/std";

const USAGE = `tiny-agents: drive your bot's browser from a terminal

  tiny-agents login <server>            sign in, in your browser
  tiny-agents logout                    forget the sign-in on this computer
  tiny-agents whoami                    show the account you act as

  tiny-agents browser open <address>    open a page and list its controls
  tiny-agents browser snapshot [text]   show the page, or only lines with that text
  tiny-agents browser click <target>    click a control
  tiny-agents browser type <target> <text> [--enter]
                                        fill a field, then press Enter if asked
  tiny-agents browser shot [file]       save a screenshot (screenshot.jpg)
  tiny-agents browser run <script>      run a page script; - reads it from stdin

A target is a ref from a snapshot, such as e12, or the control's name.
In scripts, set TINY_AGENTS_URL and TINY_AGENTS_KEY (an API key) instead of login.`;

export interface CliIo {
  out(line: string): void;
  err(line: string): void;
  openUrl(url: string): void;
  stdin(): Promise<string>;
  env: Record<string, string | undefined>;
  store: LoginStore;
}

class UsageError extends Error {}

function needed(value: string | undefined, what: string): string {
  if (!value) throw new UsageError(`Missing ${what}.`);
  return value;
}

async function browser(words: string[], enter: boolean, io: CliIo): Promise<number> {
  const [action, first, ...rest] = words;
  const scripts: Record<string, () => string | Promise<string>> = {
    open: () => openScript(needed(first, "an address")),
    snapshot: () => snapshotScript(first),
    click: () => clickScript(needed(first, "what to click")),
    type: () => typeScript(needed(first, "the field"), needed(rest[0], "the text"), enter),
    shot: () => SHOT_SCRIPT,
    run: () => (first === "-" ? io.stdin() : needed(first, "a script")),
  };
  const script = action === undefined ? undefined : scripts[action];
  if (!script) throw new UsageError(`Unknown browser action: ${action ?? "none"}.`);
  const code = await script();
  const session = await connect(io.store, io.env);
  try {
    const outcome = await runInBrowser(session.client, code, io.err);
    if (outcome.failed) {
      io.err(outcome.text);
      return 1;
    }
    if (outcome.text && action !== "shot") io.out(outcome.text);
    const name = action === "shot" && first ? first : "screenshot.jpg";
    for (const [index, image] of outcome.images.entries()) {
      const file = index === 0 ? name : name.replace(/(\.\w+)?$/, `-${index + 1}$1`);
      await writeFile(file, image);
      io.out(`Saved ${file}`);
    }
    return 0;
  } finally {
    await session.close();
  }
}

async function whoami(io: CliIo): Promise<number> {
  const session = await connect(io.store, io.env);
  try {
    const { content } = await session.client.callTool({ name: "whoami", arguments: {} });
    for (const part of content) if (part.type === "text") io.out(part.text);
    return 0;
  } finally {
    await session.close();
  }
}

async function run(args: string[], io: CliIo): Promise<number> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { enter: { type: "boolean" }, help: { type: "boolean", short: "h" } },
  });
  const [command, ...words] = positionals;
  if (values.help || command === undefined || command === "help") {
    io.out(USAGE);
    return 0;
  }
  if (command === "browser") return browser(words, values.enter === true, io);
  if (command === "whoami") return whoami(io);
  if (command === "logout") {
    await io.store.clear();
    io.out("Signed out on this computer. Settings → MCP on the server ends its access.");
    return 0;
  }
  if (command === "login") {
    const server = serverOrigin(needed(words[0], "the server's address"));
    await login(io.store, server, (url) => {
      io.err(`Opening your browser to sign in. If it doesn't open, go to:\n${url}`);
      io.openUrl(url);
    });
    io.out(
      `Signed in to ${server}. Now choose the bot this command acts as: ${server}/settings/mcp`,
    );
    return 0;
  }
  throw new UsageError(`Unknown command: ${command}.`);
}

export async function runCli(args: string[], io: CliIo): Promise<number> {
  try {
    return await run(args, io);
  } catch (error) {
    const message = errorText(error);
    const misused = error instanceof UsageError || (error instanceof TypeError && "code" in error);
    io.err(misused ? `${message} Run tiny-agents --help.` : message);
    return misused ? 2 : 1;
  }
}
