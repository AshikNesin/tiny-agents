const TARGET_MOVED = Symbol.for("@tiny-agents/target-moved");

export class VaultTargetMovedError extends Error {
  readonly [TARGET_MOVED] = true;
  constructor(
    readonly actual: string,
    message: string,
    readonly reason = "target changed before the use",
  ) {
    super(message);
    this.name = "VaultTargetMovedError";
  }

  static override [Symbol.hasInstance](value: unknown): boolean {
    if (this !== VaultTargetMovedError)
      return Function.prototype[Symbol.hasInstance].call(this, value);
    return typeof value === "object" && value !== null && TARGET_MOVED in value;
  }
}

const HIDDEN = "[vault]";

export class SecretValue {
  readonly #value: string;
  constructor(value: string) {
    this.#value = value;
  }
  reveal(): string {
    return this.#value;
  }
  toJSON(): string {
    return HIDDEN;
  }
  toString(): string {
    return HIDDEN;
  }
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return HIDDEN;
  }
}
