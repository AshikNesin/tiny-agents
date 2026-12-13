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
  unattendedOnly?: boolean;
  chatOnly?: boolean;
  vault?: boolean;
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
