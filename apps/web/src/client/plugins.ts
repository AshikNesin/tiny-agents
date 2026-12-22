import { checkWebPlugins, readSlot, type Slot, type WebPlugin } from "@tiny-agents/plugin/web";
import { connectionsWeb } from "./pages/connections/connections.web";
import { memoryWeb } from "./pages/memory/memory.web";
import { skillsWeb } from "./pages/skills/skills.web";

const webPlugins: readonly WebPlugin[] = checkWebPlugins([skillsWeb, memoryWeb, connectionsWeb]);

export function webGifts<Value>(
  from: Slot<Value>,
  list: readonly WebPlugin[] = webPlugins,
): Value[] {
  return readSlot(list, from).map((given) => given.value);
}
