import { globSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import { OUT_OF_SCOPE } from "./comments.mjs";
import { CORE_PLUGIN_IMPORTS } from "./core-plugin-imports";
import { readEndpoints } from "./endpoints.mjs";

type Scope = "**" | `${string}/**`;

type ImportRestriction = {
  patterns?: { group?: string[]; regex?: string; importNames?: string[]; message: string }[];
  paths?: { name: string; importNames?: string[]; message: string }[];
};

type BoundaryRule = {
  id: string;
  except?: string[];
  enabled: boolean;
} & (
  | { kind: "import"; scope: Scope; restrict: ImportRestriction }
  | {
      kind: "plugin";
      scope: string;
      rule: `repo/${string}`;
      options?: Record<
        string,
        string | readonly string[] | Readonly<Record<string, readonly string[]>>
      >;
    }
);

function endpointScopes(): { scope: string; allow: string[] }[] {
  const { converted, exceptions = {} } = readEndpoints() as {
    converted: Record<string, string[]>;
    exceptions?: Record<string, Record<string, string>>;
  };
  const inScope = (scope: string, file: string) =>
    scope.endsWith("/**") ? file.startsWith(scope.slice(0, -2)) : file === scope;
  return Object.values(converted)
    .flat()
    .map((scope) => ({
      scope,
      allow: Object.entries(exceptions)
        .filter(([file]) => inScope(scope, file))
        .flatMap(([, sites]) => Object.keys(sites)),
    }));
}

type Manifest = {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

function manifestRules(): BoundaryRule[] {
  const members = globSync("{apps,packages}/*/package.json").map((file) => {
    const manifest = JSON.parse(readFileSync(file, "utf8")) as Manifest;
    return {
      file,
      dir: path.dirname(file),
      name: manifest.name,
      declared: new Set(
        Object.keys({
          ...manifest.dependencies,
          ...manifest.devDependencies,
          ...manifest.peerDependencies,
        }),
      ),
    };
  });
  return members.map(({ file, dir, name, declared }): BoundaryRule => {
    const undeclared = members
      .map((other) => other.name)
      .filter((other) => other !== name && !declared.has(other));
    return {
      id: "R34",
      kind: "plugin",
      scope: `${dir}/**`,
      rule: "repo/declared-imports",
      options: {
        dir,
        undeclared,
        undeclaredMessage: `R34: ${name} does not declare this package in ${file} (ADR 0146). Use what it already declares, or have the caller pass the value in. Add the dependency to ${file} only if the layering allows it: no R11 rule forbids it, and the imported package does not depend on ${name}, directly or through another.`,
        outsideMessage: `R34: this path leaves ${dir} (ADR 0146). Import another package by its name, so that ${file} shows what ${name} depends on. Move any other file it needs into ${dir}, or have the caller pass the value in.`,
      },
      enabled: true,
    };
  });
}

const R2_ALLOWED = ["async_hooks", "buffer"];
const bareBuiltins = [
  ...new Set(builtinModules.filter((m) => !m.startsWith("node:")).map((m) => m.split("/")[0])),
].filter((m) => !R2_ALLOWED.includes(m));

const R2_MESSAGE =
  "R2: packages/core/src stays runtime-neutral. Use Web APIs (crypto.subtle, fetch, TextEncoder), or move Node-only code to packages/core/src/database/node.ts, packages/core/src/storage/node.ts or apps/web/src/server/entry.node.ts.";

const DRIZZLE_DRIVERS = [
  "better-sqlite3",
  "bun-sqlite",
  "d1",
  "durable-sqlite",
  "libsql",
  "node-sqlite",
  "sqlite-proxy",
].join("|");

const JS_EXTENSION = "(\\.[cm]?[jt]sx?)?";
const DRIVER_SPECIFIER = `^(better-sqlite3|node:sqlite|@libsql/.*|drizzle-orm/(${DRIZZLE_DRIVERS}))(/|$)`;
const DRIVER_MESSAGE =
  "R8a: open no second database driver. Import `db` from apps/web/src/server/db in the app, or from @groot/core/database in a package; bootstrap() sets it.";
const DRIVER_HOMES = [
  "packages/core/src/database/node.ts",
  "packages/core/src/database/d1.ts",
  "apps/web/src/server/db/**",
  "apps/web/src/server/entry.worker.ts",
  "tests/**",
  "scripts/demo/launch/tools/**",
  "packages/agent/src/lock.ts",
];

const ALL_BUT_SANDBOX_SDK = [
  "@earendil-works/pi-durable",
  "@earendil-works/pi-durable/**",
  "@tiny-agents/**",
  "!@tiny-agents/sandbox-sdk",
  "!@tiny-agents/sandbox-sdk/**",
];

const SERVER = "apps/web/src/server";
const BOUNDARY_RULES: BoundaryRule[] = [
  {
    id: "R1",
    kind: "import",
    scope: "packages/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "(^|/)apps/|^@/|^@groot/web(/|$)",
          message:
            "R1: packages never import from apps/. Move the code into a package, or have the app pass it in.",
        },
      ],
    },
  },
  ...manifestRules(),
  {
    id: "R2",
    kind: "import",
    scope: "packages/core/src/**",
    except: ["packages/core/src/database/node.ts", "packages/core/src/storage/node.ts"],
    enabled: true,
    restrict: {
      patterns: [
        {
          group: ["node:*", "node:*/**", ...R2_ALLOWED.map((m) => `!node:${m}`)],
          message: R2_MESSAGE,
        },
        { regex: `^(${bareBuiltins.join("|")})(/|$)`, message: R2_MESSAGE },
      ],
    },
  },
  {
    id: "R3",
    kind: "plugin",
    scope: "**",
    rule: "repo/no-raw-env",
    except: [
      "packages/core/src/env.ts",
      "apps/web/src/server/env.ts",
      "scripts/**",
      "tests/**",
      ".agents/**",
      ".claude/**",
      ".groot/**",
      "**/*.config.ts",
      "**/*.config.*.ts",
      "apps/web/src/server/entry.node.ts",
      "apps/web/src/server/db/open.ts",
    ],
    enabled: true,
  },
  {
    id: "R4",
    kind: "import",
    scope: "**",
    enabled: true,
    restrict: {
      paths: ["@groot/shell/lib/utils", "@groot/shell/lib/utils.ts"].map((name) => ({
        name,
        importNames: ["cn"],
        message:
          "R4: import cn from @groot/ui/lib/utils, its one source. `pnpm exec tsx scripts/codemods/cn-import-path.ts` rewrites every old import.",
      })),
    },
  },
  {
    id: "R5a",
    kind: "import",
    scope: "**",
    except: ["packages/ui/**"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex:
            "^@groot/ui(/(breadcrumb|index)(\\.tsx?)?)?$|(^|/)ui/src(/(breadcrumb|index)(\\.tsx?)?)?$",
          importNames: ["BreadcrumbItem", "BreadcrumbSeparator"],
          message:
            'R5a: render breadcrumbs with <Breadcrumbs page="Current">{links}</Breadcrumbs> from @groot/ui/breadcrumb, which places the list items and separators.',
        },
      ],
    },
  },
  {
    id: "R5b",
    kind: "plugin",
    scope: "**/*.tsx",
    rule: "repo/no-nested-breadcrumb-separator",
    enabled: true,
  },
  {
    id: "R5c",
    kind: "plugin",
    scope: "**/*.tsx",
    rule: "repo/breadcrumbs-children",
    enabled: true,
  },
  {
    id: "R18",
    kind: "import",
    scope: "**",
    except: ["packages/ui/**"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^(radix-ui|@radix-ui/.*|@base-ui/react|@base-ui/react/.*|cmdk)$",
          message:
            "R18: UI primitives are imported only inside packages/ui (issue #576). Use the @groot/ui component, or add one there first.",
        },
      ],
    },
  },
  {
    id: "R6",
    kind: "plugin",
    scope: "packages/agent/src/**",
    rule: "repo/no-double-cast",
    except: ["**/*.test.ts", "packages/agent/src/testing*.ts"],
    enabled: true,
  },
  {
    id: "R6b",
    kind: "plugin",
    scope: "packages/agent/src/**",
    rule: "repo/no-never-cast",
    except: ["**/*.test.ts", "packages/agent/src/testing*.ts"],
    enabled: true,
  },
  {
    id: "R7",
    kind: "plugin",
    scope: "packages/*/src/**",
    rule: "repo/no-package-transaction",
    enabled: true,
  },
  {
    id: "R8a",
    kind: "import",
    scope: "**",
    except: DRIVER_HOMES,
    enabled: true,
    restrict: { patterns: [{ regex: DRIVER_SPECIFIER, message: DRIVER_MESSAGE }] },
  },
  {
    id: "R8a",
    kind: "plugin",
    scope: "**",
    rule: "repo/no-restricted-require",
    options: { regex: DRIVER_SPECIFIER, message: DRIVER_MESSAGE },
    except: DRIVER_HOMES,
    enabled: true,
  },
  {
    id: "R8b",
    kind: "import",
    scope: "**",
    except: ["packages/core/src/bootstrap.ts", "apps/web/src/server/db/index.ts"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: `(^|/)database${JS_EXTENSION}(/index${JS_EXTENSION})?$`,
          importNames: ["setDb"],
          message:
            "R8b: only bootstrap() calls setDb. Import `db` from apps/web/src/server/db in the app, or from @groot/core/database in a package.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/ai/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@earendil-works/pi-durable(/|$)|^@tiny-agents/agent(/|$)",
          message:
            "R11: @groot/ai imports neither pi-durable nor @tiny-agents/agent (ADR 0137): it is synced from groot, which has neither. Have the caller pass in what it needs; a generic change goes to groot first.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "apps/web/src/**",
    except: ["apps/web/src/server/plugins.ts"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "(^|/)[a-z0-9-]+-sandbox(/|$)",
          message:
            "R11: The core knows no sandbox provider (ADR 0071). A provider is a plugin that offers a SandboxPlace (@tiny-agents/sandbox) in its surface, and only plugins.ts imports its folder. Reach the chosen place through sandbox-host.ts (sandboxConnection, sandboxConfigured, sandboxPublicKey).",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "apps/web/src/**",
    except: ["apps/web/src/core-plugins/microvm-sandbox/**"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@tiny-agents/sandbox-sdk/microvm(/|$)",
          message:
            "R11: Only the microvm-sandbox plugin imports its library (ADR 0071). Reach the chosen place through sandbox-host.ts (sandboxConnection, sandboxConfigured, sandboxPublicKey).",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "apps/web/src/**",
    except: ["apps/web/src/core-plugins/instabox-sandbox/**"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@tiny-agents/sandbox-sdk/instabox(/|$)",
          message:
            "R11: Only the instabox-sandbox plugin imports its library (ADR 0071). Reach the chosen place through sandbox-host.ts (sandboxConnection, sandboxConfigured, sandboxPublicKey).",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "apps/web/src/**",
    except: ["apps/web/src/core-plugins/exedev-sandbox/**"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@tiny-agents/sandbox-sdk/exedev(/|$)",
          message:
            "R11: Only the exedev-sandbox plugin imports its library (ADR 0071). Reach the chosen place through sandbox-host.ts (sandboxConnection, sandboxConfigured, sandboxPublicKey).",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/sandbox-sdk/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@earendil-works/pi-durable(/|$)|^@tiny-agents/",
          message:
            "R11: @tiny-agents/sandbox-sdk is used from other projects and will be published (issue #732): it imports only its own files, node: modules and its npm dependencies, never another @tiny-agents package, pi-durable or the app. @tiny-agents/sandbox depends on it, not the other way round.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/live-view/**",
    except: ["packages/live-view/src/server/**"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^node:|^ws$|^@earendil-works/|^@tiny-agents/",
          message:
            "R11: the root and ./react of @tiny-agents/live-view run in a page (issue #734): they import only their own files, @novnc/novnc and react, never a node: module, ws, a @tiny-agents package or the app. Node code goes in packages/live-view/src/server/.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/live-view/src/server/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@earendil-works/|^@tiny-agents/",
          message:
            "R11: @tiny-agents/live-view/server is used from other projects (issue #734): it imports only its own files, node: modules and ws, never a @tiny-agents package, pi-durable or the app.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/browser-sdk/**",
    except: ["packages/browser-sdk/src/sandbox/**"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@earendil-works/pi-durable(/|$)|^@tiny-agents/",
          message:
            "R11: the root of @tiny-agents/browser-sdk drives a browser with no sandbox (issue #734): it imports only its own files, node: modules and its npm dependencies, never a @tiny-agents package, pi-durable or the app. Code that needs @tiny-agents/sandbox-sdk goes in packages/browser-sdk/src/sandbox/.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/browser-sdk/src/sandbox/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          group: ALL_BUT_SANDBOX_SDK,
          message:
            "R11: @tiny-agents/browser-sdk/sandbox is used from other projects (issue #734): it imports only its own package's files, node: modules, its npm dependencies and @tiny-agents/sandbox-sdk, never another @tiny-agents package, pi-durable or the app.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/computer-sdk/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          group: ALL_BUT_SANDBOX_SDK,
          message:
            "R11: @tiny-agents/computer-sdk is used from other projects (issue #734): it imports only its own files, node: modules, its npm dependencies and @tiny-agents/sandbox-sdk, never another @tiny-agents package, pi-durable or the app.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/sandbox/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@earendil-works/pi-durable(/|$)|^@tiny-agents/agent(/|$)",
          message:
            "R11: @tiny-agents/sandbox imports neither pi-durable nor @tiny-agents/agent (ADR 0047). Move the pi-durable-free code it needs into packages/sandbox, or have the caller pass it in.",
        },
      ],
    },
  },
  ...[
    "apps/web/src/client/**",
    "packages/shell/src/**",
    "packages/jobs/src/client/**",
    "packages/ui/src/**",
  ].map((scope): BoundaryRule => ({
    id: "R10",
    kind: "plugin",
    scope,
    rule: "repo/no-em-dash-copy",
    enabled: true,
  })),
  {
    id: "R15",
    kind: "plugin",
    scope: "apps/web/src/client/**",
    rule: "repo/no-load-in-effect",
    enabled: true,
  },
  {
    id: "R9",
    kind: "plugin",
    scope: "**",
    rule: "repo/no-session-invalid",
    except: [
      "packages/core/src/session/index.ts",
      "packages/core/src/errors/index.ts",
      "packages/shell/src/lib/api.ts",
      "scripts/lint/repo-plugin.mjs",
      "tests/**",
    ],
    enabled: true,
  },
  {
    id: "R16",
    kind: "plugin",
    scope: "**",
    rule: "repo/no-comments",
    except: OUT_OF_SCOPE,
    enabled: true,
  },
  {
    id: "R17",
    kind: "plugin",
    scope: "**",
    rule: "repo/no-silent-fallback",
    except: [
      ...OUT_OF_SCOPE,
      "tests/**",
      "**/*.test.ts",
      "**/*.test.tsx",
      "packages/core/**",
      "packages/jobs/**",
      "packages/shell/**",
      "packages/ui/**",
    ],
    enabled: true,
  },
  {
    id: "R19",
    kind: "plugin",
    scope: "**/src/**/*.ts",
    rule: "repo/no-check-then-insert",
    except: ["**/*.test.ts"],
    enabled: true,
  },
  {
    id: "R20",
    kind: "import",
    scope: "apps/web/src/server/api/**",
    except: ["apps/web/src/server/api/routes.ts"],
    enabled: true,
    restrict: {
      paths: [
        {
          name: "hono",
          importNames: ["Hono"],
          message:
            "R20: declare routes with routes() from apps/web/src/server/api/routes.ts. Its post, put, patch and delete take the route's access tier, so a write route cannot be mounted without one.",
        },
      ],
    },
  },
  {
    id: "R13",
    kind: "plugin",
    scope: "apps/web/src/client/lib/*-api.ts",
    rule: "repo/no-api-type-exports",
    enabled: true,
  },
  {
    id: "R12",
    kind: "plugin",
    scope: `${SERVER}/**/*.ts`,
    rule: "repo/no-module-state",
    except: ["**/*.test.ts"],
    enabled: true,
  },
  ...["components", "pages", "store", "queries"].map((dir): BoundaryRule => ({
    id: "R23",
    kind: "plugin",
    scope: `apps/web/src/client/${dir}/**`,
    rule: "repo/no-client-interval",
    enabled: true,
  })),
  ...[
    "apps/web/src/**",
    "packages/agent/src/**",
    "packages/ai/src/**",
    "packages/sandbox/src/**",
    "packages/std/src/**",
  ].map((scope): BoundaryRule => ({
    id: "R24",
    kind: "plugin",
    scope,
    rule: "repo/max-source-lines",
    enabled: true,
  })),
  {
    id: "R22",
    kind: "plugin",
    scope: "**/src/**",
    rule: "repo/no-json-parse-cast",
    except: [
      "**/*.test.ts",
      "**/*.test.tsx",
      "packages/core/**",
      "packages/jobs/**",
      "packages/shell/**",
      "packages/ui/**",
      "packages/ai/src/failure.ts",
    ],
    enabled: true,
  },
  {
    id: "R35",
    kind: "plugin",
    scope: "**",
    rule: "repo/schema-equals-type",
    except: [
      "docs/research-notes/agent-pitfalls-2026-12-23/tools/proto-exact-schema.ts",
      "packages/ai/src/client.ts",
      "packages/ai/src/prompt.ts",
      "packages/ai/src/structured-output.ts",
      "packages/ui/src/form.tsx",
    ],
    enabled: true,
  },
  {
    id: "R25",
    kind: "plugin",
    scope: "apps/web/src/server/**",
    rule: "repo/no-env-unquote",
    except: ["apps/web/src/server/env.ts"],
    enabled: true,
  },
  {
    id: "R27",
    kind: "import",
    scope: "apps/web/src/**",
    except: ["apps/web/src/server/plugins.ts", "apps/web/src/client/plugins.ts"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^\\.{1,2}/(.*[./])?web$",
          message:
            "R27: only apps/web/src/client/plugins.ts imports a plugin's page half (ADR 0123), so removing it is removing its line there. Reach what it offers through a slot in apps/web/src/client/lib/web-slots.ts.",
        },
        {
          regex: "^\\.{1,2}/(.*[./])?plugin$",
          message:
            "R27: only apps/web/src/server/plugins.ts imports a plugin (ADR 0060), so removing a plugin is removing its line there. Reach what a plugin offers through the core's sockets, or move the shared code into the core or a package.",
        },
      ],
    },
  },
  {
    id: "R37",
    kind: "import",
    scope: "**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: `(^@groot/|/src/).*\\.internal${JS_EXTENSION}$`,
          message:
            "R37: a *.internal module is private to its package, so its names can change without a major. Reach it by a relative path from inside that package, or import the public module that re-exports what you need.",
        },
      ],
    },
  },
  {
    id: "R38",
    kind: "plugin",
    scope: "apps/web/src/**",
    rule: "repo/no-core-plugin-import",
    options: {
      listed: CORE_PLUGIN_IMPORTS,
      lists: [
        "apps/web/src/server/plugins.ts",
        "apps/web/src/client/plugins.ts",
        "apps/web/src/server/plugin-host.gen.ts",
        "apps/web/src/client/plugin-host.gen.ts",
      ],
    },
    except: ["apps/web/src/core-plugins/**"],
    enabled: true,
  },
  {
    id: "R38",
    kind: "plugin",
    scope: "scripts/lint/core-plugin-imports.ts",
    rule: "repo/listed-file-exists",
    enabled: true,
  },
  ...["apps/web/src/server/**", "apps/web/src/core-plugins/*/server/**"].map(
    (scope): BoundaryRule => ({
      id: "R36",
      kind: "plugin",
      scope,
      rule: "repo/no-raw-update",
      enabled: true,
    }),
  ),
  ...endpointScopes().map(({ scope, allow }): BoundaryRule => ({
    id: "R26",
    kind: "plugin",
    scope,
    rule: "repo/no-hand-written-endpoint",
    ...(allow.length && { options: { allow } }),
    enabled: true,
  })),
  ...[
    "apps/web/src/server/**",
    "packages/agent/src/**",
    "packages/ai/src/**",
    "packages/plugin/src/**",
    "packages/sandbox/src/**",
  ].map((scope): BoundaryRule => ({
    id: "R28",
    kind: "plugin",
    scope,
    rule: "repo/no-raw-outbound",
    except: [
      "**/*.test.ts",
      "packages/agent/src/node/outbound.ts",
      "apps/web/src/server/api/models/models.fetch.ts",
      "apps/web/src/core-plugins/dictation/server/dictation.engine.ts",
      "packages/browser-sdk/src/sandbox/remote-cdp.ts",
      "packages/browser-sdk/src/egress-proxy.ts",
      "packages/agent/src/toolkits/web.ts",
      "apps/web/src/core-plugins/skills/server/skills.parse.ts",
    ],
    enabled: true,
  })),
  {
    id: "R29",
    kind: "plugin",
    scope: "tests/client/**",
    rule: "repo/await-popups",
    enabled: true,
  },
  {
    id: "R30",
    kind: "plugin",
    scope: ".agents/skills/verify-tiny-agents/journeys/**",
    rule: "repo/journey-clock",
    enabled: true,
  },
  {
    id: "R31",
    kind: "plugin",
    scope: "apps/web/src/client/**",
    rule: "repo/one-tab-strip",
    except: [
      "apps/web/src/client/components/PaneTabs.tsx",
      "apps/web/src/client/components/live/LivePageTabs.tsx",
    ],
    enabled: true,
  },
  ...["apps/web/src/client/**", "packages/shell/src/pages/**", "packages/jobs/src/**"].map(
    (scope): BoundaryRule => ({
      id: "R33",
      kind: "plugin",
      scope,
      rule: "repo/one-page-header",
      enabled: true,
    }),
  ),
  {
    id: "R32",
    kind: "plugin",
    scope: "**/src/**",
    rule: "repo/no-manual-date-ops",
    except: [
      "**/*.test.ts",
      "**/*.test.tsx",
      "packages/core/**",
      "packages/jobs/**",
      "packages/shell/**",
      "packages/ui/**",
    ],
    enabled: true,
  },
  {
    id: "R21",
    kind: "plugin",
    scope: "tests/client/**",
    rule: "repo/no-first-party-mock",
    options: {
      allow: [
        "@/lib/sse",
        "../../../apps/web/src/core-plugins/terminal/web/xterm",
        "@/lib/terminal-ws",
      ],
    },
    enabled: true,
  },
];

