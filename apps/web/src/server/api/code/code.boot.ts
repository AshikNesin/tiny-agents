import { logger } from "@groot/core/logger";
import { notificationService } from "@groot/core/notification/notification.service";
import type { HarnessInstance } from "@tiny-agents/code/server";
import { app } from "../../app-root";
import type { DeliveryRuntime } from "../bots/bots.delivery";
import { deliverHandoffFinish } from "./code.bots";
import { finishTurn } from "./code.finish";
import { createCodeHub, setCodeHub } from "./code.hub";
import { buildHarnesses } from "./code.registry";
import { startCodeWatcher } from "./code.watcher";

export function startCode(
  runtime: DeliveryRuntime,
  options: { extra?: HarnessInstance[] } = {},
): () => void {
  const instances = buildHarnesses({ extra: options.extra ?? app().codeHarnesses });
  const hub = setCodeHub(createCodeHub({ instances }))!;
  const stopWatcher = startCodeWatcher({
    hub,
    deliver: (finish) => deliverHandoffFinish(runtime, finish),
    notify: (notification) => notificationService.notify(notification),
    finish: (threadId, outcome) => finishTurn(hub, threadId, outcome),
  });
  hub.start();
  if (instances.length) {
    logger.info(`Code: ${instances.map((i) => i.label).join(", ")}`);
  }
  return () => {
    stopWatcher();
    setCodeHub(undefined);
  };
}
