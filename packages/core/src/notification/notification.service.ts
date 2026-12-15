import { Boom } from "@groot/core/errors";
import { env } from "@groot/core/env";
import { logger } from "@groot/core/logger";
import { createDbLogStore, type NotificationLogStore } from "./notification.log";
import {
  createKvSettingsStore,
  notificationSettingsSchema,
  quietRemainingMs,
  type NotificationSettings,
  type NotificationSettingsStore,
} from "./notification.settings";
import type {
  ChannelQuota,
  Notification,
  NotificationChannel,
  NotificationEventDef,
  NotificationPriority,
  OutgoingMessage,
  SendFailureReason,
  SendResult,
} from "./notifier";
import { createPushoverChannel } from "./pushover";
import { clamp, plainText, shapeMessage, shapeTitle } from "./scrub";

export type ChannelState =
  | "not_configured"
  | "unknown"
  | "connected"
  | "invalid_credentials"
  | "over_quota";

export interface NotificationStatus {
  channel: string;
  state: ChannelState;
  requiredEnv: string[];
  devices: string[];
  quota?: { limit: number; remaining: number; reset: string };
  lastError?: { reason: string; detail?: string; at: string };
  checkedAt?: string;
}

export type TestResult =
  | { ok: true; providerId: string }
  | { ok: false; reason: SendFailureReason | "not_configured"; detail?: string };

export interface NotificationServiceOptions {
  channel: NotificationChannel;
  log: NotificationLogStore;
  settings: NotificationSettingsStore;
  origin: () => string | undefined;
  requiredEnv?: string[];
  now?: () => number;
  retryDelaysMs?: readonly number[];
  random?: () => number;
}

export const CORE_EVENTS: NotificationEventDef[] = [
  {
    event: "system.started",
    label: "App started",
    description: "A silent ping when the server boots in production.",
    category: "system",
    defaultEnabled: false,
  },
];

const DEFAULT_RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000];
const MAX_CONCURRENT = 2;
const DEFAULT_DEDUPE_SECONDS = 24 * 60 * 60;
const SETTINGS_CACHE_MS = 10_000;
const TEST_INTERVAL_MS = 10_000;
const LOG_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const URL_MAX = 512;
const QUOTA_WARN_SHARE = 0.1;

interface Channel {
  adapter: NotificationChannel;
  requiredEnv: string[];
  state: ChannelState;
  devices: string[];
  quota?: ChannelQuota;
  quotaWarned: boolean;
  overQuotaUntil: number;
  lastError?: NotificationStatus["lastError"];
  checkedAt?: Date;
  lastTestAt: number;
}

interface Accepted {
  n: Notification;
  logId: string;
  priority: NotificationPriority;
  acceptedAt: number;
  channel: Channel;
}

interface Delivery {
  logIds: string[];
  tag?: string;
  message: OutgoingMessage;
  botId?: string;
  attempts: number;
  unthrottled?: boolean;
  channel: Channel;
}

interface Bucket {
  items: Accepted[];
  timer: ReturnType<typeof setTimeout>;
}

const maxPriority = (items: readonly Accepted[]) =>
  items.reduce<NotificationPriority>(
    (max, item) => (item.priority > max ? item.priority : max),
    -2,
  );

function nextQuotaReset(now: number): Date {
  const at = new Date(now);
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1, 6));
}

export class NotificationService {
  readonly #channels: Channel[] = [];
  readonly #log: NotificationLogStore;
  readonly #settingsStore: NotificationSettingsStore;
  readonly #origin: () => string | undefined;
  readonly #now: () => number;
  readonly #retryDelays: readonly number[];
  readonly #random: () => number;
  readonly #events = new Map<string, NotificationEventDef>();

  #settingsCache: { value: NotificationSettings; at: number } | undefined;
  #settingsGeneration = 0;
  #warnedUnconfigured = false;

