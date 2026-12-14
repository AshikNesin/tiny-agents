import { useParams } from "react-router-dom";
import { TaskCode } from "./TaskCode";

export function CodeThreadPage() {
  const { threadId = "" } = useParams();
  return <TaskCode key={threadId} threadId={threadId} page />;
}
