import type { Gift } from "./slot";

export { readSlot, slot, type Gift, type Given, type Slot } from "./slot";

export interface WebPlugin {
  readonly id: string;
  readonly give?: readonly Gift[];
}

export function defineWebPlugin(parts: WebPlugin): WebPlugin {
  return parts;
}

const ID = /^[a-z][a-z0-9-]*$/;

export function checkWebPlugins(plugins: readonly WebPlugin[]): readonly WebPlugin[] {
  const seen = new Set<string>();
  for (const plugin of plugins) {
    if (!ID.test(plugin.id)) {
      throw new Error(`Web plugin id "${plugin.id}" must be lowercase letters, digits and dashes.`);
    }
    if (seen.has(plugin.id)) throw new Error(`Two web plugins share the id "${plugin.id}".`);
    seen.add(plugin.id);
  }
  return plugins;
}
