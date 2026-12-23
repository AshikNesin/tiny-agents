import { checkWebPlugins, readSlot, type Slot, type WebPlugin } from "@tiny-agents/plugin/web";
import { selfHealWeb } from "../core-plugins/self-heal/web";
import { artifactsWeb } from "../core-plugins/artifacts/web";
import { browserWeb } from "../core-plugins/browser/web";
import { computerWeb } from "../core-plugins/computer/web";
import { connectionsWeb } from "../core-plugins/connections/web";
import { memoryWeb } from "../core-plugins/memory/web";
import { pluginBuilderWeb } from "../core-plugins/plugin-builder/web";
import { skillsWeb } from "../core-plugins/skills/web";
import { tasksWeb } from "../core-plugins/tasks/web";

const builtIn: readonly WebPlugin[] = checkWebPlugins([
  tasksWeb,
  skillsWeb,
  memoryWeb,
  artifactsWeb,
  computerWeb,
  browserWeb,
  connectionsWeb,
  selfHealWeb,
  pluginBuilderWeb,
]);

const owner = { plugins: [] as readonly WebPlugin[], listeners: new Set<() => void>() };

export function setOwnerWebPlugins(list: readonly WebPlugin[]): string[] {
  const added: WebPlugin[] = [];
  const refused: string[] = [];
  for (const plugin of list) {
    try {
      checkWebPlugins([...builtIn, ...added, plugin]);
      added.push(plugin);
    } catch {
      refused.push(plugin.id);
    }
  }
  owner.plugins = added;
  for (const changed of owner.listeners) changed();
  return refused;
}

export function ownerWebPlugins(): readonly WebPlugin[] {
  return owner.plugins;
}

export function builtInWebPlugins(): readonly WebPlugin[] {
  return builtIn;
}

export function watchOwnerWebPlugins(changed: () => void): () => void {
  owner.listeners.add(changed);
  return () => void owner.listeners.delete(changed);
}

export function webGifts<Value>(
  from: Slot<Value>,
  list: readonly WebPlugin[] = [...builtIn, ...owner.plugins],
): Value[] {
  return readSlot(list, from).map((given) => given.value);
}
