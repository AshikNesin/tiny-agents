import { createArtifactsToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import artifactsRoutes, { artifactFrameRouter } from "./artifacts.routes";
import { artifactStore } from "./artifacts.store";

export const artifactsPlugin: AppPlugin = definePlugin({
  id: "artifacts",
  defaults: { bots: ["artifacts"] },
  toolsets: () => [createArtifactsToolkit(artifactStore)],
  surface: { routes: artifactsRoutes, open: artifactFrameRouter },
});
