import { useParams } from "react-router-dom";
import { useThreadRow } from "../../lib/code/use-thread";
import { BackHeader } from "./BackHeader";
import { TaskCode } from "./TaskCode";

export function CodeThreadPage() {
  const { threadId = "" } = useParams();
  const { row } = useThreadRow(threadId);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <BackHeader>
        <h1 className="truncate text-sm font-medium">{row?.title ?? "Code"}</h1>
      </BackHeader>
      <div className="min-h-0 flex-1">
        <TaskCode key={threadId} threadId={threadId} />
      </div>
    </div>
  );
}
