import { dictationEndpoints } from "../contract";
import { client } from "../../../client/lib/endpoint-client";

export const dictationApi = client(dictationEndpoints);
