import { useResource } from "../../queries/resource";
import { githubEndpoints, projectEndpoints, type ProjectView } from "../../../shared/api/code";
import { client } from "../endpoint-client";

export const githubApi = client(githubEndpoints);

export const projectsApi = client(projectEndpoints);

export const reviewPath = (id: string) => `/code/reviews/${encodeURIComponent(id)}`;

export function useProjects(): {
  projects: ProjectView[] | null;
  failed: boolean;
  reload(): void;
} {
  const listed = useResource(["code", "projects"], () => projectsApi.list(), "");
  return {
    projects: listed.latest ?? null,
    failed: listed.status === "failed",
    reload: listed.refresh,
  };
}
