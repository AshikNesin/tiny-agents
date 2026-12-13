import { peopleEndpoints } from "../../shared/api/people";
import { client } from "./endpoint-client";

export const peopleApi = client(peopleEndpoints);
