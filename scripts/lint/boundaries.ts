import { builtinModules } from "node:module";
import { OUT_OF_SCOPE } from "./comments.mjs";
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
      options?: Record<string, string | readonly string[]>;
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
      "packages/claude-worker/src/bin.ts",
      "packages/claude-worker/src/coding-ops.ts",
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
    scope: "packages/models/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@earendil-works/pi-durable(/|$)|^@tiny-agents/agent(/|$)|(^|/)agent/src(/|$)",
          message:
            "R11: @tiny-agents/models imports neither pi-durable nor @tiny-agents/agent (ADR 0047). Move the pi-durable-free code it needs into packages/models, or have the caller pass it in.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/github/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex:
            "^@earendil-works/pi-durable(/|$)|^@tiny-agents/(agent|sandbox)(/|$)|(^|/)(agent|sandbox)/src(/|$)",
          message:
            "R11: @tiny-agents/github imports neither pi-durable, @tiny-agents/agent nor @tiny-agents/sandbox (issue #297, ADR 0022). Take an exec port from the caller instead.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/code/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@earendil-works/pi-durable(/|$)|^@tiny-agents/agent(/|$)|(^|/)agent/src(/|$)",
          message:
            "R11: @tiny-agents/code imports neither pi-durable nor @tiny-agents/agent (ADR 0020). The native driver takes the runtime through its port (drivers/pi/port.ts); the app adapts AgentRuntime to it in code.registry.ts.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/claude-code/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex:
            "^@earendil-works/(pi-durable|chord)(/|$)|^@tiny-agents/agent/|(^|/)agent/src(/|$)",
          message:
            "R11: @tiny-agents/claude-code is built as a third-party harness plugin (ADR 0060): it imports @tiny-agents/agent's root only, never pi-durable, chord or the agent's files. Keep its transcript and state through EngineHost.store, and run tools through EngineHost.tools; if it needs more, add it to the harness host in packages/agent/src/harness-host.ts.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "packages/agent/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@tiny-agents/claude-(code|worker)(/|$)|(^|/)claude-(code|worker)/src(/|$)",
          message:
            "R11: The core knows no harness (ADR 0060). packages/agent offers the harness socket (EngineHost, HarnessPlugin); Claude Code plugs into it from @tiny-agents/claude-code, which the app installs as a plugin.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "apps/web/src/**",
    except: [
      "apps/web/src/server/api/claude-code/**",
      "apps/web/src/server/plugins.ts",
      "apps/web/src/server/app-root.ts",
    ],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@tiny-agents/claude-(code|worker)(/|$)|(^|/)claude-code/claude-code\\.",
          message:
            "R11: Only the claude-code plugin (apps/web/src/server/api/claude-code/) knows Claude Code (ADR 0060). Another feature reads what it needs from the plugin surface through plugins.ts (pluginCodeHarnesses, pluginProviderKinds, pluginTerminalLine), so it keeps working with the plugin off.",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "apps/web/src/server/api/code/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "(^|/)api/(pulls|reviews)/|^\\.\\./(pulls|reviews)/",
          message:
            "R11: Code imports nothing from the pulls or reviews plugins, so the dependency stays one-way (ADR 0060). Offer a socket in Code that the plugin plugs into from its start(): the hub's listeners, hearPullChanges in code.webhook.ts or lendWorktrees in code.worktrees.ts.",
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
            "R11: The core knows no sandbox provider (ADR 0071). A provider is a plugin that offers a SandboxPlace (@tiny-agents/sandbox) in its surface, and only plugins.ts imports its folder. Reach the chosen place through sandbox-host.ts (sandboxConnection, sandboxConfigured, sandboxPublicKey, sandboxEditorTarget).",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "apps/web/src/**",
    except: ["apps/web/src/server/api/microvm-sandbox/**"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@tiny-agents/sandbox-sdk/microvm(/|$)",
          message:
            "R11: Only the microvm-sandbox plugin imports its library (ADR 0071). Reach the chosen place through sandbox-host.ts (sandboxConnection, sandboxConfigured, sandboxPublicKey, sandboxEditorTarget).",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "apps/web/src/**",
    except: ["apps/web/src/server/api/instabox-sandbox/**"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@tiny-agents/sandbox-sdk/instabox(/|$)",
          message:
            "R11: Only the instabox-sandbox plugin imports its library (ADR 0071). Reach the chosen place through sandbox-host.ts (sandboxConnection, sandboxConfigured, sandboxPublicKey, sandboxEditorTarget).",
        },
      ],
    },
  },
  {
    id: "R11",
    kind: "import",
    scope: "apps/web/src/**",
    except: ["apps/web/src/server/api/exedev-sandbox/**"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@tiny-agents/sandbox-sdk/exedev(/|$)",
          message:
            "R11: Only the exedev-sandbox plugin imports its library (ADR 0071). Reach the chosen place through sandbox-host.ts (sandboxConnection, sandboxConfigured, sandboxPublicKey, sandboxEditorTarget).",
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
          regex:
            "^@earendil-works/pi-durable(/|$)|^@tiny-agents/|(^|/)[a-z0-9-]+/src(/|$)|(^|/)apps/",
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
          regex: "^node:|^ws$|^@earendil-works/|^@tiny-agents/|(^|/)[a-z0-9-]+/src(/|$)|(^|/)apps/",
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
          regex: "^@earendil-works/|^@tiny-agents/|(^|/)[a-z0-9-]+/src(/|$)|(^|/)apps/",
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
          regex:
            "^@earendil-works/pi-durable(/|$)|^@tiny-agents/|(^|/)[a-z0-9-]+/src(/|$)|(^|/)apps/",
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
          regex:
            "^@earendil-works/pi-durable(/|$)|^@tiny-agents/(agent|browser-sdk|claude-code|claude-worker|code|computer-sdk|git|github|live-view|models|plugin|sandbox)(/|$)|(^|/)[a-z0-9-]+/src(/|$)|(^|/)apps/",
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
          regex:
            "^@earendil-works/pi-durable(/|$)|^@tiny-agents/(agent|browser-sdk|claude-code|claude-worker|code|git|github|live-view|models|plugin|sandbox)(/|$)|(^|/)[a-z0-9-]+/src(/|$)|(^|/)apps/",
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
          regex: "^@earendil-works/pi-durable(/|$)|^@tiny-agents/agent(/|$)|(^|/)agent/src(/|$)",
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
    id: "R14",
    kind: "import",
    scope: "packages/git/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^[^.]",
          message:
            "R14: @tiny-agents/git imports nothing outside itself (ADR 0025). It serves every harness and is bundled into the Claude worker on the sandbox; take what it needs through its port.",
        },
      ],
    },
  },
  {
    id: "R14",
    kind: "import",
    scope: "apps/web/src/server/api/code/**",
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "^@tiny-agents/claude-(worker|code)(/|$)|(^|/)claude-code/claude-code\\.worker$",
          message:
            "R14: the app's Code layer serves every harness (ADR 0011, ADR 0025). It names no harness's worker: a plugin adds its Code harness through the codeHarness surface; shared git and diff logic goes in @tiny-agents/git, harness-specific behaviour behind the HarnessInstance contract.",
        },
      ],
    },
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
    "packages/claude-worker/src/**",
    "packages/code/src/**",
    "packages/git/src/**",
    "packages/github/src/**",
    "packages/models/src/**",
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
    except: ["apps/web/src/server/plugins.ts"],
    enabled: true,
    restrict: {
      patterns: [
        {
          regex: "\\.plugin$",
          message:
            "R27: only apps/web/src/server/plugins.ts imports a plugin (ADR 0060), so removing a plugin is removing its line there. Reach what a plugin offers through the core's sockets, or move the shared code into the core or a package.",
        },
      ],
    },
  },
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
    "packages/claude-code/src/**",
    "packages/claude-worker/src/**",
    "packages/code/src/**",
    "packages/git/src/**",
    "packages/github/src/**",
    "packages/models/src/**",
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
      "apps/web/src/server/api/dictation/dictation.engine.ts",
      "packages/browser-sdk/src/sandbox/remote-cdp.ts",
      "packages/browser-sdk/src/egress-proxy.ts",
      "packages/agent/src/toolkits/web.ts",
      "packages/github/src/https-transport.ts",
      "packages/github/src/app-auth.ts",
      "apps/web/src/server/api/skills/skills.parse.ts",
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
  {
    id: "R21",
    kind: "plugin",
    scope: "tests/client/**",
    rule: "repo/no-first-party-mock",
    options: { allow: ["@/lib/sse", "@/lib/xterm", "@/lib/terminal-ws"] },
    enabled: true,
  },
];

export const enforcedRuleIds = new Set(BOUNDARY_RULES.filter((r) => r.enabled).map((r) => r.id));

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
  const enabled = BOUNDARY_RULES.filter((r) => r.enabled);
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
