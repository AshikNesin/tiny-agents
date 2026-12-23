import { memoryEndpoints } from "../contract";
import { client } from "../../../client/lib/endpoint-client";

export const memoriesApi = client(memoryEndpoints);
