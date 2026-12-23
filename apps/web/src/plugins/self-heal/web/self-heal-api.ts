import { selfHealEndpoints } from "../contract";
import { client } from "../../../client/lib/endpoint-client";

export const selfHealApi = client(selfHealEndpoints);
