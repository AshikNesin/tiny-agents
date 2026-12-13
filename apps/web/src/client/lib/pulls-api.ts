import { pullEndpoints } from "../../shared/api/pulls";
import { client } from "./endpoint-client";

export const pullsApi = client(pullEndpoints);
