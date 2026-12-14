import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { threadIdOf, type SendInput } from "@tiny-agents/code/contracts";
import type { CreateThreadInput, HarnessInstance } from "@tiny-agents/code/server";
import type { CodeProjectRow } from "../../db";
import { codeHub, holdSendLock, type CodeHub, type SendLock } from "./code.hub";
import { openThread, startProjectThread, type ProjectThreadInput } from "./code.projects";
import { endStoppingRun, startRun, stopRun, type RunTrigger } from "./code.runs";
import { ensureThread, setAttention, threadKey, threadRef } from "./code.threads";

async function rowOf(threadId: string, follow: boolean): Promise<string | undefined> {
  const ref = threadRef(threadId);
  if (!ref) return undefined;
  if (follow) return ensureThread(ref.instanceId, ref.nativeId, { followed: true });
  const id = threadKey(ref.instanceId, ref.nativeId);
  return id === threadIdOf(ref.instanceId, ref.nativeId) ? undefined : id;
}

function keepTheSentTurnWhenBookkeepingFails(threadId: string) {
  return (error: unknown) =>
    logger.warn({ error, threadId }, "Code: a sent turn could not be recorded");
}

async function bookkeep(threadId: string, trigger: RunTrigger, follow: boolean): Promise<void> {
  const id = await rowOf(threadId, follow);
  if (!id) return;
  await startRun(id, trigger);
  if (trigger.trigger !== "owner") return;
  await setAttention(id, null);
  const hub = codeHub();
  await hub?.threadChanged({ kind: "owner_input", threadId: id });
  hub?.listChanged();
}

async function recordTurn(
  threadId: string,
  trigger: RunTrigger,
  follow = trigger.trigger === "owner",
): Promise<void> {
  await bookkeep(threadId, trigger, follow).catch(keepTheSentTurnWhenBookkeepingFails(threadId));
}

export type SendTarget = NonNullable<ReturnType<CodeHub["resolve"]>>;

export function withSendLock<T>(
  threadId: string,
  work: (target: SendTarget | undefined, lock: SendLock) => Promise<T>,
): Promise<T> {
  const hub = codeHub();
  const key = hub?.resolve(threadId)?.id ?? threadId;
  return holdSendLock(hub, key, (lock) => work(hub?.resolve(threadId), lock));
}

export async function sendLocked(
  _lock: SendLock,
  target: SendTarget,
  input: SendInput,
  trigger: RunTrigger,
  follow?: boolean,
): Promise<{ status: "accepted" | "queued" }> {
  const result = await target.instance.send(target.nativeId, input);
  await recordTurn(target.id, trigger, follow);
  return result;
}

export async function sendTurn(
  threadId: string,
  input: SendInput,
  trigger: RunTrigger,
): Promise<{ status: "accepted" | "queued" }> {
  return withSendLock(threadId, async (target, lock) => {
    if (!target)
      throw Boom.notFound(
        "This code run is not here: the link may be wrong, or its coding agent is not connected",
      );
    return sendLocked(lock, target, input, trigger);
  });
}

export async function startFirstTurn(
  project: CodeProjectRow,
  instance: HarnessInstance,
  input: ProjectThreadInput,
  trigger: RunTrigger,
): Promise<{ threadId: string; notice?: string }> {
  const started = await startProjectThread(project, instance, input);
  await firstRun(instance, started.threadId, trigger);
  return started;
}

export async function startTurnIn(
  instance: HarnessInstance,
  create: CreateThreadInput & { cwd: string },
  title: string,
  trigger: RunTrigger,
): Promise<string> {
  const { threadId } = await openThread(instance, create, { title });
  await firstRun(instance, threadId, trigger);
  return threadId;
}

async function firstRun(
  instance: HarnessInstance,
  threadId: string,
  trigger: RunTrigger,
): Promise<void> {
  await startRun(threadId, trigger).catch(keepTheSentTurnWhenBookkeepingFails(threadId));
  void codeHub()?.refresh(instance.id);
}

export async function stopTurn(target: SendTarget): Promise<void> {
  await stopRun(target.id);
  await target.instance.interrupt(target.nativeId);
}

export async function abandonTurn(target: SendTarget): Promise<void> {
  await stopTurn(target);
  await endStoppingRun(target.id);
}
