import type { SandboxPlace } from "@tiny-agents/sandbox";
import { slot } from "@tiny-agents/plugin";
import type { AppEnv } from "../../env";
import type { PlaceOptionDef } from "../options/options";

export type AppSandboxPlace<Key extends string = string> = SandboxPlace<
  Key,
  AppEnv,
  PlaceOptionDef
>;

export const SandboxPlaces = slot<AppSandboxPlace>("sandbox.places");
