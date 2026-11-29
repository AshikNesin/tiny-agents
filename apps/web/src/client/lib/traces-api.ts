import { traceEndpoints } from "../../shared/api/traces";
import { client } from "./endpoint-client";

export const tracesApi = client(traceEndpoints);
