import { ownChromeEndpoints } from "../../shared/api/own-chrome";
import { client } from "./endpoint-client";

export const ownChromeApi = client(ownChromeEndpoints);
