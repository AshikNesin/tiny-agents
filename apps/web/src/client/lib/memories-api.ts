import { memoryEndpoints } from "../../shared/api/memories";
import { client } from "./endpoint-client";

export const memoriesApi = client(memoryEndpoints);
