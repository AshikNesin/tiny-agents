import { assistantEndpoints } from "../contract";
import { client } from "../../../client/lib/endpoint-client";

export const assistantsApi = client(assistantEndpoints);
