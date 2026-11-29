import { dictationEndpoints } from "../../shared/api/dictation";
import { client } from "./endpoint-client";

export const dictationApi = client(dictationEndpoints);
