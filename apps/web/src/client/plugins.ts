import { checkWebPlugins, readSlot, type Slot, type WebPlugin } from "@tiny-agents/plugin/web";
import { selfHealWeb } from "../plugins/self-heal/web";
import { artifactsWeb } from "../plugins/artifacts/web";
import { browserWeb } from "../plugins/browser/web";
import { computerWeb } from "../plugins/computer/web";
import { connectionsWeb } from "../plugins/connections/web";
import { memoryWeb } from "../plugins/memory/web";
import { skillsWeb } from "../plugins/skills/web";
import { tasksWeb } from "../plugins/tasks/web";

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

export function addOwnerWebPlugins(list: readonly WebPlugin[]): string[] {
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
