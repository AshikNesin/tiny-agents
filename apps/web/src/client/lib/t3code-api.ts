import { t3codeEndpoints } from "../../shared/api/t3code";
import { client } from "./endpoint-client";

export const t3codeApi = client(t3codeEndpoints);
