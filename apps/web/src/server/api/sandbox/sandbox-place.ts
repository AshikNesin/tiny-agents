import type { SandboxPlace } from "@tiny-agents/sandbox";
import type { AppEnv } from "../../env";
import type { PlaceOptionDef } from "../options/options";

export type AppSandboxPlace<Key extends string = string> = SandboxPlace<
  Key,
  AppEnv,
  PlaceOptionDef
>;
