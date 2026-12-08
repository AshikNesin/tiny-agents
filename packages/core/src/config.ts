import { env, type Env } from "./env";
import type { LogLevel } from "./logger";

export interface RateLimitWindow {
  windowMs: number;
  max: number;
}

export interface AppConfig {
  app: { name: string; port: number };
  cors: { origins: string[] };
  trustedProxies: string[];
  auth: {
    jwtExpiresIn: string;

    passwordIterations: number;
  };
  jobs: {
    enabled: boolean;
    pollIntervalSeconds: number;
    batchSize: number;
    retryLimit: number;
    retryDelaySeconds: number;
    activeTimeoutSeconds: number;
    keepCompletedDays: number;
    runInline: boolean;
  };
  logging: { level: LogLevel };
  mcp: {
    path: string;
    legacyClients: boolean;
    allowedOrigins: string[];
    dynamicClientRegistration: boolean;
    clientIdMetadataDocuments: boolean;
    accessTokenTtlSeconds: number;
    refreshTokenTtlSeconds: number;
  };
  passkey: { rpName: string; rpId: string; origin: string };
  rateLimits: {
    auth: RateLimitWindow;
    admin: RateLimitWindow;
    storage: RateLimitWindow;
    upload: RateLimitWindow;
    adminKey: RateLimitWindow;
    oauth: RateLimitWindow;
  };
  sentry: { dsn: string; release?: string };
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

export type ConfigOverrides = DeepPartial<AppConfig> | ((env: Env) => DeepPartial<AppConfig>);

export function defaultConfig(e: Env): AppConfig {
  const isTest = e.NODE_ENV === "test";
  const isProduction = e.NODE_ENV === "production";
  const fifteenMinutes = 15 * 60 * 1000;
  return {
    app: { name: "Groot", port: e.PORT },
    cors: {
      origins: e.CORS_ALLOWED_ORIGINS.split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    },
    trustedProxies: e.TRUSTED_PROXIES,
    auth: { jwtExpiresIn: "30d", passwordIterations: isTest ? 2_000 : 600_000 },
    jobs: {
      enabled: !isTest,
      pollIntervalSeconds: 5,
      batchSize: 10,
      retryLimit: 3,
      retryDelaySeconds: 60,
      activeTimeoutSeconds: 300,
      keepCompletedDays: 7,
      runInline: true,
    },
    logging: { level: e.LOG_LEVEL ?? (isTest ? "silent" : isProduction ? "info" : "debug") },
    mcp: {
      path: "/mcp",
      legacyClients: true,
      allowedOrigins: [],
      dynamicClientRegistration: true,
      clientIdMetadataDocuments: true,
      accessTokenTtlSeconds: 60 * 60,
      refreshTokenTtlSeconds: 30 * 24 * 60 * 60,
    },
    passkey: { rpName: e.RP_NAME, rpId: e.RP_ID, origin: e.ORIGIN },
    rateLimits: {
      auth: { windowMs: fifteenMinutes, max: 20 },
      admin: { windowMs: fifteenMinutes, max: 10 },
      storage: { windowMs: fifteenMinutes, max: 100 },
      upload: { windowMs: fifteenMinutes, max: 50 },
      adminKey: { windowMs: fifteenMinutes, max: 10 },
      oauth: { windowMs: fifteenMinutes, max: 60 },
    },
    sentry: { dsn: e.SENTRY_DSN ?? "", release: e.SENTRY_RELEASE },
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepMerge<T>(base: T, overrides: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(overrides)) return base;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? deepMerge(out[key], value) : value;
  }
  return out as T;
}

export function defineConfig(overrides: ConfigOverrides): ConfigOverrides {
  return overrides;
}

export function buildConfig(e: Env, overrides?: ConfigOverrides): AppConfig {
  const resolved = typeof overrides === "function" ? overrides(e) : overrides;
  return deepMerge(defaultConfig(e), resolved ?? {});
}

export let config: AppConfig = buildConfig(env);

export function setConfig(overrides?: ConfigOverrides): AppConfig {
  config = buildConfig(env, overrides);
  return config;
}
