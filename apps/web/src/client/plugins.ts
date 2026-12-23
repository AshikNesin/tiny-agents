import { checkWebPlugins, readSlot, type Slot, type WebPlugin } from "@tiny-agents/plugin/web";
import { selfHealWeb } from "../plugins/self-heal/web";
import { t3codeWeb } from "../plugins/t3code/web";
import { artifactsWeb } from "../plugins/artifacts/web";
import { browserWeb } from "./pages/browser/browser.web";
import { computerWeb } from "./pages/computer/computer.web";
import { connectionsWeb } from "../plugins/connections/web";
import { memoryWeb } from "../plugins/memory/web";
import { skillsWeb } from "../plugins/skills/web";
import { tasksWeb } from "../plugins/tasks/web";

const webPlugins: readonly WebPlugin[] = checkWebPlugins([
  tasksWeb,
  skillsWeb,
  memoryWeb,
  artifactsWeb,
  computerWeb,
  browserWeb,
  connectionsWeb,
  t3codeWeb,
  selfHealWeb,
]);

export function webGifts<Value>(
  from: Slot<Value>,
  list: readonly WebPlugin[] = webPlugins,
): Value[] {
  return readSlot(list, from).map((given) => given.value);
}
