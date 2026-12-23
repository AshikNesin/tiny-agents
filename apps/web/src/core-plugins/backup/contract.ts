import { endpoint, type Page } from "../../shared/api/endpoint";

export const backupEndpoints = {
  download: endpoint<Page>()("post", "/backup"),
};
