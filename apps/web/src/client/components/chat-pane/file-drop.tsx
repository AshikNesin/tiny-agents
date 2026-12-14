import { useRef, useState, type DragEvent, type RefObject } from "react";
import { Paperclip } from "lucide-react";
import type { ChatComposerHandle } from "../ChatComposer";

export function useFileDrop(enabled: boolean, composerRef: RefObject<ChatComposerHandle | null>) {
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const isFileDrag = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const dropHandlers = enabled
    ? {
        onDragEnter: (e: DragEvent) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          dragDepth.current += 1;
          setDragging(true);
        },
        onDragOver: (e: DragEvent) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        },
        onDragLeave: (e: DragEvent) => {
          if (!isFileDrag(e)) return;
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        },
        onDrop: (e: DragEvent) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          if (e.dataTransfer.files.length > 0)
            composerRef.current?.stageFiles(e.dataTransfer.files);
        },
      }
    : {};
  return { dragging, dropHandlers };
}

export function DropOverlay() {
  return (
    <div
      className="border-input bg-background/90 text-muted-foreground pointer-events-none absolute inset-2 z-30 flex items-center justify-center gap-2 rounded-2xl border border-dashed text-sm"
      data-testid="drop-overlay"
    >
      <Paperclip className="size-4" />
      Drop files to attach
    </div>
  );
}
