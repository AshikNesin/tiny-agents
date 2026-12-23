import { readdirSync, readFileSync } from "node:fs";
import { definePlugin, readSlot } from "../../../../packages/plugin/src/index";
import { describe, expect, it } from "vite-plus/test";
import { allNotificationEvents } from "../../../../apps/web/src/server/api/notifications/notifications.list";
import { NotificationEvents } from "../../../../apps/web/src/server/api/notifications/notifications.slot";
import { plugins, type AppPlugin } from "../../../../apps/web/src/server/plugins";

const CORE = "apps/web/src/server/api/notifications";

const digest = {
  event: "digest.ready",
  label: "Digest ready",
  description: "The weekly digest is ready.",
  category: "notify",
  defaultEnabled: true,
} as const;

const giving = (id: string, ...events: Parameters<typeof NotificationEvents.give>[0]): AppPlugin =>
  definePlugin({ id, give: [NotificationEvents.give(events)] });

describe("the notification list", () => {
  it("lists the core's and every plugin's events in the order Settings shows them", () => {
    expect(allNotificationEvents().map((def) => def.event)).toEqual([
      "approval.requested",
      "question.asked",
      "credential.requested",
      "input.reminder",
      "bot.message",
      "routine.succeeded",
      "brief.morning",
      "routine.failed",
      "run.failed",
      "run.long_done",
      "task.failed",
      "task.ready",
      "code.update",
      "code.needs_you",
      "self_heal.needs_you",
      "self_heal.fixed",
      "vault.alert",
    ]);
  });

  it("places a plugin's event by its order and leaves the order out of what it lists", () => {
    const listed = allNotificationEvents([giving("digest", { ...digest, order: 15 })]);
    expect(listed.slice(0, 3)).toEqual([
      {
        event: "approval.requested",
        label: "Approval needed",
        description: "A bot wants to run a tool that asks first.",
        category: "needs_input",
        defaultEnabled: true,
      },
      digest,
      {
        event: "question.asked",
        label: "Question asked",
        description: "A bot asked you clarifying questions and is waiting.",
        category: "needs_input",
        defaultEnabled: true,
      },
    ]);
  });

  it("refuses a plugin that redefines a core event", () => {
    const unlocked = { ...digest, event: "vault.alert", order: 1 };
    expect(() => allNotificationEvents([giving("digest", unlocked)])).toThrow(
      'The plugin "digest" defines the notification "vault.alert", which the core already defines.',
    );
  });

  it("refuses two plugins that define one event", () => {
    const one = giving("digest", { ...digest, order: 1 });
    const two = giving("weekly", { ...digest, order: 2 });
    expect(() => allNotificationEvents([one, two])).toThrow(
      'The plugin "weekly" defines the notification "digest.ready", which the plugin "digest" already defines.',
    );
  });
});

describe("the core's notification files", () => {
  it("name no event that a plugin defines", () => {
    const given = readSlot(plugins(), NotificationEvents).flatMap((gift) =>
      gift.value.map((def) => ({ plugin: gift.plugin, event: def.event })),
    );
    expect(given.map((one) => one.event)).toContain("routine.failed");
    const problems = readdirSync(CORE).flatMap((file) => {
      const source = readFileSync(`${CORE}/${file}`, "utf8");
      return given
        .filter((one) => source.includes(`"${one.event}"`))
        .map(
          (one) =>
            `${CORE}/${file} names "${one.event}", which the ${one.plugin} plugin defines. Move the code that sends it into that plugin's folder.`,
        );
    });
    expect(problems).toEqual([]);
  });
});
