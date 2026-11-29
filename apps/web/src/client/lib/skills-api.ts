import { skillEndpoints } from "../../shared/api/skills";
import { client } from "./endpoint-client";

export const skillsApi = client(skillEndpoints);
