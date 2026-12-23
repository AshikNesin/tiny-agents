import type { ArtifactStore } from "@tiny-agents/agent";
import { conversationOwner } from "../../../server/api/bots/bots.owner";
import {
  commitArtifact,
  createArtifact,
  listArtifacts,
  readArtifact,
  seenSeq,
} from "./artifacts.service";

async function botOf(conversationId: string): Promise<string> {
  const owner = await conversationOwner(conversationId);
  if (!owner) throw new Error("No bot owns this conversation.");
  return owner.bot.id;
}

export const artifactStore: ArtifactStore = {
  async create(conversationId, input) {
    const { idempotencyKey, ...rest } = input;
    return createArtifact({
      ...rest,
      botId: await botOf(conversationId),
      conversationId,
      sourceKey: idempotencyKey,
    });
  },

  async commit(conversationId, input) {
    const { idempotencyKey, ...rest } = input;
    return commitArtifact({
      ...rest,
      botId: await botOf(conversationId),
      conversationId,
      sourceKey: idempotencyKey,
    });
  },

  async read(conversationId, slug, seq) {
    return readArtifact(await botOf(conversationId), conversationId, slug, seq);
  },

  async seen(conversationId, slug) {
    return seenSeq(await botOf(conversationId), conversationId, slug);
  },

  async list(conversationId) {
    return listArtifacts(await botOf(conversationId), conversationId);
  },
};
