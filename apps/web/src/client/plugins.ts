import { checkWebPlugins, readSlot, type Slot, type WebPlugin } from "@tiny-agents/plugin/web";
import { selfHealWeb } from "../core-plugins/self-heal/web";
import { artifactsWeb } from "../core-plugins/artifacts/web";
import { browserWeb } from "../core-plugins/browser/web";
import { computerWeb } from "../core-plugins/computer/web";
import { connectionsWeb } from "../core-plugins/connections/web";
import { memoryWeb } from "../core-plugins/memory/web";
import { pluginBuilderWeb } from "../core-plugins/plugin-builder/web";
import { skillsWeb } from "../core-plugins/skills/web";
import { backupWeb } from "../core-plugins/backup/web";
import { observabilityWeb } from "../core-plugins/observability/web";
import { dictationWeb } from "../core-plugins/dictation/web";
import { callsWeb } from "../core-plugins/calls/web";
import { vaultWeb } from "../core-plugins/vault/web";
import { terminalWeb } from "../core-plugins/terminal/web";
import { assistantsWeb } from "../core-plugins/assistants/web";
import { t3codeWeb } from "../core-plugins/t3code/web";
import { ownChromeWeb } from "../core-plugins/own-chrome/web";
import { tasksWeb } from "../core-plugins/tasks/web";

const builtIn: readonly WebPlugin[] = checkWebPlugins([
  tasksWeb,
  terminalWeb,
  skillsWeb,
  memoryWeb,
  artifactsWeb,
  computerWeb,
  browserWeb,
  connectionsWeb,
  selfHealWeb,
  pluginBuilderWeb,
  vaultWeb,
  backupWeb,
  observabilityWeb,
  dictationWeb,
  callsWeb,
  assistantsWeb,
  t3codeWeb,
  ownChromeWeb,
]);

const owner = { plugins: [] as readonly WebPlugin[], listeners: new Set<() => void>() };

const shippedUnless = (replaced: readonly WebPlugin[]) =>
  builtIn.filter((plugin) => !replaced.some((other) => other.id === plugin.id));

export function setOwnerWebPlugins(list: readonly WebPlugin[]): string[] {
  const added: WebPlugin[] = [];
  const refused: string[] = [];
  for (const plugin of list) {
    try {
      checkWebPlugins([...shippedUnless([...added, plugin]), ...added, plugin]);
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

export function webPlugins(owned: readonly WebPlugin[] = owner.plugins): readonly WebPlugin[] {
  return [...shippedUnless(owned), ...owned];
}

export function watchOwnerWebPlugins(changed: () => void): () => void {
  owner.listeners.add(changed);
  return () => void owner.listeners.delete(changed);
}

export function webGifts<Value>(
  from: Slot<Value>,
  list: readonly WebPlugin[] = webPlugins(),
): Value[] {
  return readSlot(list, from).map((given) => given.value);
}
