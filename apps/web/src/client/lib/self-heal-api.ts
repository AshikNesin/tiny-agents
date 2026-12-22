import { selfHealEndpoints } from "../../shared/api/self-heal";
import { client } from "./endpoint-client";

export const selfHealApi = client(selfHealEndpoints);
