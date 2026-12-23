const WAIT_KINDS = ["approval", "question", "takeover", "credentials"] as const;
export type WaitKind = (typeof WAIT_KINDS)[number];

const WAIT_FOCUS = new RegExp(`^(${WAIT_KINDS.join("|")}):\\d+$`);

export const waitFocus = (kind: WaitKind, task: number): string => `${kind}:${task}`;

export const isWaitFocus = (focus: string): boolean => WAIT_FOCUS.test(focus);

export const SCHEDULED_PATH = "/tasks?tab=scheduled";

export const taskPath = (taskId: string): string => `/tasks/${encodeURIComponent(taskId)}`;

export const chatPath = (botId: string, focus?: string): string =>
  `/chats/${encodeURIComponent(botId)}${focus ? `?focus=${encodeURIComponent(focus)}` : ""}`;

export function workPath(work: { taskId?: string | null; botId: string }, focus?: string): string {
  return work.taskId ? taskPath(work.taskId) : chatPath(work.botId, focus);
}
