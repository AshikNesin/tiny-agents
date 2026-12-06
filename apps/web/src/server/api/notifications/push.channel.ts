import { env } from "@groot/core/env";
import { logger } from "@groot/core/logger";
import {
  notificationService,
  type NotificationService,
} from "@groot/core/notification/notification.service";
import { createWebPushChannel } from "@groot/core/notification/webpush";
import type { VapidKeys } from "@groot/core/notification/webpush.crypto";
import {
  pushFetch,
  pushSubscriptionStore,
  refreshActiveDevices,
  revokeAllDevices,
} from "./push.store";
import { vapidKeys } from "./push.vapid";

export function vapidSubject(): string {
  const origin = env.ORIGIN?.trim().replace(/\/+$/, "");
  return origin?.startsWith("https://") ? origin : "mailto:owner@tiny-agents.invalid";
}

export function serverVapidKeys(): Promise<VapidKeys> {
  return vapidKeys(() =>
    revokeAllDevices("The server's push key changed; open the app to register again"),
  );
}

export function attachWebPush(service: NotificationService = notificationService): () => void {
  const detach = service.addChannel(
    createWebPushChannel({
      store: pushSubscriptionStore,
      keys: () =>
        serverVapidKeys().catch((error: unknown) => {
          logger.warn({ error }, "Web Push keys unavailable");
          return undefined;
        }),
      subject: vapidSubject,
      fetch: pushFetch,
    }),
  );
  void refreshActiveDevices().catch((error: unknown) =>
    logger.warn({ error }, "Counting push devices failed"),
  );
  return detach;
}
