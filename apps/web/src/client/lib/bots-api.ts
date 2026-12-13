import { botEndpoints, claudeCodeEndpoints } from "../../shared/api/bots";
import { client } from "./endpoint-client";

export const claudeCodeApi = client(claudeCodeEndpoints);

export const botsApi = client(botEndpoints);
