import {
  File,
  FileCode2,
  FileImage,
  FileText,
  GitBranch,
  Globe,
  Image,
  PanelRightOpen,
} from "lucide-react";
import { Button } from "@groot/ui/button";
import { monoClass } from "@groot/ui/typography";
import { Card } from "@groot/ui/card";
import { cn } from "@groot/ui/lib/utils";
import type { ChatToolCall } from "../../../client/lib/chat-types";
import { useArtifactPanel } from "./store";

export const ARTIFACT_ICONS: Record<string, typeof FileText> = {
  markdown: FileText,
  code: FileCode2,
  html: Globe,
  svg: Image,
  mermaid: GitBranch,
  image: FileImage,
  file: File,
};

export function ArtifactCard({
  call,
}: {
  call: ChatToolCall & { artifact: NonNullable<ChatToolCall["artifact"]> };
}) {
  const { artifact } = call;
  const show = useArtifactPanel((s) => s.show);
  const Icon = ARTIFACT_ICONS[artifact.kind] ?? FileText;
  return (
    <Card
      className="w-full max-w-xl flex-row items-center gap-3 rounded-2xl border border-border px-4 py-3 ring-0"
      data-testid="artifact-card"
    >
      <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{artifact.title}</p>
        <p className={cn("text-muted-foreground truncate text-xs", monoClass)}>
          {artifact.kind} · v{artifact.seq} {artifact.seq === 1 ? "created" : "updated"}
        </p>
      </div>
      <Button
        size="sm"
        variant="outline"
        onClick={(event) =>
          show({ artifactId: artifact.id, seq: artifact.seq }, event.currentTarget)
        }
      >
        Open
        <PanelRightOpen />
      </Button>
    </Card>
  );
}
