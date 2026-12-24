import { defineFeature } from "../feature";
import authRoutes from "./auth.routes";
import { authContract } from "./auth.schema";

export const authFeature = defineFeature({
  name: "auth",
  access: "public",
  base: authContract.base,
  open: ["POST /login", "GET /setup", "POST /setup"],
  routes: authRoutes,
});