  readonly #recent = new Map<string, number>();
  readonly #cancelled = new Map<string, number>();
  readonly #dispatched = new Map<string, { at: number; channel: Channel }>();
  readonly #buckets = new Map<string, Bucket>();
  #held: Accepted[] = [];
  #heldTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #queue: Delivery[] = [];
  #active = 0;
  #sends: { at: number; botId?: string }[] = [];
  #suppressed = 0;
  #suppressedTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #timers = new Set<ReturnType<typeof setTimeout>>();
  #pruneTimer: ReturnType<typeof setInterval> | undefined;
  #stopped = false;

  constructor(options: NotificationServiceOptions) {
    this.#log = options.log;
    this.#settingsStore = options.settings;
    this.#origin = options.origin;
    this.#now = options.now ?? Date.now;
    this.#retryDelays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
    this.#random = options.random ?? Math.random;
    this.addChannel(options.channel, options.requiredEnv);
    this.defineEvents(CORE_EVENTS);
  }

  addChannel(adapter: NotificationChannel, requiredEnv: string[] = []): () => void {
    const channel: Channel = {
      adapter,
      requiredEnv,
      state: "unknown",
      devices: [],
      quotaWarned: false,
      overQuotaUntil: 0,
      lastTestAt: 0,
    };
    this.#channels.push(channel);
    return () => {
      const at = this.#channels.indexOf(channel);
      if (at > 0) this.#channels.splice(at, 1);
    };
  }

  defineEvents(defs: readonly NotificationEventDef[]): void {
    for (const def of defs) this.#events.set(def.event, def);
  }

  events(): NotificationEventDef[] {
    return [...this.#events.values()];
  }

  async getSettings(): Promise<NotificationSettings> {
    return this.#resolved(await this.#settings());
  }

  forgetSettings(): void {
    this.#settingsGeneration += 1;
    this.#settingsCache = undefined;
  }

  async saveSettings(input: unknown): Promise<NotificationSettings> {
    const parsed = notificationSettingsSchema.safeParse(input);
    if (!parsed.success) {
      throw Boom.badRequest("Invalid notification settings", parsed.error.issues);
    }
    const value = parsed.data;
    for (const def of this.#events.values()) if (def.locked) delete value.events[def.event];
    await this.#settingsStore.save(value);
    this.#settingsGeneration += 1;
    this.#settingsCache = { value, at: this.#now() };
    return this.#resolved(value);
  }

  async #settings(): Promise<NotificationSettings> {
    const cached = this.#settingsCache;
    if (cached && this.#now() - cached.at < SETTINGS_CACHE_MS) return cached.value;
    const generation = this.#settingsGeneration;
    const value = await this.#settingsStore.load();
    if (generation === this.#settingsGeneration) this.#settingsCache = { value, at: this.#now() };
    return value;
  }

  #deliveringTo(settings: NotificationSettings): Channel | undefined {
    const choice = settings.deliverTo;
    if (choice === "off") return undefined;
    if (choice !== "auto") return this.#channel(choice);
    const [builtIn, ...others] = this.#channels;
    const ready = others.find((channel) => channel.adapter.configured());
    if (ready) return ready;
    return builtIn.adapter.configured() ? builtIn : (others[0] ?? builtIn);
  }

  #resolved(settings: NotificationSettings): NotificationSettings {
    if (settings.deliverTo !== "auto") return settings;
    const to = this.#deliveringTo(settings)?.adapter.id;
    return { ...settings, deliverTo: to === "webpush" || to === "pushover" ? to : "auto" };
  }

  #channel(id: string): Channel | undefined {
    return this.#channels.find((channel) => channel.adapter.id === id);
  }

