import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { threadIdOf, type SendInput } from "@tiny-agents/code/contracts";
import { noteOwnerInput } from "../pulls/pulls.service";
import { codeHub, holdSendLock, type CodeHub, type SendLock } from "./code.hub";
import { startRun, type RunTrigger } from "./code.runs";
import { ensureThread, setAttention, threadKey, threadRef } from "./code.threads";

async function rowOf(threadId: string, owner: boolean): Promise<string | undefined> {
  const ref = threadRef(threadId);
  if (!ref) return undefined;
  if (owner) return ensureThread(ref.instanceId, ref.nativeId, { followed: true });
  const id = threadKey(ref.instanceId, ref.nativeId);
  return id === threadIdOf(ref.instanceId, ref.nativeId) ? undefined : id;
}

function keepTheSentTurnWhenBookkeepingFails(threadId: string) {
  return (error: unknown) =>
    logger.warn({ error, threadId }, "Code: a sent turn could not be recorded");
}

async function bookkeep(threadId: string, trigger: RunTrigger): Promise<void> {
  const owner = trigger.trigger === "owner";
  const id = await rowOf(threadId, owner);
  if (!id) return;
  await startRun(id, trigger);
  if (!owner) return;
  await setAttention(id, null);
  await noteOwnerInput(id);
  codeHub()?.listChanged();
}

export async function recordTurn(threadId: string, trigger: RunTrigger): Promise<void> {
  await bookkeep(threadId, trigger).catch(keepTheSentTurnWhenBookkeepingFails(threadId));
}

type SendTarget = NonNullable<ReturnType<CodeHub["resolve"]>>;

export function withSendLock<T>(
  threadId: string,
  work: (target: SendTarget | undefined, lock: SendLock) => Promise<T>,
): Promise<T> {
  const hub = codeHub();
  const key = hub?.resolve(threadId)?.id ?? threadId;
  return holdSendLock(hub, key, (lock) => work(hub?.resolve(threadId), lock));
}

export async function sendTurn(
  threadId: string,
  input: SendInput,
  trigger: RunTrigger,
): Promise<{ status: "accepted" | "queued" }> {
  return withSendLock(threadId, async (target) => {
    if (!target) throw Boom.notFound("No harness serves this thread");
    const result = await target.instance.send(target.nativeId, input);
    await recordTurn(target.id, trigger);
    return result;
  });
}
