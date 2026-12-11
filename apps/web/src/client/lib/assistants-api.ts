import { assistantEndpoints } from "../../shared/api/assistants";
import { client } from "./endpoint-client";

export const assistantsApi = client(assistantEndpoints);
