import { createArtifactsToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { app } from "../../app-root";
import { sandboxConnection } from "../sandbox/sandbox-host";
import { createAttachmentStore } from "../uploads/uploads.store";
import artifactsRoutes, { artifactFrameRouter } from "./artifacts.routes";
import { artifactNotices } from "./artifacts.service";
import { artifactStore } from "./artifacts.store";

const attachments = createAttachmentStore({
  attachmentIds: async (conversationId) => app().runtime?.attachmentIds(conversationId) ?? [],
});

export const artifactsPlugin: AppPlugin = definePlugin({
  id: "artifacts",
  defaults: { bots: ["artifacts"] },
  toolsets: ({ env }) => [
    createArtifactsToolkit(artifactStore, { sandbox: sandboxConnection(env), attachments }),
  ],
  context: ({ conversationId }) => artifactNotices(String(conversationId)),
  surface: { routes: artifactsRoutes, open: artifactFrameRouter },
});
