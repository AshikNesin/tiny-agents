import { useResource } from "../../queries/resource";
import {
  githubEndpoints,
  projectEndpoints,
  pullEndpoints,
  reviewEndpoints,
  type ProjectView,
} from "../../../shared/api/code";
import { client } from "../endpoint-client";

export const githubApi = client(githubEndpoints);

export const projectsApi = client(projectEndpoints);

export const pullsApi = client(pullEndpoints);

export const reviewsApi = client(reviewEndpoints);

export const reviewPath = (id: string) => `/code/reviews/${encodeURIComponent(id)}`;

export function useProjects(): {
  projects: ProjectView[] | null;
  reload(): void;
} {
  const listed = useResource(["code", "projects"], () => projectsApi.list(), "");
  return {
    projects:
      listed.status === "ready"
        ? listed.data
        : listed.status === "failed"
          ? (listed.last ?? null)
          : null,
    reload: listed.refresh,
  };
}
