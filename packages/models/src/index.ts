export { createModelCatalog, type CatalogModels, type ModelCatalog } from "./model-catalog";
export {
  EMPTY_MODEL_CONFIG,
  type CredentialResolver,
  type ModelConfig,
  type ModelRow,
  type ProviderAccount,
} from "./config";
export {
  buildProviders,
  gatewayCustomBaseUrl,
  PROVIDER_KINDS,
  type GatewayCustomProvider,
} from "./kinds";
export { testClassifierCall, testModelCall, testUnsavedModel, type TestResult } from "./test-call";
export {
  detectEndpoint,
  discoverModels,
  DiscoveryError,
  PROVIDER_TEMPLATES,
  resolveCapabilities,
  type DetectedEndpoint,
  type DiscoveredModel,
  type DiscoverInput,
  type DiscoveryGet,
  type ProviderTemplate,
} from "./discovery";
export {
  extractUndeclaredToolName,
  isUnsupportedReasoningFieldError,
  sanitizeOpenAICompletionsPayload,
  supportsAssistantReasoningFields,
  wrapOpenAICompletionsApi,
} from "./openai-compat";
export type * from "./types";
export type { Provider as ModelProvider } from "@earendil-works/pi-ai/models";
