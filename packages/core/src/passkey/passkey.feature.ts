import { defineFeature } from "../feature";
import passkeyRoutes from "./passkey.routes";
import { passkeyContract } from "./passkey.schema";

export const passkeyFeature = defineFeature({
  name: "passkey",
  access: "public",
  base: passkeyContract.base,
  open: ["POST /login/options", "POST /login/verify"],
  routes: passkeyRoutes,
});
