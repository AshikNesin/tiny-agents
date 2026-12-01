import { Boom } from "@groot/core/errors";
import { noteOwnerInput } from "../pulls/pulls.service";
import { codeHub } from "./code.hub";
import { startRun, type RunTrigger } from "./code.runs";
import { threadIdOf, type SendInput } from "@tiny-agents/code/contracts";
import { ensureThread, setAttention, threadKey, threadRef } from "./code.threads";

async function rowOf(threadId: string, owner: boolean): Promise<string | undefined> {
  const ref = threadRef(threadId);
  if (!ref) return undefined;
  if (owner) return ensureThread(ref.instanceId, ref.nativeId, { followed: true });
  const id = threadKey(ref.instanceId, ref.nativeId);
  return id === threadIdOf(ref.instanceId, ref.nativeId) ? undefined : id;
}

export async function recordTurn(threadId: string, trigger: RunTrigger): Promise<void> {
  const owner = trigger.trigger === "owner";
  const id = await rowOf(threadId, owner);
  if (!id) return;
  await startRun(id, trigger);
  if (!owner) return;
  await setAttention(id, null);
  await noteOwnerInput(id);
  codeHub()?.listChanged();
}

export async function sendTurn(
  threadId: string,
  input: SendInput,
  trigger: RunTrigger,
): Promise<{ status: "accepted" | "queued" }> {
  const hub = codeHub();
  const target = hub?.resolve(threadId);
  if (!hub || !target) throw Boom.notFound("No harness serves this thread");
  const id = threadKey(target.instance.id, target.nativeId);
  return hub.serial(`send:${id}`, async () => {
    const result = await target.instance.send(target.nativeId, input);
    await recordTurn(id, trigger);
    return result;
  });
}
