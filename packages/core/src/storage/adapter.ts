export type StorageBody = Uint8Array | ArrayBuffer | Blob | string;

export interface StoredObject {
  key: string;
  size: number;
  contentType: string;
  lastModified: Date | null;
}

export interface PutOptions {
  contentType?: string;
}

export const MAX_LIST_LIMIT = 1000;

export interface ListOptions {
  prefix?: string;
  delimiter?: string;
  cursor?: string;
  limit?: number;
}

export interface ListResult {
  objects: StoredObject[];
  prefixes: string[];
  cursor?: string;
}

export interface StorageAdapter {
  readonly name: string;
  put(key: string, body: StorageBody, options?: PutOptions): Promise<StoredObject>;
  get(key: string): Promise<{ object: StoredObject; bytes: Uint8Array<ArrayBuffer> } | null>;
  head(key: string): Promise<StoredObject | null>;
  delete(keys: string[]): Promise<void>;
  list(options?: ListOptions): Promise<ListResult>;
  copy(from: string, to: string): Promise<void>;
  stream?(key: string): Promise<{ object: StoredObject; body: ReadableStream<Uint8Array> } | null>;
}

export async function openStream(
  adapter: StorageAdapter,
  key: string,
): Promise<{ object: StoredObject; body: ReadableStream<Uint8Array> } | null> {
  if (adapter.stream) return adapter.stream(key);
  const found = await adapter.get(key);
  if (!found) return null;
  return { object: found.object, body: new Blob([found.bytes]).stream() };
}

export async function bodyToBytes(body: StorageBody): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof body === "string") return new Uint8Array(new TextEncoder().encode(body));
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  return new Uint8Array(body);
}

export function bodyContentType(body: StorageBody, explicit?: string): string {
  if (explicit) return explicit;
  if (body instanceof Blob && body.type) return body.type;
  return "application/octet-stream";
}

export interface ListEntry {
  key: string;
  prefix: boolean;
}

export function pageEntries(
  entries: Iterable<ListEntry>,
  options: ListOptions = {},
): { keys: string[]; prefixes: string[]; cursor?: string } {
  const requested = options.limit ?? MAX_LIST_LIMIT;
  if (!(requested >= 1)) throw new RangeError(`list limit must be at least 1, got ${requested}`);
  const limit = Math.min(Math.floor(requested), MAX_LIST_LIMIT);
  const { cursor } = options;
  const remaining = [...entries]
    .filter((entry) => cursor === undefined || entry.key > cursor)
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const page = remaining.slice(0, limit);
  return {
    keys: page.filter((entry) => !entry.prefix).map((entry) => entry.key),
    prefixes: page.filter((entry) => entry.prefix).map((entry) => entry.key),
    cursor: remaining.length > page.length ? page.at(-1)?.key : undefined,
  };
}

export function listKeys(
  keys: Iterable<string>,
  options: ListOptions = {},
): { keys: string[]; prefixes: string[]; cursor?: string } {
  const prefix = options.prefix ?? "";
  const { delimiter } = options;
  const entries: ListEntry[] = [];
  const seen = new Map<string, boolean>();
  for (const key of keys) {
    if (!key.startsWith(prefix)) continue;
    const index = delimiter ? key.indexOf(delimiter, prefix.length) : -1;
    const entry = index === -1 ? key : key.slice(0, index + delimiter!.length);
    seen.set(entry, index !== -1);
  }
  for (const [key, prefix] of seen) entries.push({ key, prefix });
  return pageEntries(entries, options);
}
