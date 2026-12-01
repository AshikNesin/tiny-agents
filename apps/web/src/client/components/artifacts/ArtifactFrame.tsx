import { useEffect, useRef } from "react";
import type { ArtifactKind } from "../../../shared/api/artifacts";
import { ARTIFACT_FRAME_CSP } from "../../../shared/api/artifacts";
import { ARTIFACT_FRAME_URL } from "../../lib/artifacts-api";

function hashContent(kind: ArtifactKind, content: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < content.length; i++) {
    hash ^= content.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${kind}:${hash >>> 0}:${content.length}`;
}

interface ReadyMessage {
  type: unknown;
  nonce?: unknown;
}

function readyMessage(data: unknown): ReadyMessage | undefined {
  return typeof data === "object" && data !== null ? (data as ReadyMessage) : undefined;
}

export function ArtifactFrame({
  kind,
  content,
  title,
}: {
  kind: ArtifactKind;
  content: string;
  title: string;
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const repliedRef = useRef<HTMLIFrameElement | null>(null);
  const frameKey = hashContent(kind, content);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const element = frameRef.current;
      const frame = element?.contentWindow;
      if (!element || !frame || event.source !== frame) return;
      const data = readyMessage(event.data);
      if (!data || data.type !== "artifact.ready") return;
      if (typeof data.nonce !== "string" || data.nonce.length === 0) return;
      if (repliedRef.current === element) return;
      repliedRef.current = element;
      frame.postMessage({ type: "artifact.render", kind, content, nonce: data.nonce }, "*");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [kind, content]);

  return (
    <iframe
      key={frameKey}
      ref={frameRef}
      src={ARTIFACT_FRAME_URL}
      sandbox="allow-scripts"
      csp={ARTIFACT_FRAME_CSP.join("; ")}
      referrerPolicy="no-referrer"
      title={title}
      className="size-full border-0 bg-white"
      data-testid="artifact-frame"
    />
  );
}
