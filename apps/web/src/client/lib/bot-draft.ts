import { DEFAULT_AUTONOMY, type Autonomy } from "../../shared/autonomy";
import type { Bot } from "../../shared/api/bots";
import type { CatalogModel } from "../../shared/api/models";

export const SYSTEM_PROMPT_MAX = 24_576;

export interface BotDraft {
  name: string;
  description: string;
  systemPrompt: string;
  modelId: string;
  skillIds: string[];
  connectionIds: string[];
  autonomy: Autonomy;
  guestIds: number[];
  browserPlace: string | null;
}

export type BotPayload = Omit<BotDraft, "skillIds" | "connectionIds"> &
  Partial<Pick<BotDraft, "skillIds" | "connectionIds">>;

export function fallbackModelId(
  defaultModelId: string | undefined,
  models: readonly Pick<CatalogModel, "id">[],
): string | undefined {
  return defaultModelId ?? models[0]?.id;
}

export function draftModelId(
  bot: Pick<Bot, "modelId"> | null | undefined,
  models: readonly Pick<CatalogModel, "id">[],
  fallback: string | undefined,
): string {
  const own = bot?.modelId ?? undefined;
  if (own && (models.length === 0 || models.some((model) => model.id === own))) return own;
  return fallback ?? own ?? "";
}

export function draftFrom(bot: Bot | null | undefined, modelId: string | undefined): BotDraft {
  return {
    name: bot?.name ?? "",
    description: bot?.description ?? "",
    systemPrompt: bot?.systemPrompt ?? "",
    modelId: modelId ?? bot?.modelId ?? "",
    skillIds: bot?.skillIds ?? [],
    connectionIds: bot?.connectionIds ?? [],
    autonomy: bot?.autonomy ?? DEFAULT_AUTONOMY,
    guestIds: bot?.guestIds ?? [],
    browserPlace: bot?.browserPlace ?? null,
  };
}

export function draftProblem(draft: BotDraft): string | undefined {
  if (!draft.name.trim()) return "A name is required";
  if (!draft.modelId) return "Add a model in Settings → Models first";
  return undefined;
}

export function canSaveDraft(draft: BotDraft): boolean {
  return draftProblem(draft) === undefined;
}

export function draftPayload(
  draft: BotDraft,
  known: { connections: boolean; skills: boolean } = { connections: true, skills: true },
): BotPayload {
  const { connectionIds, skillIds, ...rest } = draft;
  return {
    ...rest,
    name: draft.name.trim(),
    description: draft.description.trim(),
    ...(known.skills ? { skillIds } : {}),
    ...(known.connections ? { connectionIds } : {}),
  };
}

export function toggleId(ids: readonly string[], id: string, on: boolean): string[] {
  return on
    ? ids.includes(id)
      ? [...ids]
      : [...ids, id]
    : ids.filter((existing) => existing !== id);
}
