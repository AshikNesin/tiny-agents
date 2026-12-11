import { escapeRegExp } from "@tiny-agents/std";
import type { SecretValue } from "./vault";

const REDACTED = "[vault]";

const TTL_MS = 24 * 60 * 60_000;

const MIN_LENGTH = 4;

interface Entry {
  forms: string[];
  digits?: string;
  expiresAt: number;
}

function formsOf(value: string): string[] {
  const forms = new Set<string>([value]);
  const utf8 = Buffer.from(value, "utf8");
  forms.add(utf8.toString("base64"));
  forms.add(utf8.toString("base64").replace(/=+$/, ""));
  forms.add(utf8.toString("base64url"));
  forms.add(utf8.toString("hex"));
  forms.add(encodeURIComponent(value));
  forms.add(encodeURI(value));
  forms.add(new URLSearchParams({ v: value }).toString().slice(2));
  const json = JSON.stringify(value).slice(1, -1);
  forms.add(json);
  forms.add(JSON.stringify(json).slice(1, -1));
  return [...forms].filter((form) => form.length >= MIN_LENGTH);
}

function digitPattern(value: string): string | undefined {
  const digits = value.replace(/[\s-]/g, "");
  if (!/^\d{12,19}$/.test(digits)) return undefined;
  return digits.split("").join("[\\s-]?");
}

export class SecretRedactor {
  readonly #entries = new Map<string, Entry>();
  #pattern: RegExp | undefined;

  register(value: string | SecretValue): void {
    const raw = typeof value === "string" ? value : value.reveal();
    if (raw.length < MIN_LENGTH) return;
    const existing = this.#entries.get(raw);
    const expiresAt = Date.now() + TTL_MS;
    if (existing) {
      existing.expiresAt = expiresAt;
      return;
    }
    this.#entries.set(raw, { forms: formsOf(raw), digits: digitPattern(raw), expiresAt });
    this.#pattern = undefined;
  }

  get size(): number {
    this.#prune();
    return this.#entries.size;
  }

  scrub(text: string): string {
    if (this.#entries.size === 0 || !text) return text;
    this.#prune();
    this.#pattern ??= this.#longestFirstPattern();
    return this.#pattern ? text.replace(this.#pattern, REDACTED) : text;
  }

  scrubJson<T>(value: T): T {
    if (this.#entries.size === 0) return value;
    const walk = (node: unknown): unknown => {
      if (typeof node === "string") return this.scrub(node);
      if (Array.isArray(node)) return node.map(walk);
      if (node && typeof node === "object" && node.constructor === Object) {
        return Object.fromEntries(Object.entries(node).map(([key, item]) => [key, walk(item)]));
      }
      return node;
    };
    return walk(value) as T;
  }

  clear(): void {
    this.#entries.clear();
    this.#pattern = undefined;
  }

  #longestFirstPattern(): RegExp | undefined {
    const alternatives: { source: string; length: number }[] = [];
    for (const [raw, entry] of this.#entries) {
      for (const form of entry.forms) {
        alternatives.push({ source: escapeRegExp(form), length: form.length });
      }
      if (entry.digits) alternatives.push({ source: entry.digits, length: raw.length });
    }
    if (alternatives.length === 0) return undefined;
    alternatives.sort((a, b) => b.length - a.length);
    return new RegExp(alternatives.map((a) => a.source).join("|"), "g");
  }

  #prune(): void {
    const now = Date.now();
    for (const [key, entry] of this.#entries) {
      if (entry.expiresAt >= now) continue;
      this.#entries.delete(key);
      this.#pattern = undefined;
    }
  }
}

export const secretRedactor = new SecretRedactor();
