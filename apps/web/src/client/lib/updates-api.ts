import { updateEndpoints } from "../../shared/api/system";
import { client } from "./endpoint-client";

export const updatesApi = client(updateEndpoints);
