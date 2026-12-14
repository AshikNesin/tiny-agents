import { botEndpoints } from "../../shared/api/bots";
import { client } from "./endpoint-client";

export const botsApi = client(botEndpoints);
