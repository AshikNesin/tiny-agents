import type { Account, ModelRole, ProviderKind } from "../../../../shared/api/models";

export const KIND_LABEL: Record<ProviderKind, string> = {
  anthropic: "Anthropic",
  "openai-chat": "OpenAI Chat",
  "openai-responses": "OpenAI Responses",
  gemini: "Gemini",
  "cloudflare-ai-gateway": "Cloudflare AI Gateway",
  "tiny-ai-gateway": "tiny-ai-gateway",
  plugin: "Plugin",
  faux: "Faux",
};

export const KINDS: Exclude<ProviderKind, "faux" | "plugin">[] = [
  "anthropic",
  "openai-chat",
  "openai-responses",
  "gemini",
  "cloudflare-ai-gateway",
  "tiny-ai-gateway",
];

type StatusTone = "success" | "warning" | "destructive" | "muted";

export function accountStatus(account: Account): { tone: StatusTone; label: string } {
  if (!account.enabled) return { tone: "muted", label: "Disabled" };
  switch (account.status) {
    case "ok":
      return { tone: "success", label: "Connected" };
    case "key_rejected":
      return { tone: "destructive", label: "Key rejected" };
    case "unreachable":
      return { tone: "destructive", label: "Unreachable" };
    case "locked":
      return { tone: "warning", label: "Locked: re-enter key" };
    default:
      return { tone: "muted", label: "Not checked" };
  }
}

export const ROLE_LABEL: Record<ModelRole, { title: string; description: string }> = {
  bot_default: {
    title: "New bots",
    description: "Pre-selected in New bot, and used by bots without a model.",
  },
  memory_capture: {
    title: "Memory capture",
    description: "Picks what to remember from chats. If none is set, each bot uses its own model.",
  },
  chat_title: {
    title: "Past chat titles",
    description: "Names past chats. If none is set, each bot uses its own model.",
  },
  vision: {
    title: "Image transcription",
    description:
      "Describes images for bots whose model can't see them. If none is set, the first model that can.",
  },
  classifier: {
    title: "Auto-review",
    description:
      "Checks risky steps and approves safe ones. If none is set, uses a configured chat model.",
  },
  self_heal: {
    title: "Self-heal",
    description:
      "Sorts the app's own errors. A small model is enough. If none is set, New bots' model.",
  },
};

export const ROLES = Object.keys(ROLE_LABEL) as ModelRole[];
