import { ownChromeEndpoints } from "../contract";
import { client } from "../../../client/lib/endpoint-client";

export const ownChromeApi = client(ownChromeEndpoints);
