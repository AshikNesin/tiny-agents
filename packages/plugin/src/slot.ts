export interface Gift<Value = unknown> {
  readonly slot: string;
  readonly value: Value;
}

export interface Slot<Value> {
  readonly id: string;
  give(value: Value): Gift<Value>;
}

const SLOT_ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/;

export function slot<Value>(id: string): Slot<Value> {
  if (!SLOT_ID.test(id)) {
    throw new Error(
      `Slot id "${id}" must be lowercase words of letters, digits and dashes, joined by dots.`,
    );
  }
  return { id, give: (value) => ({ slot: id, value }) };
}

export interface Given<Value> {
  readonly plugin: string;
  readonly value: Value;
}

export function readSlot<Value>(
  plugins: readonly { id: string; give?: readonly Gift[] }[],
  from: Slot<Value>,
): Given<Value>[] {
  return plugins.flatMap((plugin) =>
    (plugin.give ?? [])
      .filter((gift) => gift.slot === from.id)
      .map((gift) => ({ plugin: plugin.id, value: gift.value as Value })),
  );
}
