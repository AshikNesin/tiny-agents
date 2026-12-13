import { pushEndpoints } from "../../shared/api/push";
import { client } from "./endpoint-client";

export const pushApi = client(pushEndpoints);
