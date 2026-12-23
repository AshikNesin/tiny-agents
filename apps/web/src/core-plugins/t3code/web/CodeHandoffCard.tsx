import { Code2 } from "lucide-react";
import { Card } from "@groot/ui/card";
import type { ChatToolCall } from "../../../client/lib/chat-types";
import { useHandoff } from "./queries";
import { HandoffHeading, HandoffSummary } from "./HandoffSummary";

export function CodeHandoffCard({ handoff }: { handoff: NonNullable<ChatToolCall["code"]> }) {
  const live = useHandoff(handoff.id).latest;
  return (
    <Card
      className="w-full max-w-xl flex-row items-start gap-3 rounded-2xl border border-border px-4 py-3 ring-0"
      data-testid="code-handoff"
    >
      <Code2 className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-muted-foreground text-xs">Coding work</p>
        {live ? (
          <HandoffSummary handoff={live} />
        ) : (
          <HandoffHeading title={handoff.title} repo={handoff.repo} />
        )}
      </div>
    </Card>
  );
}
