import {
  browserBotEndpoints,
  browserPageEndpoints,
  computerBotEndpoints,
  computerPageEndpoints,
} from "../../shared/api/live";
import { client } from "./endpoint-client";

export const browserBotApi = client(browserBotEndpoints);
export const browserPageApi = client(browserPageEndpoints);
export const computerBotApi = client(computerBotEndpoints);
export const computerPageApi = client(computerPageEndpoints);
