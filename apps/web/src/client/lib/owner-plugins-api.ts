import { ownerPluginEndpoints } from "../../shared/api/owner-plugins";
import { client } from "./endpoint-client";

export const ownerPluginsApi = client(ownerPluginEndpoints);
