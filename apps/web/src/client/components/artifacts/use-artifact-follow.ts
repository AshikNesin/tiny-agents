import { useEffect, useRef } from "react";
import type { ChatMessage } from "../../lib/chat-types";
import { latestArtifactCall } from "../../lib/artifact-view";
import { useArtifactPanel } from "../../store/artifacts";

interface Loaded {
  ids: ReadonlySet<string>;
  newest: number;
}

function newArtifactCall(messages: readonly ChatMessage[], loaded: Loaded) {
  return latestArtifactCall(
    messages.filter((m) => !loaded.ids.has(m.id) && m.createdAt >= loaded.newest),
  );
}

export function useArtifactFollow(messages: readonly ChatMessage[], ready: boolean) {
  const loaded = useRef<Loaded | null>(null);
  const seen = useRef("");
  const show = useArtifactPanel((s) => s.show);

  useEffect(() => {
    if (!ready) return;
    if (loaded.current === null) {
      loaded.current = {
        ids: new Set(messages.map((m) => m.id)),
        newest: Math.max(0, ...messages.map((m) => m.createdAt)),
      };
      return;
    }
    const latest = newArtifactCall(messages, loaded.current);
    const key = latest ? `${latest.id}:${latest.seq}` : "";
    if (!latest || key === seen.current) return;
    seen.current = key;
    show({ artifactId: latest.id, seq: latest.seq });
  }, [ready, messages, show]);
}