export const enforcedRuleIds = new Set(BOUNDARY_RULES.filter((r) => r.enabled).map((r) => r.id));

const APP = "apps/web/src";
const PLUGIN_SERVER = `${APP}/core-plugins/*/{plugin.ts,server/**}`;
const PLUGIN_WEB = `${APP}/core-plugins/*/{web.tsx,web/**}`;

function pluginFolderTwin(rule: BoundaryRule): BoundaryRule | undefined {
  if (rule.id === "R26") return undefined;
  if (rule.kind === "import") {
    return rule.scope.startsWith(`${APP}/server/`)
      ? { ...rule, scope: `${APP}/core-plugins/**` }
      : undefined;
  }
  if (rule.scope === `${APP}/client/lib/*-api.ts`) {
    return { ...rule, scope: `${APP}/core-plugins/*/web/*-api.ts` };
  }
  if (rule.scope.startsWith(`${APP}/server/`)) return { ...rule, scope: PLUGIN_SERVER };
  if (rule.scope.startsWith(`${APP}/client/`)) return { ...rule, scope: PLUGIN_WEB };
  return undefined;
}

function withPluginFolders(rules: BoundaryRule[]): BoundaryRule[] {
  const twins = new Map<string, BoundaryRule>();
  for (const rule of rules) {
    const twin = pluginFolderTwin(rule);
    if (twin) twins.set(JSON.stringify(twin), twin);
  }
  return [...rules, ...twins.values()];
}

