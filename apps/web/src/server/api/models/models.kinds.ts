import { PROVIDER_KINDS, type KindSpec } from "@groot/ai";
import { MODEL_PROVIDERS } from "@tiny-agents/agent";
import type { ProviderKind } from "../../../shared/api/models";

export type Kind = Exclude<ProviderKind, "faux" | "plugin">;

export const PROVIDER_SPECS: Readonly<Partial<Record<string, KindSpec>>> = {
  ...PROVIDER_KINDS,
  ...MODEL_PROVIDERS.kinds,
};

export const kindLabel = (kind: string): string => PROVIDER_SPECS[kind]?.label ?? kind;
