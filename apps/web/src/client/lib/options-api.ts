import { optionEndpoints } from "../../shared/api/options";
import { client } from "./endpoint-client";

export const optionsApi = client(optionEndpoints);
