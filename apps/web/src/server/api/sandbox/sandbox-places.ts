import { distinctGifts, type AppPlugin } from "../../plugins";
import { SandboxPlaces, type AppSandboxPlace } from "./sandbox-place";

export function sandboxPlaces(list?: readonly AppPlugin[]): AppSandboxPlace[] {
  return distinctGifts(SandboxPlaces, "sandbox place", list);
}
