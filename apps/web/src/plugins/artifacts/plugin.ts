import { createArtifactsToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { app } from "../../server/app-root";
import { sandboxConnection } from "../../server/api/sandbox/sandbox-host";
import { createAttachmentStore } from "../../server/api/uploads/uploads.store";
import artifactsRoutes, { artifactFrameRouter } from "./server/artifacts.routes";
import { artifactNotices } from "./server/artifacts.service";
import { artifactStore } from "./server/artifacts.store";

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
