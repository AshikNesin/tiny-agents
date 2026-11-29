import type { UpdateView } from "../local-updates";
import { endpoint, page } from "./endpoint";

export const updateEndpoints = {
  get: endpoint<UpdateView>()("get", "/system/update"),
  check: endpoint<UpdateView>()("post", "/system/update/check"),
  apply: endpoint<UpdateView>()("post", "/system/update/apply"),
};

export const wellKnown = {
  assetLinks: page("/.well-known/assetlinks.json"),
  openidConfiguration: page("/.well-known/openid-configuration"),
  jwks: page("/.well-known/jwks.json"),
};
