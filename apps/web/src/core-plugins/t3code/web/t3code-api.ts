import { t3codeEndpoints } from "../contract";
import { client } from "../../../client/lib/endpoint-client";

export const t3codeApi = client(t3codeEndpoints);
