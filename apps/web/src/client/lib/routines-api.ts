import { routineEndpoints } from "../../shared/api/routines";
import { client } from "./endpoint-client";

export const routinesApi = client(routineEndpoints);
