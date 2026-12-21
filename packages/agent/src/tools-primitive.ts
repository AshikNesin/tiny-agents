import { Type } from "typebox";
import { CodemodeSandbox, type CodemodeJsonSchema } from "@earendil-works/pi-codemode";
import { renderToolSample } from "@earendil-works/pi-codemode/declarations";
import {
  defineExtension,
  defineTool,
  section,
  type JsonObject,
  type NestedToolExecutionResult,
  type ToolExecutionResult,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import {
  CODEMODE_TOOL_NAME,
  createCodemodeExtension,
  DEFAULT_CODEMODE_INLINE_BUDGET,
  namespacesOf,
} from "@earendil-works/pi-durable/codemode";
import type { Capability, CapabilityInfo } from "./capabilities";
import { withIntent } from "./intent";
import { errorText } from "./tool-text";
import { CALL_TOOL_NAME } from "./wire";

export { CALL_TOOL_NAME };

export const TOOLS_CAPABILITY = "tools";
export const CODEMODE_NAME = CODEMODE_TOOL_NAME;
export const FIND_TOOLS_NAME = "find_tools";

export const PI_ONLY_TOOL_NAMES = new Set<string>([CODEMODE_NAME, FIND_TOOLS_NAME, CALL_TOOL_NAME]);

const DEFAULT_FIND_LIMIT = 5;
const MAX_FIND_LIMIT = 15;
const MAX_INLINE_SCHEMAS = 3;
const LISTED_NAMESPACE_TOOLS_MAX = 12;
const CALL_TOOL_ENVELOPE_KEYS = new Set(["name", "tool", "arguments"]);
const TEXT_OUTPUT_SCHEMA = { type: "string" };

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

function shortNameOf(name: string): string {
  const mcp = /^mcp__[^_]+__(.+)$/.exec(name);
  if (mcp) return mcp[1]!;
  const dot = name.indexOf(".");
  if (dot >= 0) return name.slice(dot + 1);
  return name;
}

function schemaWords(schema: unknown, out: string[], seen: Set<unknown>): void {
  if (typeof schema !== "object" || schema === null || seen.has(schema)) return;
  seen.add(schema);
  const record = schema as Record<string, unknown>;
  if (typeof record.description === "string") out.push(record.description);
  if (typeof record.properties === "object" && record.properties !== null) {
    for (const [key, prop] of Object.entries(record.properties as Record<string, unknown>)) {
      out.push(key);
      schemaWords(prop, out, seen);
    }
  }
  if (record.items) schemaWords(record.items, out, seen);
  for (const key of ["anyOf", "oneOf", "allOf"]) {
    if (Array.isArray(record[key])) {
      for (const variant of record[key]) schemaWords(variant, out, seen);
    }
  }
}

interface RankedTool {
  tool: ToolRegistration;
  namespace: string | undefined;
  strong: boolean;
  score: number;
  index: number;
}

function rankTools(
  candidates: readonly ToolRegistration[],
  namespaces: ReadonlyMap<string, { name: string; description: string }>,
  queries: readonly string[],
  limit: number,
): RankedTool[] {
  const normalizedQueries = queries.map((q) => q.trim().toLowerCase()).filter(Boolean);
  const queryTokens = [...new Set(normalizedQueries.flatMap(tokenize))];
  if (queryTokens.length === 0) return [];

  const scored: RankedTool[] = [];
  for (let index = 0; index < candidates.length; index++) {
    const tool = candidates[index]!;
    const ns = namespaces.get(tool.name)?.name;
    const lowerName = tool.name.toLowerCase();
    const lowerShort = shortNameOf(tool.name).toLowerCase();
    const nameTokens = new Set([...tokenize(tool.name), ...(ns ? tokenize(ns) : [])]);
    const exact = normalizedQueries.some(
      (q) =>
        q === lowerName ||
        q === lowerShort ||
        (ns !== undefined && q === `${ns.toLowerCase()}.${lowerShort}`),
    );
    const allTokensInName = queryTokens.every((token) => nameTokens.has(token));
    const words = [tool.name, ns ?? "", tool.description];
    schemaWords(tool.parameters, words, new Set());
    const corpusTokens = new Set(words.flatMap(tokenize));

    let score = 0;
    if (exact) score += 1_000;
    if (allTokensInName) score += 300;
    for (const token of queryTokens) {
      if (nameTokens.has(token)) score += 40;
      else if (corpusTokens.has(token)) score += 10;
    }
    if (score > 0) {
      scored.push({ tool, namespace: ns, strong: exact || allTokensInName, score, index });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, limit);
}

function renderSample(tool: ToolRegistration): string {
  return renderToolSample({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.parameters as CodemodeJsonSchema,
    outputSchema: (tool.structuredOutputSchema ?? TEXT_OUTPUT_SCHEMA) as CodemodeJsonSchema,
  }).trim();
}

function resolveTarget(
  rawName: string,
  callable: readonly ToolRegistration[],
): { tool?: ToolRegistration; error?: string } {
  const name = rawName.trim();
  const exact = callable.find((tool) => tool.name === name);
  if (exact) return { tool: exact };

  const dotParts = /^([a-z0-9_-]+)\.(.+)$/i.exec(name);
  if (dotParts) {
    const mcpCandidate = `mcp__${dotParts[1]}__${dotParts[2]}`;
    const found = callable.find((tool) => tool.name === mcpCandidate || tool.name === dotParts[2]);
    if (found) return { tool: found };
  }

  const short = shortNameOf(name).toLowerCase();
  const byShort = callable.filter((tool) => shortNameOf(tool.name).toLowerCase() === short);
  if (byShort.length === 1) return { tool: byShort[0]! };
  if (byShort.length > 1) {
    return {
      error: `Ambiguous tool name "${name}". Pass one of the exact names: ${byShort.map((t) => t.name).join(", ")}.`,
    };
  }

  const fuzzy = callable.filter(
    (tool) => tool.name.toLowerCase().includes(short) || short.includes(tool.name.toLowerCase()),
  );
  const hint =
    fuzzy.length > 0
      ? ` Did you mean: ${fuzzy
          .slice(0, 5)
          .map((t) => t.name)
          .join(", ")}?`
      : " Use find_tools to discover available tool names.";
  return { error: `Unknown tool "${name}".${hint}` };
}

function nestedToResult(result: NestedToolExecutionResult): ToolExecutionResult {
  const raw = result.structuredOutput;
  const output: NonNullable<ToolExecutionResult["output"]> = [];
  if (typeof raw === "string") {
    if (raw.length > 0) output.push({ type: "text", text: raw });
  } else if (Array.isArray(raw)) {
    for (const block of raw) {
      if (typeof block === "object" && block !== null && "type" in block) {
        const typed = block as { type: string; text?: string; data?: string; mimeType?: string };
        if (typed.type === "text" && typeof typed.text === "string") {
          output.push({ type: "text", text: typed.text });
          continue;
        }
        if (
          typed.type === "image" &&
          typeof typed.data === "string" &&
          typeof typed.mimeType === "string"
        ) {
          output.push({ type: "image", data: typed.data, mimeType: typed.mimeType });
          continue;
        }
      }
      output.push({ type: "text", text: JSON.stringify(block) });
    }
  } else if (raw !== undefined) {
    output.push({ type: "text", text: JSON.stringify(raw) });
  }
  if (output.length === 0 && result.isError) {
    const diag = result.diagnostics
      .filter((d) => d.severity === "error")
      .map((d) => d.message)
      .join("\n");
    output.push({ type: "text", text: diag || "Tool call failed." });
  }
  return {
    output,
    ...(result.details !== undefined ? { details: result.details } : {}),
    ...(result.isError ? { isError: true } : {}),
  };
}

export interface ToolsCapabilityOptions {
  sandbox?: CodemodeSandbox;
  inlineBudget?: number;
  describe?: (id: string) => CapabilityInfo | undefined;
}

export function createToolsCapability(options: ToolsCapabilityOptions = {}): Capability {
  const sandbox = options.sandbox ?? new CodemodeSandbox();
  const inlineBudget = options.inlineBudget ?? DEFAULT_CODEMODE_INLINE_BUDGET;
  const codemodeExt = createCodemodeExtension({ sandbox, models: false, inlineBudget });
  const pluckedCodemode = codemodeExt.tools![0]!;
  const codemodeTool = {
    ...pluckedCodemode,
    parameters: withIntent(pluckedCodemode.parameters),
  };

  const findTools = defineTool({
    name: FIND_TOOLS_NAME,
    description:
      "Search cataloged tools by keyword or namespace without changing active tools. Strong matches return TypeScript signatures to invoke via call_tool or codemode (never direct tool calls).",
    parameters: Type.Object({
      query: Type.Optional(
        Type.String({ description: "Search query (tool name, namespace, or task keywords)." }),
      ),
      queries: Type.Optional(
        Type.Array(Type.String(), { description: "Multiple search queries." }),
      ),
      namespace: Type.Optional(Type.String({ description: "Optional namespace filter." })),
      limit: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_FIND_LIMIT })),
    }),
    callers: ["model"],
    replay: "safe",
    execute: async (args, api, context) => {
      const queries = [
        ...(typeof args.query === "string" && args.query.trim() ? [args.query] : []),
        ...(Array.isArray(args.queries) ? args.queries : []),
      ];
      if (queries.length === 0) {
        return {
          output: [{ type: "text", text: "Provide query or queries to search available tools." }],
          isError: true,
        };
      }
      const agent = await api.agent(context);
      const namespaces = namespacesOf(agent.extensions);
      const candidates = agent.callable.filter((tool) => {
        if (PI_ONLY_TOOL_NAMES.has(tool.name)) return false;
        if (!args.namespace) return true;
        const ns = namespaces.get(tool.name)?.name;
        return ns?.toLowerCase() === args.namespace.toLowerCase();
      });
      const limit = Math.min(Math.max(args.limit ?? DEFAULT_FIND_LIMIT, 1), MAX_FIND_LIMIT);
      const matches = rankTools(candidates, namespaces, queries, limit);
      if (matches.length === 0) {
        return {
          output: [{ type: "text", text: "No matching tools found." }],
          details: { matches: [] },
        };
      }
      let inlined = 0;
      const blocks: string[] = [];
      const touchedNamespaces = new Set<string>();
      for (const match of matches) {
        if (match.namespace) touchedNamespaces.add(match.namespace);
        if (match.strong && inlined < MAX_INLINE_SCHEMAS) {
          inlined++;
          blocks.push(renderSample(match.tool));
        } else {
          const firstLine = match.tool.description.trim().split(/\r?\n/)[0] ?? "";
          const nsLabel = match.namespace ? ` [${match.namespace}]` : "";
          blocks.push(`- ${match.tool.name}${nsLabel}: ${firstLine}`);
        }
      }
      const siblingLines: string[] = [];
      const matchedNames = new Set(matches.map((m) => m.tool.name));
      for (const ns of touchedNamespaces) {
        const siblings = candidates
          .filter((t) => namespaces.get(t.name)?.name === ns && !matchedNames.has(t.name))
          .map((t) => t.name);
        if (siblings.length > 0) {
          siblingLines.push(
            `Other tools in ${ns}: ${siblings.slice(0, LISTED_NAMESPACE_TOOLS_MAX).join(", ")}${siblings.length > LISTED_NAMESPACE_TOOLS_MAX ? `, and ${siblings.length - LISTED_NAMESPACE_TOOLS_MAX} more` : ""}`,
          );
        }
      }
      const directNames = new Set(agent.tools.map((t) => t.name));
      const hasCatalogedMatch = matches.some((m) => !directNames.has(m.tool.name));
      const invokeHint = hasCatalogedMatch
        ? [
            "Invoke cataloged tools via call_tool({ name, arguments }) or codemode (`await tools.<name>(args)`) — never as direct tool calls.",
          ]
        : [];
      const text = [
        ...blocks,
        ...(siblingLines.length > 0 ? ["", ...siblingLines] : []),
        ...(invokeHint.length > 0 ? ["", ...invokeHint] : []),
      ].join("\n\n");
      return {
        output: [{ type: "text", text }],
        details: { matches: matches.map((m) => m.tool.name) },
      };
    },
  });

  const callTool = defineTool({
    name: CALL_TOOL_NAME,
    description:
      "Invoke any cataloged tool by name with JSON arguments. Prefer codemode when chaining multiple calls, looping, or filtering results.",
    parameters: Type.Object(
      {
        name: Type.Optional(
          Type.String({ description: "Exact tool name from find_tools or the tool directory." }),
        ),
        tool: Type.Optional(Type.String({ description: "Alias for name." })),
        arguments: Type.Optional(
          Type.Record(Type.String(), Type.Unknown(), {
            description: "JSON object of tool arguments.",
          }),
        ),
      },
      { additionalProperties: true },
    ),
    callers: ["model"],
    replay: "safe",
    execute: async (rawArgs, api, context) => {
      const envelope = rawArgs as Record<string, unknown>;
      const extraKeys = Object.keys(envelope).filter((key) => !CALL_TOOL_ENVELOPE_KEYS.has(key));
      if (extraKeys.length > 0) {
        return {
          output: [
            {
              type: "text",
              text: `call_tool takes only name and arguments (unexpected keys: ${extraKeys.join(", ")}). Put tool parameters inside arguments.`,
            },
          ],
          isError: true,
        };
      }
      const requested =
        typeof envelope.name === "string"
          ? envelope.name
          : typeof envelope.tool === "string"
            ? envelope.tool
            : "";
      if (requested.trim() === "") {
        return {
          output: [
            {
              type: "text",
              text: "call_tool has no name. Pass the exact tool name from find_tools in name and try again.",
            },
          ],
          isError: true,
        };
      }
      const agent = await api.agent(context);
      const callable = agent.callable.filter((t) => !PI_ONLY_TOOL_NAMES.has(t.name));
      const resolved = resolveTarget(requested, callable);
      if (!resolved.tool) {
        return {
          output: [{ type: "text", text: resolved.error ?? `Unknown tool "${requested}".` }],
          isError: true,
        };
      }
      const rawParams = envelope.arguments;
      if (
        rawParams !== undefined &&
        rawParams !== null &&
        (typeof rawParams !== "object" || Array.isArray(rawParams))
      ) {
        return {
          output: [{ type: "text", text: "call_tool arguments must be a JSON object." }],
          isError: true,
        };
      }
      try {
        const result = await api.executeTool(
          resolved.tool.name,
          (rawParams ?? {}) as JsonObject,
          context,
        );
        return nestedToResult(result);
      } catch (error) {
        if (context.abortSignal?.aborted) throw error;
        return {
          output: [{ type: "text", text: `${resolved.tool.name}: ${errorText(error)}` }],
          isError: true,
        };
      }
    },
  });

  const directory = section("tool_directory", (input) => {
    const callableNames = new Set(input.agent.callable.map((t) => t.name));
    const directNames = new Set(input.agent.tools.map((t) => t.name));
    const lines: string[] = [];
    for (const ext of input.agent.extensions) {
      const cataloged = (ext.tools ?? []).filter(
        (t) => !directNames.has(t.name) && callableNames.has(t.name),
      );
      if (cataloged.length === 0) continue;
      const info = options.describe?.(ext.name);
      const names = cataloged.map((t) => t.name);
      const shown = names.slice(0, LISTED_NAMESPACE_TOOLS_MAX).join(", ");
      const more =
        names.length > LISTED_NAMESPACE_TOOLS_MAX
          ? `, and ${names.length - LISTED_NAMESPACE_TOOLS_MAX} more`
          : "";
      const label = info ? `${info.name} (${ext.name})` : ext.name;
      lines.push(`- ${label}: ${shown}${more}`);
    }
    if (lines.length === 0) return undefined;
    return [
      "Cataloged tools (never call directly): use `codemode` (`await tools.<name>(args)`) or `find_tools` + `call_tool`:",
      ...lines,
    ].join("\n");
  });

  return {
    id: TOOLS_CAPABILITY,
    kind: "toolkit",
    name: "Tools",
    description: "Run multi-step QuickJS codemode scripts and discover or invoke cataloged tools",
    auto: true,
    extension: defineExtension({
      name: TOOLS_CAPABILITY,
      tools: [codemodeTool, findTools, callTool],
      sections: [...(codemodeExt.sections ?? []), directory],
    }),
    tools: [
      {
        name: CODEMODE_NAME,
        label: "Ran script",
        askLabel: "run a script",
        description: "Run a durable QuickJS script that orchestrates tools",
        allowByDefault: true,
      },
      {
        name: FIND_TOOLS_NAME,
        label: "Searched tools",
        askLabel: "search tools",
        description: "Search available cataloged tools",
        readOnly: true,
      },
      {
        name: CALL_TOOL_NAME,
        label: "Called tool",
        askLabel: "call a tool",
        description: "Invoke a cataloged tool by name",
        allowByDefault: true,
      },
    ],
  };
}
