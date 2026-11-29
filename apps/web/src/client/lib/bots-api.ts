import { botEndpoints, claudeCodeEndpoints } from "../../shared/api/bots";
import type { MemoryCategory } from "../../shared/api/memories";
import { client } from "./endpoint-client";

export const claudeCodeApi = client(claudeCodeEndpoints);

export const CATEGORY_ORDER: readonly MemoryCategory[] = ["preference", "fact", "goal", "habit"];

export const botsApi = client(botEndpoints);
