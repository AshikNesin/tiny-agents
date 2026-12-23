const REQUEST = /^task:([^:]+):report:/;
const TITLED = /^\*\*(.+?)\*\*\n\n([\s\S]*)$/;

export interface TaskReport {
  taskId: string;
  title: string;
  body: string;
}

export function taskReportRequestId(taskId: string, messageId: string): string {
  return `task:${taskId}:report:${messageId}`;
}

export function taskReportText(title: string, report: string): string {
  return `**${title}**\n\n${report}`;
}

export function readTaskReport(
  requestId: string | undefined,
  text: string,
): TaskReport | undefined {
  const taskId = requestId?.match(REQUEST)?.[1];
  if (!taskId) return undefined;
  const titled = text.match(TITLED);
  return titled
    ? { taskId, title: titled[1], body: titled[2] }
    : { taskId, title: "A task", body: text };
}
