import type {
  ActOptions,
  AxAction,
  AxObservation,
  AxOutcome,
  Frame,
  GuiAction,
  GuiOutcome,
  ObserveOptions,
} from "./desktop";
import { DesktopRefusedError } from "./desktop";

export type HelperSend = (requestLine: string) => Promise<string>;

export interface DesktopHelper {
  observe(options?: ObserveOptions): Promise<AxObservation>;
  act(actions: readonly AxAction[], options?: ActOptions): Promise<AxOutcome>;
  capture(): Promise<Frame>;
  gui(frame: string, actions: readonly GuiAction[]): Promise<GuiOutcome>;
}

interface Reply {
  id?: unknown;
  result?: Record<string, unknown>;
  error?: { code?: string; message?: string; hint?: string | null };
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function parseReply(output: string, id: number): Record<string, unknown> {
  const line = output.split("\n").find((candidate) => candidate.trim().startsWith("{"));
  let reply: Reply | undefined;
  try {
    reply = objectOf(line ? JSON.parse(line) : undefined);
  } catch {
    reply = undefined;
  }
  if (!reply || reply.id !== id) {
    throw new Error("The desktop helper did not answer. Try again, or use computer_gui.");
  }
  if (reply.error) {
    const message = reply.error.message ?? "The desktop helper failed.";
    if (reply.error.code === "refused") {
      const hint = reply.error.hint;
      throw new DesktopRefusedError(
        message,
        hint === "px" || hint === "foreground" ? hint : undefined,
      );
    }
    throw new Error(message);
  }
  const result = objectOf(reply.result);
  if (!result) throw new Error("The desktop helper sent no result.");
  return result;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const count = (value: unknown): number => (typeof value === "number" ? value : 0);

function jpegOf(result: Record<string, unknown>): Buffer {
  const image = Buffer.from(text(result.jpeg), "base64");
  if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8) {
    throw new Error("The screenshot came back empty");
  }
  return image;
}

const EFFECTS = ["confirmed", "unverifiable", "suspected_noop", "refused"] as const;

export function createDesktopHelper(send: HelperSend, epoch: () => number): DesktopHelper {
  let next = 0;
  const call = async (method: string, params: Record<string, unknown>) => {
    const id = ++next;
    const request = JSON.stringify({ id, epoch: epoch(), method, params });
    return parseReply(await send(`${request}\n`), id);
  };
  return {
    async observe(options = {}) {
      const result = await call("observe", {
        ...(options.window ? { window: options.window } : {}),
        ...(options.max ? { max: options.max } : {}),
        ...(options.windowsOnly ? { windows_only: true } : {}),
      });
      return {
        text: text(result.text),
        windows: count(result.windows),
        nodes: count(result.nodes),
        truncated: result.truncated === true,
      };
    },
    async act(actions, options = {}) {
      const result = await call("act", { actions, ...(options.recipe ? { recipe: true } : {}) });
      const effect = EFFECTS.find((known) => known === result.effect) ?? "unverifiable";
      const hint = result.hint === "px" || result.hint === "foreground" ? result.hint : undefined;
      return {
        applied: count(result.applied),
        effect,
        ...(hint ? { hint } : {}),
        ...(typeof result.error === "string" ? { error: result.error } : {}),
        diff: text(result.diff),
        changes: count(result.changes),
        active: text(result.active),
        focus: text(result.focus),
        ...(Array.isArray(result.recipe) ? { recipe: JSON.stringify(result.recipe) } : {}),
        ...(typeof result.recipe_gap === "string" ? { recipeGap: result.recipe_gap } : {}),
      };
    },
    async capture() {
      const result = await call("capture", {});
      return {
        frame: text(result.frame),
        image: jpegOf(result),
        unchanged: result.unchanged === true,
      };
    },
    async gui(frame, actions) {
      const result = await call("gui", { frame, actions });
      return {
        applied: count(result.applied),
        ...(typeof result.refused === "string" ? { refused: result.refused } : {}),
      };
    },
  };
}
