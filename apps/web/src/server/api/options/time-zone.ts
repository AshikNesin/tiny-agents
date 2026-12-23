import { appEnv, type AppEnv } from "../../env";
import { option } from "./options";
import { DEFAULT_TIME_ZONE, isTimeZone } from "../../../shared/time-zone";

export function ownerTimeZone(env: AppEnv = appEnv()): string {
  const chosen = option("timeZone", env) ?? env.TZ;
  return chosen && isTimeZone(chosen) ? chosen : DEFAULT_TIME_ZONE;
}
