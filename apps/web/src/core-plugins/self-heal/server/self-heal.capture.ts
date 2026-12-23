import { addLogForwarder, logger } from "@groot/core/logger";
import {
  newestSamples,
  OWN_COMPONENT,
  sortRecord,
  type Caught,
  type Pending,
} from "./self-heal.catch";
import { saveCaught } from "./self-heal.store";
import { addIgnored } from "./self-heal.settings";

const FLUSH_MS = 15_000;
const HELD_MAX = 200;
const REQUESTS_KEPT = 200;

export interface Capture {
  flush(): Promise<void>;
  stop(): Promise<void>;
}

export function startCapture(build: string | null, flushMs = FLUSH_MS): Capture {
  const log = logger.child({ component: OWN_COMPONENT });
  let held = new Map<string, Pending>();
  let ignored = 0;
  const requests = new Set<string>();

  function save(): void {
    const batch = held;
    held = new Map();
    if (batch.size === 0) return;
    try {
      saveCaught([...batch.values()]);
    } catch (error) {
      log.error({ error, lost: batch.size }, "Self-heal could not save what it caught");
    }
  }

  function hold(caught: Caught): void {
    if (caught.requestId) {
      requests.add(caught.requestId);
      if (requests.size > REQUESTS_KEPT) requests.delete([...requests][0]!);
    }
    const before = held.get(caught.fingerprint);
    if (!before && held.size >= HELD_MAX) {
      ignored += 1;
      return;
    }
    held.set(caught.fingerprint, {
      ...caught,
      urgent: caught.urgent || (before?.urgent ?? false),
      count: (before?.count ?? 0) + 1,
      firstAt: before?.firstAt ?? caught.sample.at,
      lastAt: caught.sample.at,
      samples: newestSamples(before?.samples ?? [], [caught.sample]),
    });
    if (caught.fatal) save();
  }

  const detach = addLogForwarder((record) => {
    const sorted = sortRecord(record, build, (id) => requests.has(id));
    if (sorted.kind === "ignored") ignored += 1;
    if (sorted.kind === "caught") hold(sorted.caught);
  });

  async function flush(): Promise<void> {
    save();
    const count = ignored;
    ignored = 0;
    await addIgnored(count);
  }

  const timer = setInterval(save, flushMs);
  timer.unref?.();

  return {
    flush,
    async stop() {
      detach();
      clearInterval(timer);
      await flush();
    },
  };
}
