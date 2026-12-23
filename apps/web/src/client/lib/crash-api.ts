import { selfHealEndpoints } from "../../core-plugins/self-heal/contract";
import { t3codeEndpoints } from "../../core-plugins/t3code/contract";
import { client } from "./endpoint-client";

export const crashApi = client({
  t3code: t3codeEndpoints.status,
  send: selfHealEndpoints.report,
  read: selfHealEndpoints.reported,
});
