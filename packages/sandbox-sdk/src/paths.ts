import { posix } from "node:path";
import { SandboxError } from "./errors";

export type Resolve = (path: string) => string;

export function checkWorkdir(workdir: string | undefined): string | undefined {
  if (workdir === undefined) return undefined;
  if (!workdir.startsWith("/")) {
    throw new SandboxError(
      "invalid_argument",
      `workdir must be an absolute path, such as /workspace; got ${workdir}`,
    );
  }
  return posix.normalize(workdir);
}

export function resolver(workdir: string | undefined): Resolve {
  return (path) => {
    if (path === "") throw new SandboxError("invalid_argument", "A path cannot be empty.");
    if (path.startsWith("/") || workdir === undefined) return path;
    return posix.join(workdir, path);
  };
}
