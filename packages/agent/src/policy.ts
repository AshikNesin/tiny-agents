import type { Extension, Registry, ToolRegistration } from "@earendil-works/pi-durable";
import { defineDoc, UsageDoc, type UsageState } from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import type { ToolExecutionApi } from "@earendil-works/pi-durable";
import {
  effectivePermission,
  hiddenWhere,
  type Capability,
  type CapabilitySelection,
  type TrustedClass,
} from "./capabilities";
import {
  CALL_TOOL_NAME,
  CODEMODE_NAME,
  FIND_TOOLS_NAME,
  PI_ONLY_TOOL_NAMES,
  TOOLS_CAPABILITY,
} from "./tools-primitive";
import { CONTEXT_TRIM } from "./context-trim";
import { COMPACTION_GUARD } from "./compaction-guard";
import { PLUGIN_HOOKS } from "./agent-hooks";

const FIT_IMAGES = "fit-images";

export const PermissionsDoc = defineDoc<{
  allow: string[];
  review?: string[];
  trust?: TrustedClass;
  unattended?: boolean;
  budgetTokens?: number;
}>({
  kind: "tiny.permissions",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  initial: () => ({ allow: [] }),
  checkpointWhen: () => false,
});

export const YoloDoc = defineDoc<{
  on: boolean;
  since?: number;
  by?: number;
  upTo?: TrustedClass;
}>({
  kind: "tiny.yolo",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "initial",
  initial: () => ({ on: false }),
  checkpointWhen: () => false,
});

export interface Permissions {
  allow: string[];
  review?: string[];
  trust?: TrustedClass;
  unattended?: boolean;
  budgetTokens?: number;
}

export interface CompiledPolicy {
  extensions: Extension[];
  remove: ToolRegistration[];
  hideFromModel: ToolRegistration[];
  permissions: Permissions;
}

export type InstalledExtensions = Pick<ReturnType<Registry["snapshot"]>, "extension">;

export function compilePolicy(
  catalog: ReadonlyMap<string, Capability>,
  selection: CapabilitySelection,
  installed: InstalledExtensions,
): CompiledPolicy {
  const selected = selection.enabled
    .map((id) => catalog.get(id))
    .filter((capability): capability is Capability => capability !== undefined);
  const extensions: Extension[] = [];
  const remove: ToolRegistration[] = [];
  const hideFromModel: ToolRegistration[] = [];
  const allow: string[] = [];
  const review: string[] = [];
  const toolsEnabled = selected.some((capability) => capability.id === TOOLS_CAPABILITY);
  const fit = installed.extension(FIT_IMAGES);
  if (fit) extensions.push(fit);
  const trim = installed.extension(CONTEXT_TRIM);
  if (trim) extensions.push(trim);
  const guard = installed.extension(COMPACTION_GUARD);
  if (guard) extensions.push(guard);
  const plugins = installed.extension(PLUGIN_HOOKS);
  if (plugins) extensions.push(plugins);
  for (const capability of selected) {
    const extension = installed.extension(capability.id);
    if (extension) extensions.push(extension);
    for (const tool of capability.tools) {
      const permission = effectivePermission(tool, selection.permissions);
      const hiddenHere = hiddenWhere(tool, selection);
      const registration = extension?.tools?.find((candidate) => candidate.name === tool.name);
      if (hiddenHere || permission === "off") {
        if (registration) remove.push(registration);
        continue;
      }
      if (toolsEnabled && capability.cataloged && registration) {
        hideFromModel.push(registration);
      }
      if (permission === "allow") allow.push(tool.name);
      else if (selection.autoReview && !tool.askOnly) {
        review.push(tool.name);
      }
    }
  }
  const toolsExt = extensions.find((extension) => extension.name === TOOLS_CAPABILITY);
  if (toolsExt) {
    const removedNames = new Set(remove.map((gone) => gone.name));
    let hasCallable = false;
    const hasCataloged = hideFromModel.length > 0;
    for (const extension of extensions) {
      for (const tool of extension.tools ?? []) {
        if (removedNames.has(tool.name) || PI_ONLY_TOOL_NAMES.has(tool.name)) continue;
        if (tool.callers === undefined || tool.callers.includes("tools")) hasCallable = true;
      }
    }
    for (const tool of toolsExt.tools ?? []) {
      if (!hasCataloged && (tool.name === FIND_TOOLS_NAME || tool.name === CALL_TOOL_NAME)) {
        remove.push(tool);
      }
      if (!hasCallable && tool.name === CODEMODE_NAME) {
        remove.push(tool);
      }
    }
  }
  return {
    extensions,
    remove,
    hideFromModel,
    permissions: {
      allow,
      ...(review.length > 0 ? { review } : {}),
      ...(selection.trust && !selection.unattended ? { trust: selection.trust } : {}),
      ...(selection.unattended ? { unattended: true } : {}),
      ...(selection.budgetTokens !== undefined && selection.budgetTokens > 0
        ? { budgetTokens: selection.budgetTokens }
        : {}),
    },
  };
}

