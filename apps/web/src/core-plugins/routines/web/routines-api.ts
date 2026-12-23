import { routineEndpoints } from "../contract";
import { client } from "../../../client/lib/endpoint-client";

export const routinesApi = client(routineEndpoints);
