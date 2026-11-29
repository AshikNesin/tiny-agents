import { taskEndpoints } from "../../shared/api/tasks";
import { client } from "./endpoint-client";

export const tasksApi = client(taskEndpoints);
