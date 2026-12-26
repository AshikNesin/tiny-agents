import { client } from "../../../client/lib/endpoint-client";
import { callEndpoints } from "../contract";

export const callsApi = client(callEndpoints);
