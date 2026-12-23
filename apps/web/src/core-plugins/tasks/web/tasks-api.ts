import { taskEndpoints } from "../contract";
import { client } from "../../../client/lib/endpoint-client";

export const tasksApi = client(taskEndpoints);

export const TASKS_KEY = ["tasks", "list"] as const;
