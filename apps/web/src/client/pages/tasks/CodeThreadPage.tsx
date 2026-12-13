import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useThreadRow } from "../../lib/code/use-thread";
import { TaskCode } from "./TaskCode";

export function CodeThreadPage() {
  const { threadId = "" } = useParams();
  const { row } = useThreadRow(threadId);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b px-4 py-2.5">
        <Link
          to="/tasks"
          aria-label="Back to Home"
          className="text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{row?.title ?? "Code"}</h1>
      </header>
      <div className="min-h-0 flex-1">
        <TaskCode key={threadId} threadId={threadId} />
      </div>
    </div>
  );
}
