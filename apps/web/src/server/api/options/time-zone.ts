import { appEnv, type AppEnv } from "../../env";
import { DEFAULT_TIME_ZONE, isTimeZone } from "../../../shared/routines-schedule";
import { option } from "./options";

export function ownerTimeZone(env: AppEnv = appEnv()): string {
  const chosen = option("timeZone", env) ?? env.TZ;
  return chosen && isTimeZone(chosen) ? chosen : DEFAULT_TIME_ZONE;
}
