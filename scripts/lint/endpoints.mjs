import { readFileSync } from "node:fs";
import path from "node:path";

export const ENDPOINTS = "scripts/lint/endpoints.json";

const VERBS = new Set(["get", "post", "put", "patch", "delete"]);

export const HAND_WRITTEN_ENDPOINT_MESSAGE =
  "R26: this feature declares its endpoints once, as descriptors in apps/web/src/shared/api/<area>.ts (ADR 0056). Register the route with `routes().on(endpoint, access, handler)` and answer with `reply(c, data)`; call it from the client through `client(endpoints)` in apps/web/src/client/lib/endpoint-client.ts. A path string here and a hand-typed `apiClient.<verb><T>(url)` there is the drift the descriptor removes.";

export function readEndpoints(root = process.cwd()) {
  return JSON.parse(readFileSync(path.join(root, ENDPOINTS), "utf8"));
}

const squash = (text) => text.replace(/\s+/g, " ").trim();

const startsWithSlash = (node) =>
  (node?.type === "Literal" && typeof node.value === "string" && node.value.startsWith("/")) ||
  (node?.type === "TemplateLiteral" && node.quasis[0]?.value.cooked?.startsWith("/"));

export function endpointSite(node, text) {
  if (node.type !== "CallExpression") return null;
  const callee = node.callee;
  if (callee.type !== "MemberExpression" || callee.computed) return null;
  if (callee.property.type !== "Identifier" || !VERBS.has(callee.property.name)) return null;
  const verb = callee.property.name;
  const [first] = node.arguments;
  if (callee.object.type === "Identifier" && callee.object.name === "apiClient") {
    const typeArgs = node.typeArguments ?? node.typeParameters;
    return squash(
      `apiClient.${verb}${typeArgs ? text(typeArgs) : ""}(${first ? text(first) : ""})`,
    );
  }
  return startsWithSlash(first) && node.arguments.length > 1
    ? squash(`${verb.toUpperCase()} ${text(first)}`)
    : null;
}

export function endpointSites(program, text) {
  const sites = [];
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node.type !== "string") return;
    const site = endpointSite(node, text);
    if (site) sites.push(site);
    for (const [key, value] of Object.entries(node)) {
      if (key !== "parent" && value && typeof value === "object") visit(value);
    }
  };
  visit(program);
  return sites;
}
