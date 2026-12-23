import { checkWebPlugins, readSlot, type Slot, type WebPlugin } from "@tiny-agents/plugin/web";
import { selfHealWeb } from "../core-plugins/self-heal/web";
import { artifactsWeb } from "../core-plugins/artifacts/web";
import { browserWeb } from "../core-plugins/browser/web";
import { computerWeb } from "../core-plugins/computer/web";
import { connectionsWeb } from "../core-plugins/connections/web";
import { memoryWeb } from "../core-plugins/memory/web";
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
]);

const added: WebPlugin[] = [];

export function setOwnerWebPlugins(list: readonly WebPlugin[]): string[] {
  added.length = 0;
  const refused: string[] = [];
  for (const plugin of list) {
    try {
      checkWebPlugins([...builtIn, ...added, plugin]);
      added.push(plugin);
    } catch {
      refused.push(plugin.id);
    }
  }
  return refused;
}

export function webGifts<Value>(
  from: Slot<Value>,
  list: readonly WebPlugin[] = [...builtIn, ...added],
): Value[] {
  return readSlot(list, from).map((given) => given.value);
}