export function applyPermissions(doc: Permissions, permissions: Permissions): void {
  doc.allow = permissions.allow;
  if (permissions.review) doc.review = permissions.review;
  else delete doc.review;
  if (permissions.trust) doc.trust = permissions.trust;
  else delete doc.trust;
  if (permissions.unattended) doc.unattended = true;
  else delete doc.unattended;
  if (permissions.budgetTokens !== undefined) doc.budgetTokens = permissions.budgetTokens;
  else delete doc.budgetTokens;
}

export function usedTokens(usage: Readonly<UsageState> | undefined): number {
  if (!usage) return 0;
  let total = 0;
  for (const bucket of [usage.models, usage.tools]) {
    for (const entry of Object.values(bucket ?? {})) {
      const tokens = (entry as { totalTokens?: unknown }).totalTokens;
      if (typeof tokens === "number" && Number.isFinite(tokens)) total += tokens;
    }
  }
  return total;
}

export async function tokenBudget(
  api: ToolExecutionApi,
  context: Context,
): Promise<{ budget: number; used: number } | undefined> {
  const permissions = await api.snapshot(PermissionsDoc, api.conversationId, context);
  const budget = permissions?.budgetTokens;
  if (budget === undefined || budget <= 0) return undefined;
  let usage: UsageState | undefined;
  try {
    usage = await api.snapshot(UsageDoc, api.conversationId, context);
  } catch {
    usage = undefined;
  }
  return { budget, used: usedTokens(usage) };
}

export async function isUnattendedConversation(
  api: ToolExecutionApi,
  context: Context,
): Promise<boolean> {
  const permissions = await api.snapshot(PermissionsDoc, api.conversationId, context);
  return permissions?.unattended === true;
}

export async function mustAsk(
  name: string,
  api: ToolExecutionApi,
  context: Context,
): Promise<boolean> {
  const permissions = await api.snapshot(PermissionsDoc, api.conversationId, context);
  return permissions?.allow.includes(name) !== true;
}

export async function yoloOf(
  api: ToolExecutionApi,
  context: Context,
): Promise<{ on: boolean; by?: number; upTo?: TrustedClass }> {
  const yolo = await api.snapshot(YoloDoc, api.conversationId, context);
  return yolo?.on === true
    ? {
        on: true,
        ...(yolo.by !== undefined ? { by: yolo.by } : {}),
        ...(yolo.upTo !== undefined ? { upTo: yolo.upTo } : {}),
      }
    : { on: false };
}

export async function chatTrust(
  api: ToolExecutionApi,
  context: Context,
): Promise<TrustedClass | undefined> {
  const permissions = await api.snapshot(PermissionsDoc, api.conversationId, context);
  return permissions?.unattended === true ? undefined : permissions?.trust;
}

export interface GateUserMessage {
  text: string;
  peer: boolean;
  author?: number;
}

export function fromOwner(message: GateUserMessage, by: number | undefined): boolean {
  if (message.peer) return false;
  return message.author === undefined || message.author === by;
}

export function ownerTurn(
  newestFirst: readonly GateUserMessage[],
  by: number | undefined,
): boolean {
  const last = newestFirst[0];
  return last !== undefined && fromOwner(last, by);
}

export async function mayAutoReview(
  name: string,
  api: ToolExecutionApi,
  context: Context,
): Promise<boolean> {
  const permissions = await api.snapshot(PermissionsDoc, api.conversationId, context);
  return permissions?.review?.includes(name) === true;
}
