import { skillEndpoints } from "../contract";
import { client } from "../../../client/lib/endpoint-client";

export const skillsApi = client(skillEndpoints);
