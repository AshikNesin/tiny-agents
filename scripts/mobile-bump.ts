import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { bumpMobileRelease, type ReleaseKind } from "./lib/mobile-bump";

const PROPERTIES = "mobile/android/version.properties";
const PACKAGE = "mobile/package.json";
const CHANGELOG = "mobile/CHANGELOG.md";

const [kind, ...words] = process.argv.slice(2);
const entry = words.join(" ");
if ((kind !== "minor" && kind !== "patch") || !entry) {
  console.error('Usage: pnpm mobile:bump <minor|patch> "What changed, for the changelog"');
  process.exit(2);
}

function mainCode(): number {
  const text = execFileSync("git", ["show", `origin/main:${PROPERTIES}`], { encoding: "utf8" });
  return Number(/^VERSION_CODE=(.*)$/m.exec(text)?.[1]?.trim() ?? 0);
}

const next = bumpMobileRelease(
  {
    properties: readFileSync(PROPERTIES, "utf8"),
    packageJson: readFileSync(PACKAGE, "utf8"),
    changelog: readFileSync(CHANGELOG, "utf8"),
  },
  { kind: kind as ReleaseKind, entry, mainCode: mainCode() },
);
writeFileSync(PROPERTIES, next.properties);
writeFileSync(PACKAGE, next.packageJson);
writeFileSync(CHANGELOG, next.changelog);
console.log(
  `mobile: ${next.version} (VERSION_CODE ${next.code}) in ${PROPERTIES}, ${PACKAGE} and ${CHANGELOG}`,
);
