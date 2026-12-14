import { taskEndpoints } from "../../shared/api/tasks";
import { client } from "./endpoint-client";

export const tasksApi = client(taskEndpoints);

export const TASKS_KEY = ["tasks", "list"] as const;
