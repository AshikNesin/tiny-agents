import { endpoint, type Page } from "./endpoint";

export const backupEndpoints = {
  download: endpoint<Page>()("post", "/backup"),
};