const ALL_RULES = withPluginFolders(BOUNDARY_RULES);

const covers = (glob: string, zone: string) =>
  glob === "**" || glob === zone || (glob.endsWith("/**") && zone.startsWith(glob.slice(0, -2)));

const depth = (zone: string) => (zone === "**" ? 0 : zone.replace(/\/\*\*$/, "").split("/").length);

type Override = {
  files: string[];
  excludeFiles?: string[];
  jsPlugins?: string[];
  rules: Record<string, unknown>;
};

export function boundaryOverrides(pluginPath: string): Override[] {
  const enabled = ALL_RULES.filter((r) => r.enabled);
  const importRules = enabled.filter((r) => r.kind === "import");
  const zones = [...new Set(importRules.flatMap((r) => [r.scope, ...(r.except ?? [])]))];
  for (const zone of zones) {
    if (zone.replace(/^\*\*$|\/\*\*$/, "").includes("*")) {
      throw new Error(`Import boundary zone "${zone}" must be "**", "<dir>/**" or a file path.`);
    }
  }

  const importOverrides = zones
    .toSorted((a, b) => depth(a) - depth(b))
    .map((zone): Override => {
      const applying = importRules.filter(
        (r) => covers(r.scope, zone) && !r.except?.some((e) => covers(e, zone)),
      );
      const patterns = applying.flatMap((r) => r.restrict.patterns ?? []);
      const paths = applying.flatMap((r) => r.restrict.paths ?? []);
      return {
        files: [zone],
        rules: {
          "no-restricted-imports": applying.length
            ? ["error", { ...(patterns.length && { patterns }), ...(paths.length && { paths }) }]
            : "off",
        },
      };
    });

  const pluginOverrides = enabled
    .filter((r) => r.kind === "plugin")
    .map((r): Override => ({
      files: [r.scope],
      ...(r.except && { excludeFiles: r.except }),
      jsPlugins: [pluginPath],
      rules: { [r.rule]: r.options ? ["error", r.options] : "error" },
    }));

  return [...importOverrides, ...pluginOverrides];
}
