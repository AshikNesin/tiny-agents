import type { BuiltinProviderKind, CatalogModel, ProviderSummary, TestResult } from "@groot/ai";
import type { DiscoveredModel, ProviderTemplate } from "@groot/ai/discovery";
import type { Jsonified } from "../json";
import type { Deleted } from "./common";
import { endpoint } from "./endpoint";
import type { VaultBackendName } from "./vault";

export type { CatalogModel, DiscoveredModel, ProviderSummary, ProviderTemplate };

export type ProviderKind = BuiltinProviderKind | "plugin";

export interface ModelsResponse {
  models: CatalogModel[];
  defaultModelId: string | null;
  canAnswer: boolean;
  providers: ProviderSummary[];
}

export type ModelRole =
  | "bot_default"
  | "memory_capture"
  | "chat_title"
  | "vision"
  | "classifier"
  | "self_heal";

export interface Overrides {
  contextWindow?: number;
  maxOutputTokens?: number;
  imageInput?: boolean;
  reasoning?: boolean;
}

export interface AccountModel {
  id: string;
  upstreamId: string;
  name: string;
  type: "chat" | "classifier";
  source: "discovered" | "manual";
  enabled: boolean;
  contextWindow: number;
  maxOutputTokens: number;
  imageInput: boolean;
  reasoning: boolean;
  overrides: Overrides;
  compat: Record<string, unknown> | null;
  missing: boolean;
  usedBy: number;
}

export interface AccountData {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string | null;
  viaProviderId: string | null;
  settings: Record<string, unknown>;
  discovery: AccountDiscovery;
  allowPrivateNetwork: boolean;
  enabled: boolean;
  status: "ok" | "unchecked" | "key_rejected" | "unreachable" | "locked";
  statusDetail: string | null;
  checkedAt: Date | null;
  version: number;
  credential: { hint: string | null; backend: VaultBackendName } | null;
  models: AccountModel[];
}

export type Account = Jsonified<AccountData>;

export interface AccountListData {
  accounts: AccountData[];
  templates: readonly ProviderTemplate[];
}

export type AccountList = Jsonified<AccountListData>;

type AccountDiscovery = "auto" | "follow" | "manual";

export interface DiscoveredModels {
  models: DiscoveredModel[];
  kind?: ModelEndpoint["kind"];
  baseUrl?: string;
}

export interface TailnetGatewayData {
  gateway: { baseUrl: string; keyless: boolean } | null;
}

export interface AccountRefreshData {
  account: AccountData;
  available: DiscoveredModel[];
}

export type AccountRefresh = Jsonified<AccountRefreshData>;

export type ModelTestResult = TestResult;

export type Roles = Record<ModelRole, { modelId: string | null; fallback: boolean }>;

export interface RolesResponse {
  roles: Roles;
}

export interface ModelEndpoint {
  kind: Exclude<ProviderKind, "faux" | "plugin">;
  baseUrl?: string | null;
  apiKey?: string;
  settings?: {
    accountId?: string;
    gatewayId?: string;
    upstream?: string;
    basePath?: string;
    customProviders?: { slug: string; basePath?: string }[];
  };
  allowPrivateNetwork?: boolean;
  viaProviderId?: string | null;
}

export interface ModelAddBody {
  upstreamId: string;
  name?: string;
  overrides?: Overrides;
  compat?: Record<string, unknown> | null;
}

export type DetectableEndpoint = Omit<ModelEndpoint, "kind"> & {
  kind: ModelEndpoint["kind"] | "auto";
};

export type AccountCreateBody = DetectableEndpoint & {
  name?: string;
  discovery?: AccountDiscovery;
  models?: string[];
  model?: ModelAddBody;
};

export interface AccountPatchBody {
  name?: string;
  enabled?: boolean;
}

export type AccountConnectionBody = Omit<ModelEndpoint, "kind" | "viaProviderId">;

export interface ModelPatchBody {
  name?: string;
  enabled?: boolean;
  overrides?: Overrides;
  compat?: Record<string, unknown> | null;
}

export type ModelTestBody =
  | { modelId: string }
  | (ModelEndpoint & { upstreamId: string; image?: boolean });

export type RolesBody = Partial<Record<ModelRole, string | null>>;

export interface MoveToQuery {
  moveTo?: string;
}

export const modelEndpoints = {
  accounts: endpoint<AccountList>()("get", "/models/providers"),
  tailnetGateway: endpoint<TailnetGatewayData>()("get", "/models/tailnet-gateway"),
  discover: endpoint<DiscoveredModels, DetectableEndpoint>()("post", "/models/discover"),
  create: endpoint<Account, AccountCreateBody>()("post", "/models/providers"),
  patch: endpoint<Account, AccountPatchBody>()("patch", "/models/providers/:id"),
  updateConnection: endpoint<Account, AccountConnectionBody>()(
    "put",
    "/models/providers/:id/connection",
  ),
  available: endpoint<DiscoveredModels>()("get", "/models/providers/:id/available"),
  refresh: endpoint<AccountRefresh>()("post", "/models/providers/:id/refresh"),
  remove: endpoint<Deleted, undefined, MoveToQuery>()("delete", "/models/providers/:id"),
  addModel: endpoint<AccountModel, ModelAddBody>()("post", "/models/providers/:id/models"),
  test: endpoint<ModelTestResult, ModelTestBody>()("post", "/models/test"),
  roles: endpoint<RolesResponse>()("get", "/models/roles"),
  setRoles: endpoint<RolesResponse, RolesBody>()("put", "/models/roles"),
  patchModel: endpoint<AccountModel, ModelPatchBody>()("patch", "/models/:id"),
  removeModel: endpoint<Deleted, undefined, MoveToQuery>()("delete", "/models/:id"),
};
