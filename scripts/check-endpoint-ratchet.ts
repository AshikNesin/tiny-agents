#!/usr/bin/env tsx
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { parseSync } from "oxc-parser";
import { ENDPOINTS, endpointSites, readEndpoints } from "./lint/endpoints.mjs";

export type Sites = Record<string, Record<string, number>>;

export type Exceptions = Record<string, Record<string, string>>;

export interface Endpoints {
  converted: Record<string, string[]>;
  exceptions?: Exceptions;
  unconverted: Sites;
}

export function withoutExceptions(current: Sites, exceptions: Exceptions = {}): Sites {
  const left: Sites = {};
  for (const [file, bySite] of Object.entries(current)) {
    for (const [site, count] of Object.entries(bySite)) {
      const rest = count - (exceptions[file]?.[site] ? 1 : 0);
      if (rest > 0) (left[file] ??= {})[site] = rest;
    }
  }
  return left;
}

const SCANNED = /^apps\/web\/src\/.*\.tsx?$/;

export function scanSites(root: string): Sites {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter((file) => SCANNED.test(file) && existsSync(path.join(root, file)))
    .toSorted();
  const sites: Sites = {};
  for (const file of files) {
    const source = readFileSync(path.join(root, file), "utf8");
    const { program } = parseSync(file, source);
    const text = (node: { start: number; end: number }) => source.slice(node.start, node.end);
    for (const site of endpointSites(program, text)) {
      sites[file] ??= {};
      sites[file][site] = (sites[file][site] ?? 0) + 1;
    }
  }
  return sites;
}

const totals = (sites: Sites) => {
  const sum = new Map<string, number>();
  for (const bySite of Object.values(sites)) {
    for (const [site, count] of Object.entries(bySite)) sum.set(site, (sum.get(site) ?? 0) + count);
  }
  return sum;
};

export const countSites = (sites: Sites) => [...totals(sites).values()].reduce((a, b) => a + b, 0);

export function endpointProblems(
  current: Sites,
  endpoints: Endpoints,
  base: Endpoints | null,
  deleted: (paths: string[]) => boolean = () => false,
): string[] {
  const problems: string[] = [];
  const allowed = endpoints.unconverted;
  const exceptions = endpoints.exceptions ?? {};
  for (const [file, bySite] of Object.entries(exceptions)) {
    for (const [site, reason] of Object.entries(bySite)) {
      if (!current[file]?.[site]) {
        problems.push(
          `${file}: ${ENDPOINTS} names \`${site}\` as an exception but the file has none. Delete the exception.`,
        );
      }
      if (!reason.trim()) {
        problems.push(
          `${file}: the exception for \`${site}\` gives no reason. Say why routes().on() does not fit it.`,
        );
      }
    }
  }
  for (const [file, bySite] of Object.entries(withoutExceptions(current, exceptions))) {
    for (const [site, count] of Object.entries(bySite)) {
      const limit = allowed[file]?.[site] ?? 0;
      if (count > limit) {
        problems.push(
          `${file}: \`${site}\` is a new hand-written endpoint. Declare it in apps/web/src/shared/api/<area>.ts with endpoint(), register it with routes().on(endpoint, ...), and call it through client(endpoints) (ADR 0056).`,
        );
      }
    }
  }
  for (const [file, bySite] of Object.entries(allowed)) {
    for (const [site, count] of Object.entries(bySite)) {
      const found = current[file]?.[site] ?? 0;
      if (found < count) {
        problems.push(
          `${file}: ${ENDPOINTS} allows ${count} of \`${site}\` but the file has ${found}. Lower or delete that entry to lock in the cut; the list only shrinks.`,
        );
      }
    }
  }
  if (!base) return problems;
  const before = totals(base.unconverted);
  for (const [site, count] of totals(allowed)) {
    if (count > (before.get(site) ?? 0)) {
      problems.push(
        `\`${site}\`: ${ENDPOINTS} allows ${count}, up from ${before.get(site) ?? 0} on the base branch. It only shrinks; a site that moves keeps its entry, and a changed one is new.`,
      );
    }
  }
  for (const [feature, paths] of Object.entries(base.converted)) {
    if (!endpoints.converted[feature] && !deleted(paths)) {
      problems.push(
        `${feature}: ${ENDPOINTS} drops it from \`converted\`. A converted feature stays converted; only a feature whose files are all deleted leaves the list.`,
      );
    }
  }
  return problems;
}

function baseEndpoints(ref: string): Endpoints | null {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" });
  if (!git("ls-tree", "--name-only", ref, "--", ENDPOINTS).trim()) return null;
  return JSON.parse(git("show", `${ref}:${ENDPOINTS}`)) as Endpoints;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const root = process.cwd();
  const current = scanSites(root);
  const endpoints = readEndpoints(root) as Endpoints;
  if (args.includes("--write")) {
    writeFileSync(
      path.join(root, ENDPOINTS),
      `${JSON.stringify({ ...endpoints, unconverted: withoutExceptions(current, endpoints.exceptions) }, null, 2)}\n`,
    );
    console.log(`endpoints: wrote the unconverted sites to ${ENDPOINTS}`);
    process.exit(0);
  }
  const ref = args[args.indexOf("--base") + 1];
  const base = args.includes("--base") && ref ? baseEndpoints(ref) : null;
  const gone = (paths: string[]) =>
    paths.every((listed) => !existsSync(path.join(root, listed.replace(/\/\*\*$/, ""))));
  const problems = endpointProblems(current, endpoints, base, gone);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  const left = countSites(withoutExceptions(current, endpoints.exceptions));
  const named = countSites(current) - left;
  console.log(`endpoints: ${left} unconverted sites, ${named} named exceptions, none new`);
}
