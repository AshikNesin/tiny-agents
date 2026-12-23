import { observabilityEndpoints } from "../../../shared/api/observability";
import { client } from "../../../client/lib/endpoint-client";

export const observabilityApi = client(observabilityEndpoints);
