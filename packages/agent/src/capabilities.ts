import type { Extension } from "@earendil-works/pi-durable";
import { defaultPermission } from "./wire";

export type ToolPermission = "allow" | "ask" | "off";

export interface ToolInfo {
  name: string;
  label: string;
  askLabel?: string;
  description: string;
  readOnly?: boolean;
  allowByDefault?: boolean;
  askOnly?: boolean;
  prepare?: boolean;
  unattendedOnly?: boolean;
  chatOnly?: boolean;
  vault?: boolean;
}

export const ACTION_CLASSES = ["look", "prepare", "commit", "always"] as const;
export type ActionClass = (typeof ACTION_CLASSES)[number];
export type TrustedClass = Exclude<ActionClass, "look" | "always">;

export function actionClassOf(
  tool: Pick<ToolInfo, "readOnly" | "askOnly" | "prepare" | "vault">,
): ActionClass {
  if (tool.askOnly || tool.vault) return "always";
  if (tool.readOnly) return "look";
  if (tool.prepare) return "prepare";
  return "commit";
}

export function withinTrust(actionClass: ActionClass, upTo: TrustedClass): boolean {
  if (actionClass === "always") return false;
  return ACTION_CLASSES.indexOf(actionClass) <= ACTION_CLASSES.indexOf(upTo);
}

type CapabilityKind = "toolkit" | "skills" | "connection";

export interface CapabilityInfo {
  id: string;
  kind: CapabilityKind;
  name: string;
  description: string;
  tools: ToolInfo[];
  setupHint?: string;
  auto?: boolean;
  shared?: boolean;
  cataloged?: boolean;
}

export interface Capability extends CapabilityInfo {
  extension: Extension;
}

export interface CapabilitySelection {
  enabled: string[];
  permissions: Record<string, ToolPermission>;
  autoReview?: boolean;
  trust?: TrustedClass;
  unattended?: boolean;
  budgetTokens?: number;
}

export function hiddenWhere(
  tool: ToolInfo,
  selection: { unattended?: boolean } | undefined,
): boolean {
  return selection?.unattended === true
    ? tool.chatOnly === true || tool.askOnly === true
    : tool.unattendedOnly === true;
}

export function effectivePermission(
  tool: ToolInfo,
  permissions: Record<string, ToolPermission>,
): ToolPermission {
  const chosen = permissions[tool.name] ?? defaultPermission(tool);
  return chosen === "allow" && tool.askOnly ? "ask" : chosen;
}

export function capabilityInfo(capability: Capability): CapabilityInfo {
  const { extension: _extension, ...info } = capability;
  return info;
}
