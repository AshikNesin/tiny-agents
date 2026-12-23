import { Link } from "react-router-dom";
import { ChevronRight, ListChecks } from "lucide-react";
import { Markdown } from "../../../client/lib/markdown";
import type { ChatMessage } from "../../../client/lib/chat-types";
import { Message } from "../../../client/components/ui/message";
import { MessageMeta } from "../../../client/components/chat-message/message-chrome";
import { readTaskReport, type TaskReport } from "../../../shared/task-report";

export function taskReportOf(message: ChatMessage): TaskReport | undefined {
  return message.posted ? readTaskReport(message.requestId, message.text) : undefined;
}

export function TaskReportMessage({ report, at }: { report: TaskReport; at: number }) {
  return (
    <Message className="group flex-col gap-1.5" data-testid="task-report">
      <Link
        to={`/tasks/${report.taskId}`}
        className="text-muted-foreground hover:text-foreground flex max-w-full min-w-0 items-center gap-1.5 text-ui"
      >
        <ListChecks className="size-3.5 shrink-0" aria-hidden />
        <span className="shrink-0">Task</span>
        <span className="text-foreground truncate font-medium">{report.title}</span>
        <ChevronRight className="size-3.5 shrink-0" aria-hidden />
      </Link>
      <div
        data-slot="reply-card"
        data-variant="plain"
        className="chat-md border-border max-w-full min-w-0 border-l pl-3"
      >
        <Markdown>{report.body}</Markdown>
      </div>
      <MessageMeta text={report.body} at={at || undefined} />
    </Message>
  );
}