  #require(id: string): Channel {
    const channel = this.#channel(id);
    if (!channel) throw Boom.notFound(`No notification channel "${id}"`);
    return channel;
  }

  notify(n: Notification): void {
    if (this.#stopped) return;
    try {
      if (!this.#channels.some((channel) => channel.adapter.configured())) {
        if (!this.#warnedUnconfigured) {
          this.#warnedUnconfigured = true;
          logger.debug("Push notifications are not configured; skipping");
        }
        return;
      }
      const now = this.#now();
      const windowMs = (n.dedupeSeconds ?? DEFAULT_DEDUPE_SECONDS) * 1000;
      const seen = this.#recent.get(n.dedupeKey);
      if (seen !== undefined && now - seen < windowMs) return;
      this.#recent.set(n.dedupeKey, now);
      if (this.#recent.size > 1000) this.#forgetOld(now);
      void this.#accept(n, now, windowMs).catch((error: unknown) => {
        logger.warn({ error, event: n.event }, "notification.failed");
      });
    } catch (error) {
      logger.warn({ error, event: n.event }, "notification.failed");
    }
  }

  cancel(dedupeKey: string): void {
    if (this.#recent.has(dedupeKey)) this.#cancelled.set(dedupeKey, this.#now());
    const cancelled: string[] = [];
    for (const [key, bucket] of this.#buckets) {
      const keep = bucket.items.filter((item) => {
        if (item.n.dedupeKey !== dedupeKey) return true;
        cancelled.push(item.logId);
        return false;
      });
      bucket.items = keep;
      if (keep.length === 0) {
        clearTimeout(bucket.timer);
        this.#timers.delete(bucket.timer);
        this.#buckets.delete(key);
      }
    }
    this.#held = this.#held.filter((item) => {
      if (item.n.dedupeKey !== dedupeKey) return true;
      cancelled.push(item.logId);
      return false;
    });
    let dropped = false;
    for (let i = this.#queue.length - 1; i >= 0; i--) {
      const delivery = this.#queue[i]!;
      if (delivery.tag !== dedupeKey) continue;
      this.#queue.splice(i, 1);
      cancelled.push(...delivery.logIds);
      dropped = true;
    }
    if (cancelled.length > 0) {
      void this.#log
        .update(cancelled, { status: "cancelled" })
        .catch((error: unknown) => logger.warn({ error }, "notification log update failed"));
    }
    const sent = this.#dispatched.get(dedupeKey);
    this.#dispatched.delete(dedupeKey);
    if (sent && !dropped && sent.channel.adapter.dismiss) {
      void sent.channel.adapter
        .dismiss(dedupeKey)
        .catch((error: unknown) => logger.warn({ error }, "notification dismiss failed"));
    }
  }

  async #accept(n: Notification, now: number, windowMs: number): Promise<void> {
    const settings = await this.#settings();
    const channel = this.#deliveringTo(settings);
    if (!channel?.adapter.configured()) return;
    const def = this.#events.get(n.event);
    const enabled = def?.locked || (settings.events[n.event] ?? def?.defaultEnabled ?? true);
    const row = {
      event: n.event,
      category: n.category,
      channel: channel.adapter.id,
      dedupeKey: n.dedupeKey,
      botId: n.botId ?? null,
      title: shapeTitle(n.title),
      url: n.path ?? null,
      priority: n.priority,
    };
    if (!enabled) {
      await this.#log.create({ ...row, status: "suppressed", reason: "disabled" });
      return;
    }
    if (await this.#log.hasRecent(n.dedupeKey, new Date(now - windowMs))) return;

    const blocked = this.#blockedReason(channel, now);
    if (blocked) {
      await this.#log.create({ ...row, status: "suppressed", reason: blocked });
      return;
    }

    let priority = n.priority;
    const quietMs = quietRemainingMs(new Date(now), settings.quietHours);
    if (quietMs > 0) {
      if (n.category === "notify") {
        const logId = await this.#log.create({ ...row, status: "queued", reason: "quiet_hours" });
        if (this.#cancelled.delete(n.dedupeKey)) {
          await this.#log.update([logId], { status: "cancelled" });
          return;
        }
        this.#hold({ n, logId, priority, acceptedAt: now, channel }, quietMs);
        return;
      }
      if (n.category === "needs_input" && !settings.quietHours.urgentBypass) {
        priority = -1;
      }
      if (n.category === "security") priority = 1;
    }

    const logId = await this.#log.create({ ...row, priority, status: "queued" });
    if (this.#cancelled.delete(n.dedupeKey)) {
      await this.#log.update([logId], { status: "cancelled" });
      return;
    }
    const accepted: Accepted = { n, logId, priority, acceptedAt: now, channel };
    if (n.coalesce && settings.coalesceSeconds > 0) {
      this.#coalesce(accepted, settings.coalesceSeconds * 1000);
      return;
    }
    await this.#dispatch([accepted], settings);
  }

  #blockedReason(channel: Channel, now: number): "invalid_credentials" | "over_quota" | undefined {
    if (channel.state === "invalid_credentials") return "invalid_credentials";
    if (channel.overQuotaUntil > now) return "over_quota";
    if (channel.state === "over_quota") channel.state = "unknown";
    return undefined;
  }

  #coalesce(item: Accepted, windowMs: number): void {
    const key = `${item.channel.adapter.id}\0${item.n.coalesce!.key}`;
    const bucket = this.#buckets.get(key);
    if (bucket) {
      bucket.items.push(item);
      return;
    }
    const timer = this.#later(windowMs, async () => {
      this.#buckets.delete(key);
      const items = created.items;
      if (items.length === 0) return;
      await this.#dispatch(items, await this.#settings());
    });
    const created: Bucket = { items: [item], timer };
    this.#buckets.set(key, created);
  }

  #hold(item: Accepted, quietMs: number): void {
    this.#held.push(item);
    if (this.#heldTimer) return;
    this.#heldTimer = this.#later(quietMs, async () => {
      this.#heldTimer = undefined;
      const now = this.#now();
      const held = this.#held;
      this.#held = [];
      const expired = held.filter(
        (item) =>
          item.n.ttlSeconds !== undefined && item.acceptedAt + item.n.ttlSeconds * 1000 <= now,
      );
      const live = held.filter((item) => !expired.includes(item));
      if (expired.length > 0) {
        await this.#log.update(
          expired.map((item) => item.logId),
          { status: "suppressed", reason: "quiet_hours" },
        );
      }
      if (live.length === 0) return;
      const settings = await this.#settings();
      for (const channel of new Set(live.map((item) => item.channel))) {
        await this.#digest(
          live.filter((item) => item.channel === channel),
          settings,
        );
      }
    });
  }

  async #digest(items: Accepted[], settings: NotificationSettings): Promise<void> {
    if (items.length === 1) {
      await this.#dispatch(items, settings);
      return;
    }
    const titles = items.map((item) => shapeTitle(item.n.title)).join(" · ");
    await this.#dispatch(items, settings, {
      title: `${items.length} updates during quiet hours`,
      message: titles,
      path: "/",
    });
  }

  async #dispatch(
    items: readonly Accepted[],
    settings: NotificationSettings,
    summary?: { title: string; message: string; path?: string },
  ): Promise<void> {
    const first = items[0];
    const now = this.#now();
    this.#sends = this.#sends.filter((send) => now - send.at < 60 * 60_000);
    const botId = first.n.botId;
    const perBot = botId
      ? this.#sends.filter((send) => send.botId === botId && now - send.at < 60_000).length
      : 0;
    const logIds = items.map((item) => item.logId);
    if (
      this.#sends.length >= settings.throttle.perHour ||
      (botId !== undefined && perBot >= settings.throttle.perBotPerMinute)
    ) {
      await this.#log.update(logIds, { status: "suppressed", reason: "throttled" });
      logger.info({ event: first.n.event, count: items.length }, "notification.suppressed");
      this.#noteSuppressed(items.length, now, perBot >= settings.throttle.perBotPerMinute);
      return;
    }
    this.#sends.push({ at: now, botId });

    let title = summary?.title;
    let message = summary?.message;
    if (!summary && items.length > 1 && first.n.coalesce) {
      ({ title, message } = first.n.coalesce.summarize(items.map((item) => item.n)));
    }
    title = shapeTitle(title ?? first.n.title);
    message = shapeMessage(message ?? first.n.message) || title;
    if (title !== shapeTitle(first.n.title)) await this.#log.update(logIds, { title });
    const path = summary ? summary.path : first.n.path;
    const ttls = items.map((item) => item.n.ttlSeconds);
    const ttlSeconds = ttls.every((ttl) => ttl !== undefined)
      ? Math.max(...(ttls as number[]))
      : undefined;
    const single = items.length === 1 && !summary;
    const tag = single
      ? (first.n.tag ?? first.n.dedupeKey)
      : summary
        ? `digest:${first.logId}`
        : `batch:${first.n.coalesce?.key ?? first.logId}`;
    if (single) this.#dispatched.set(tag, { at: now, channel: first.channel });
    this.#enqueue({
      logIds,
      botId,
      attempts: 0,
      channel: first.channel,
      ...(single ? { tag } : {}),
      message: {
        title,
        message,
        ...this.#link(path, summary ? undefined : first.n.urlTitle),
        priority: maxPriority(items),
        ttlSeconds,
        device: settings.device || undefined,
        id: first.logId,
        tag,
        event: single ? first.n.event : summary ? "notify.digest" : first.n.event,
        category: first.n.category,
        ...(path ? { path } : {}),
        ...(single && first.n.actions ? { actions: first.n.actions } : {}),
      },
    });
  }

  #link(path: string | undefined, urlTitle: string | undefined) {
    const origin = this.#origin()?.trim().replace(/\/+$/, "");
    if (!origin || !path) return {};
    const url = `${origin}${path.startsWith("/") ? path : `/${path}`}`;
    if (url.length > URL_MAX) return {};
    return { url, urlTitle: urlTitle ? clamp(plainText(urlTitle), 100) : undefined };
  }

  #noteSuppressed(count: number, now: number, perBot: boolean): void {
    this.#suppressed += count;
    if (this.#suppressedTimer) return;
    const oldest = this.#sends[0]?.at ?? now;
    const delay = perBot ? 60_000 : Math.max(60_000, oldest + 60 * 60_000 - now);
    this.#suppressedTimer = this.#later(delay, async () => {
      this.#suppressedTimer = undefined;
      const suppressed = this.#suppressed;
      this.#suppressed = 0;
      if (suppressed === 0) return;
      const settings = await this.#settings();
      const channel = this.#deliveringTo(settings);
      if (!channel?.adapter.configured()) return;
      const title = `${suppressed} notification${suppressed === 1 ? "" : "s"} suppressed`;
      const logId = await this.#log.create({
        event: "notify.suppressed",
        category: "system",
        channel: channel.adapter.id,
        dedupeKey: `suppressed:${this.#now()}`,
        title,
        url: "/settings",
        priority: 0,
        status: "queued",
      });
      this.#enqueue({
        logIds: [logId],
        attempts: 0,
        unthrottled: true,
        channel,
        message: {
          title,
          message: "Too many notifications in a short time. See Settings → Notifications.",
          ...this.#link("/settings", "Open settings"),
          priority: 0,
          device: settings.device || undefined,
        },
      });
    });
  }

  #enqueue(delivery: Delivery): void {
    this.#queue.push(delivery);
    this.#pump();
  }

  #pump(): void {
    while (!this.#stopped && this.#active < MAX_CONCURRENT && this.#queue.length > 0) {
      const delivery = this.#queue.shift()!;
      this.#active += 1;
      void this.#deliver(delivery)
        .catch((error: unknown) => logger.warn({ error }, "notification.failed"))
        .finally(() => {
          this.#active -= 1;
          this.#pump();
        });
    }
  }

  async #deliver(delivery: Delivery): Promise<void> {
    delivery.attempts += 1;
    const result = await this.#send(delivery.channel, delivery.message);
    if (result.ok) {
      this.#onSent(delivery.channel, result);
      await this.#log.update(delivery.logIds, {
        status: "sent",
        reason: null,
        providerId: result.providerId,
        attempts: delivery.attempts,
        sentAt: new Date(this.#now()),
      });
      logger.info(
        { attempts: delivery.attempts, providerId: result.providerId },
        "notification.sent",
      );
      return;
    }
    if (result.retryable && delivery.attempts <= this.#retryDelays.length) {
      await this.#log.update(delivery.logIds, {
        attempts: delivery.attempts,
        reason: result.reason,
      });
      const base = this.#retryDelays[delivery.attempts - 1];
      const delay = Math.round(base * (0.8 + this.#random() * 0.4));
      this.#later(delay, async () => this.#enqueue(delivery));
      return;
    }
    this.#onFailed(delivery.channel, result);
    await this.#log.update(delivery.logIds, {
      status: "failed",
      reason: result.reason,
      attempts: delivery.attempts,
    });
    logger.warn(
      { reason: result.reason, detail: result.detail, attempts: delivery.attempts },
      "notification.failed",
    );
  }

  async #send(channel: Channel, message: OutgoingMessage): Promise<SendResult> {
    try {
      return await channel.adapter.send(message);
    } catch (error) {
      return { ok: false, retryable: true, reason: "transient", detail: (error as Error).name };
    }
  }

  #onSent(channel: Channel, result: Extract<SendResult, { ok: true }>): void {
    if (channel.state !== "connected") channel.state = "connected";
    if (!result.quota) return;
    channel.quota = result.quota;
    const { limit, remaining } = result.quota;
    if (limit <= 0) return;
    if (remaining / limit >= QUOTA_WARN_SHARE) {
      channel.quotaWarned = false;
      return;
    }
    if (channel.quotaWarned) return;
    channel.quotaWarned = true;
    this.notify({
      event: "notify.quota_low",
      category: "system",
      title: "Pushover quota running low",
      message: `${remaining} of ${limit} messages left this month.`,
      path: "/settings",
      urlTitle: "Open settings",
      priority: 0,
      dedupeKey: `quota-low:${result.quota.reset.toISOString()}`,
    });
  }

  #onFailed(channel: Channel, result: Extract<SendResult, { ok: false }>): void {
    channel.lastError = {
      reason: result.reason,
      detail: result.detail,
      at: new Date(this.#now()).toISOString(),
    };
    if (result.reason === "invalid_credentials") channel.state = "invalid_credentials";
    if (result.reason === "over_quota") {
      channel.state = "over_quota";
      channel.overQuotaUntil = (result.resetAt ?? nextQuotaReset(this.#now())).getTime();
    }
  }

  status(id = this.#channels[0]!.adapter.id): NotificationStatus {
    const channel = this.#require(id);
    return {
      channel: channel.adapter.id,
      state: channel.adapter.configured() ? channel.state : "not_configured",
      requiredEnv: channel.requiredEnv,
      devices: channel.devices,
      ...(channel.quota
        ? {
            quota: {
              limit: channel.quota.limit,
              remaining: channel.quota.remaining,
              reset: channel.quota.reset.toISOString(),
            },
          }
        : {}),
      ...(channel.lastError ? { lastError: channel.lastError } : {}),
      ...(channel.checkedAt ? { checkedAt: channel.checkedAt.toISOString() } : {}),
    };
  }

  async validate(id = this.#channels[0]!.adapter.id): Promise<NotificationStatus> {
    const channel = this.#require(id);
    if (!channel.adapter.configured()) {
      channel.state = "not_configured";
      channel.devices = [];
      channel.checkedAt = undefined;
      channel.lastError = undefined;
      channel.quota = undefined;
      channel.overQuotaUntil = 0;
      channel.quotaWarned = false;
      return this.status(id);
    }
    const settings = await this.#settings();
    const result = await channel.adapter.validate(settings.device || undefined);
    const checkedAt = new Date(this.#now());
    channel.checkedAt = checkedAt;
    if (result.ok) {
      channel.state = channel.overQuotaUntil > this.#now() ? "over_quota" : "connected";
      channel.devices = result.devices;
      channel.lastError = undefined;
    } else {
      channel.lastError = {
        reason: result.reason,
        detail: result.detail,
        at: checkedAt.toISOString(),
      };
      channel.state = result.reason === "invalid_credentials" ? "invalid_credentials" : "unknown";
    }
    const quota = await channel.adapter.quota().catch(() => undefined);
    if (quota) channel.quota = quota;
    return this.status(id);
  }

  async sendTest(id = this.#channels[0]!.adapter.id): Promise<TestResult> {
    const channel = this.#require(id);
    if (!channel.adapter.configured()) {
      channel.state = "not_configured";
      return { ok: false, reason: "not_configured" };
    }
    const now = this.#now();
    if (now - channel.lastTestAt < TEST_INTERVAL_MS) {
      throw Boom.tooManyRequests("Wait a few seconds before sending another test");
    }
    channel.lastTestAt = now;
    const settings = await this.#settings();
    const title = "Test notification";
    const logId = await this.#log.create({
      event: "notify.test",
      category: "system",
      channel: channel.adapter.id,
      dedupeKey: `test:${now}`,
      title,
      url: "/settings",
      priority: 0,
      status: "queued",
    });
    const result = await this.#send(channel, {
      title,
      message: "Notifications are working.",
      ...this.#link("/settings", "Open settings"),
      priority: 0,
      device: settings.device || undefined,
      id: logId,
      tag: `test:${now}`,
      event: "notify.test",
      category: "system",
      path: "/settings",
    });
    if (result.ok) {
      this.#onSent(channel, result);
      await this.#log.update([logId], {
        status: "sent",
        providerId: result.providerId,
        attempts: 1,
        sentAt: new Date(this.#now()),
      });
      return { ok: true, providerId: result.providerId };
    }
    this.#onFailed(channel, result);
    await this.#log.update([logId], { status: "failed", reason: result.reason, attempts: 1 });
    return { ok: false, reason: result.reason, detail: result.detail };
  }

  recent(limit = 50) {
    return this.#log.list(Math.min(Math.max(limit, 1), 200));
  }

  start(): void {
    this.#stopped = false;
    for (const channel of this.#channels) {
      if (!channel.adapter.configured()) {
        channel.state = "not_configured";
        continue;
      }
      void this.validate(channel.adapter.id).catch((error: unknown) =>
        logger.warn({ error }, "Notification channel validation failed"),
      );
    }
    const prune = () =>
      void this.#log
        .prune(new Date(this.#now() - LOG_RETENTION_MS))
        .catch((error: unknown) => logger.warn({ error }, "Notification log prune failed"));
    prune();
    this.#pruneTimer = setInterval(prune, PRUNE_INTERVAL_MS);
    this.#pruneTimer.unref?.();
  }

  stop(): void {
    this.#stopped = true;
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers.clear();
    if (this.#pruneTimer) clearInterval(this.#pruneTimer);
    this.#buckets.clear();
    this.#held = [];
    this.#heldTimer = undefined;
    this.#suppressedTimer = undefined;
    this.#queue.length = 0;
  }

  #later(delayMs: number, run: () => Promise<void>): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      this.#timers.delete(timer);
      if (this.#stopped) return;
      void run().catch((error: unknown) => logger.warn({ error }, "notification.failed"));
    }, delayMs);
    timer.unref?.();
    this.#timers.add(timer);
    return timer;
  }

  #forgetOld(now: number): void {
    for (const [key, at] of this.#recent) {
      if (now - at >= DEFAULT_DEDUPE_SECONDS * 1000) this.#recent.delete(key);
    }
    for (const [key, at] of this.#cancelled) {
      if (now - at >= 60 * 60_000) this.#cancelled.delete(key);
    }
    for (const [tag, sent] of this.#dispatched) {
      if (now - sent.at >= DEFAULT_DEDUPE_SECONDS * 1000) this.#dispatched.delete(tag);
    }
  }
}

export interface PushoverCredentials {
  token: string | undefined;
  user: string | undefined;
}

let pushoverCredentials = (): PushoverCredentials => ({
  token: env.PUSHOVER_API_TOKEN,
  user: env.PUSHOVER_USER_KEY,
});

export function readPushoverCredentials(read: () => PushoverCredentials): void {
  pushoverCredentials = read;
}

export const notificationService = new NotificationService({
  channel: createPushoverChannel({
    token: () => pushoverCredentials().token,
    user: () => pushoverCredentials().user,
  }),
  log: createDbLogStore(),
  settings: createKvSettingsStore(),
  origin: () => env.ORIGIN,
  requiredEnv: ["PUSHOVER_API_TOKEN", "PUSHOVER_USER_KEY"],
});
