import { checkWebPlugins, readSlot, type Slot, type WebPlugin } from "@tiny-agents/plugin/web";
import { selfHealWeb } from "./components/self-heal.web";
import { t3codeWeb } from "./components/t3code.web";
import { artifactsWeb } from "./pages/artifacts/artifacts.web";
import { browserWeb } from "./pages/browser/browser.web";
import { computerWeb } from "./pages/computer/computer.web";
import { connectionsWeb } from "./pages/connections/connections.web";
import { memoryWeb } from "./pages/memory/memory.web";
import { skillsWeb } from "./pages/skills/skills.web";

const webPlugins: readonly WebPlugin[] = checkWebPlugins([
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
