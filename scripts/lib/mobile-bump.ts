export type ReleaseKind = "minor" | "patch";

export interface MobileVersionFiles {
  properties: string;
  packageJson: string;
  changelog: string;
}

const property = (text: string, key: string) =>
  new RegExp(`^${key}=(.*)$`, "m").exec(text)?.[1]?.trim();

function nextVersion(current: string, kind: ReleaseKind): string {
  const [major, minor, patch] = current.split(".").map(Number);
  if ([major, minor, patch].some((part) => !Number.isInteger(part))) {
    throw new Error(`VERSION_NAME ${current} is not major.minor.patch.`);
  }
  return kind === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

export function bumpMobileRelease(
  files: MobileVersionFiles,
  release: { kind: ReleaseKind; entry: string; mainCode: number },
): MobileVersionFiles & { version: string; code: number } {
  const name = property(files.properties, "VERSION_NAME");
  const current = Number(property(files.properties, "VERSION_CODE"));
  if (!name || !Number.isInteger(current)) {
    throw new Error("version.properties needs VERSION_NAME and VERSION_CODE.");
  }
  const version = nextVersion(name, release.kind);
  const code = Math.max(current, release.mainCode) + 1;
  const properties = files.properties
    .replace(/^VERSION_NAME=.*$/m, `VERSION_NAME=${version}`)
    .replace(/^VERSION_CODE=.*$/m, `VERSION_CODE=${code}`);
  const packageJson = files.packageJson.replace(/^(\s*"version":\s*)"[^"]*"/m, `$1"${version}"`);
  const heading = release.kind === "minor" ? "Minor Changes" : "Patch Changes";
  const section = `## ${version}\n\n### ${heading}\n\n- ${release.entry.trim()}\n\n`;
  const first = files.changelog.indexOf("\n## ");
  const changelog =
    first === -1
      ? `${files.changelog.trimEnd()}\n\n${section}`
      : `${files.changelog.slice(0, first + 1)}${section}${files.changelog.slice(first + 1)}`;
  return { properties, packageJson, changelog, version, code };
}
