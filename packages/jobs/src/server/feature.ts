import { defineFeature } from "@groot/core/feature";
import { jobHandlers } from "./routes";
import { jobsContract } from "./wire-types";

export const jobsFeature = defineFeature({
  name: "jobs",
  access: "admin",
  base: jobsContract.base,
  routes: jobHandlers,
});
