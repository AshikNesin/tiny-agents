import { observabilityEndpoints } from "../../shared/api/observability";
import { client } from "./endpoint-client";

export const observabilityApi = client(observabilityEndpoints);
