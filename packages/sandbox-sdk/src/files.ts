import { posix } from "node:path";
import { shQuote, type SandboxConnection, type SandboxExecResult } from "@tiny-agents/sandbox";
import { asSandboxError, SandboxError } from "./errors";
import type { Resolve } from "./paths";

export type FileType = "file" | "directory" | "symlink" | "other";

export interface FileEntry {
  path: string;
  type: FileType;
  size: number;
  modifiedAt: number;
}

interface ReadOptions {
  maxBytes?: number;
}

export interface Files {
  read(path: string, options?: ReadOptions & { as?: "text" }): Promise<string>;
  read(path: string, options: ReadOptions & { as: "bytes" }): Promise<Uint8Array>;
  write(path: string, data: string | Uint8Array, options?: { mode?: number }): Promise<void>;
  edit(path: string, change: { find: string; replace: string }): Promise<void>;
  list(path?: string, options?: { recursive?: boolean }): Promise<FileEntry[]>;
  stat(path: string): Promise<FileEntry>;
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  remove(path: string, options?: { recursive?: boolean }): Promise<void>;
}

export const DEFAULT_READ_BYTES = 32 * 1024 * 1024;

const HELPER_TIMEOUT_MS = 60_000;
const MISSING = 3;
const WRONG_KIND = 4;
const ENTRY_FORMAT = "'%y\\t%s\\t%T@\\t%p\\0'";

const TYPES: Readonly<Record<string, FileType>> = { f: "file", d: "directory", l: "symlink" };

function findArg(path: string): string {
  return shQuote(path.startsWith("-") ? `./${path}` : path);
}

function entries(stdout: Buffer): FileEntry[] {
  return stdout
    .toString("utf8")
    .split("\0")
    .filter((record) => record !== "")
    .map((record) => {
      const [type = "", size = "0", mtime = "0"] = record.split("\t", 3);
      const path = record.split("\t").slice(3).join("\t");
      return {
        path: posix.normalize(path),
        type: TYPES[type] ?? "other",
        size: Number(size),
        modifiedAt: Math.round(Number(mtime) * 1000),
      };
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export function files(connection: SandboxConnection, resolve: Resolve, alive: () => void): Files {
  const sh = async (script: string): Promise<SandboxExecResult> => {
    alive();
    try {
      return await connection.exec(script, { timeoutMs: HELPER_TIMEOUT_MS });
    } catch (error) {
      throw asSandboxError(error);
    }
  };

  const must = (result: SandboxExecResult, what: string, path: string): SandboxExecResult => {
    if (result.exitCode === MISSING)
      throw new SandboxError("file_not_found", `No such file: ${path}`);
    if (result.exitCode !== 0) {
      const detail = result.stderr.trim() || `exit code ${result.exitCode}`;
      throw new SandboxError("failed", `Could not ${what} ${path}: ${detail}`);
    }
    return result;
  };

  const missing = (path: string) =>
    `if [ ! -e ${shQuote(path)} ] && [ ! -L ${shQuote(path)} ]; then exit ${MISSING}; fi`;

  const exists = async (path: string) => {
    const at = resolve(path);
    return (await sh(`[ -e ${shQuote(at)} ] || [ -L ${shQuote(at)} ]`)).exitCode === 0;
  };

  const mkdirAt = async (at: string) => {
    must(await sh(`mkdir -p -- ${shQuote(at)}`), "make the folder", at);
  };

  const readBytes = async (path: string, options: ReadOptions = {}): Promise<Buffer> => {
    const at = resolve(path);
    const maxBytes = options.maxBytes ?? DEFAULT_READ_BYTES;
    alive();
    try {
      const file = await connection.readFile(at, { maxBytes });
      if (file.truncated) {
        throw new SandboxError(
          "file_too_large",
          `${at} is larger than ${maxBytes} bytes; pass a bigger maxBytes to read it.`,
        );
      }
      return file.bytes;
    } catch (error) {
      if (error instanceof SandboxError) throw error;
      const kind = await sh(`${missing(at)}; [ -f ${shQuote(at)} ] || exit ${WRONG_KIND}`);
      if (kind.exitCode === MISSING)
        throw new SandboxError("file_not_found", `No such file: ${at}`);
      if (kind.exitCode === WRONG_KIND) {
        throw new SandboxError("invalid_argument", `${at} is not a file.`);
      }
      throw asSandboxError(error);
    }
  };

  async function read(path: string, options?: ReadOptions & { as?: "text" }): Promise<string>;
  async function read(path: string, options: ReadOptions & { as: "bytes" }): Promise<Uint8Array>;
  async function read(
    path: string,
    options: ReadOptions & { as?: "text" | "bytes" } = {},
  ): Promise<string | Uint8Array> {
    const bytes = await readBytes(path, options);
    return options.as === "bytes" ? new Uint8Array(bytes) : bytes.toString("utf8");
  }

  const write = async (
    path: string,
    data: string | Uint8Array,
    options: { mode?: number } = {},
  ) => {
    const at = resolve(path);
    const { mode } = options;
    if (mode !== undefined && (!Number.isInteger(mode) || mode < 0 || mode > 0o7777)) {
      throw new SandboxError("invalid_argument", "mode must be a whole number from 0 to 0o7777.");
    }
    alive();
    try {
      await connection.writeFile(at, data);
    } catch (first) {
      const parent = posix.dirname(at);
      if (parent === "." || parent === "/") throw asSandboxError(first);
      await mkdirAt(parent);
      try {
        await connection.writeFile(at, data);
      } catch (error) {
        throw asSandboxError(error);
      }
    }
    if (mode !== undefined) {
      must(await sh(`chmod ${mode.toString(8)} -- ${shQuote(at)}`), "set the mode of", at);
    }
  };

  const listing = async (at: string, depth: string, check = ""): Promise<FileEntry[]> => {
    const result = await sh(
      `${missing(at)}; ${check}find ${findArg(at)} ${depth} -printf ${ENTRY_FORMAT}`,
    );
    if (result.exitCode === WRONG_KIND) {
      throw new SandboxError("invalid_argument", `${at} is not a folder.`);
    }
    return entries(must(result, "list", at).stdout);
  };

  return {
    read,

    write,

    async edit(path, change) {
      if (change.find === "") throw new SandboxError("invalid_argument", "find cannot be empty.");
      const text = (await readBytes(path)).toString("utf8");
      const first = text.indexOf(change.find);
      if (first === -1) {
        throw new SandboxError("edit_not_found", `The text to replace is not in ${resolve(path)}.`);
      }
      if (text.indexOf(change.find, first + 1) !== -1) {
        throw new SandboxError(
          "edit_not_unique",
          `The text to replace is in ${resolve(path)} more than once; include more around it.`,
        );
      }
      await write(
        path,
        text.slice(0, first) + change.replace + text.slice(first + change.find.length),
      );
    },

    async list(path = ".", options = {}) {
      const at = resolve(path);
      return listing(
        at,
        options.recursive ? "-mindepth 1" : "-mindepth 1 -maxdepth 1",
        `[ -d ${shQuote(at)} ] || exit ${WRONG_KIND}; `,
      );
    },

    async stat(path) {
      const [entry] = await listing(resolve(path), "-maxdepth 0");
      if (!entry) throw new SandboxError("file_not_found", `No such file: ${resolve(path)}`);
      return entry;
    },

    exists,

    mkdir: (path) => mkdirAt(resolve(path)),

    async remove(path, options = {}) {
      const at = resolve(path);
      const guard = options.recursive
        ? ""
        : `if [ -d ${shQuote(at)} ] && [ ! -L ${shQuote(at)} ]; then exit ${WRONG_KIND}; fi; `;
      const result = await sh(`${guard}rm -${options.recursive ? "rf" : "f"} -- ${shQuote(at)}`);
      if (result.exitCode === WRONG_KIND) {
        throw new SandboxError(
          "invalid_argument",
          `${at} is a folder; pass { recursive: true } to remove it.`,
        );
      }
      must(result, "remove", at);
    },
  };
}
