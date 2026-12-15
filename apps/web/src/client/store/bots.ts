import { create } from "zustand";
import { toast } from "sonner";
import { botStreams, type Bot, type BotListEntry } from "../../shared/api/bots";
import type { CatalogModel, ProviderSummary } from "../../shared/api/models";
import { botsApi } from "../lib/bots-api";
import { subscribeSse } from "../lib/sse";
import type { EventsFeedEvent } from "../lib/chat-types";
import { errorMessage } from "../lib/errors";
import { chatSessions } from "./chats";
import { latestList } from "../lib/latest-list";
import { DELETE_HOLD_MS, holdDelete, isHeld } from "../lib/held-delete";
import { apiClient } from "@groot/shell/lib/api";

const heldKey = (id: string) => `bot:${id}`;

interface ConnectionLive {
  status: string;
  error?: string;
}

interface BotsState {
  bots: BotListEntry[];
  botsLoaded: boolean;
  loading: boolean;
  error: string | null;
  canAnswer: boolean;
  modelsLoaded: boolean;
  modelsFailed: boolean;
  providers: ProviderSummary[];
  defaultModel?: string;
  models: CatalogModel[];
  fullBots: Record<string, Bot>;
  connections: Record<string, ConnectionLive>;

  loadBots: (options?: { join?: boolean }) => Promise<BotListEntry[]>;
  loadModels: (options?: { join?: boolean }) => Promise<void>;
  refreshBotsInBackground: () => void;
  markRead: (botId: string) => void;
  togglePin: (botId: string) => Promise<void>;
  setDefault: (botId: string, isDefault: boolean) => Promise<void>;
  loadBot: (botId: string, options?: { fresh?: boolean }) => Promise<Bot>;
  adoptBot: (bot: Bot) => void;
  deleteBot: (bot: Pick<BotListEntry, "id" | "name" | "isDefault">) => void;
  previewName: (botId: string, name: string) => () => void;

  connectActivity: () => void;
  disconnectActivity: () => void;
}

const shownAsTheBotsError = () => undefined;

function unreadReturnsOnTheNextLoad(error: unknown): void {
  console.warn("Could not mark the chat read; the server still lists it as unread", error);
}

let activityConnection: { close(): void } | null = null;
let botsInFlight: Promise<BotListEntry[]> | undefined;
let modelsInFlight: Promise<void> | undefined;
const botInFlight = new Map<string, Promise<Bot>>();
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
const REFRESH_COALESCE_MS = 300;

export type ConnectionChange = Extract<EventsFeedEvent, { type: "connection" }>;
const connectionListeners = new Set<(change: ConnectionChange) => void>();

export function onConnectionChange(listener: (change: ConnectionChange) => void): () => void {
  connectionListeners.add(listener);
  return () => connectionListeners.delete(listener);
}

const tasksListeners = new Set<() => void>();

export function onTasksChanged(listener: () => void): () => void {
  tasksListeners.add(listener);
  return () => tasksListeners.delete(listener);
}

export const useBotsStore = create<BotsState>((set, get) => {
  const list = latestList<BotListEntry>((bots) =>
    set({
      bots: bots.filter((bot) => !isHeld(heldKey(bot.id))),
      botsLoaded: true,
      loading: false,
    }),
  );
  const patchBots = (apply: (bot: BotListEntry) => BotListEntry) => {
    list.patch(apply);
    set((state) => ({ bots: state.bots.map(apply) }));
  };
  const patchBot = (botId: string, fields: Partial<BotListEntry>) =>
    patchBots((bot) => (bot.id === botId ? { ...bot, ...fields } : bot));

  const storeRow = (bot: Bot) => {
    const state = get();
    const known =
      state.fullBots[bot.id]?.conversationId ??
      state.bots.find((entry) => entry.id === bot.id)?.conversationId;
    if (known !== undefined && known !== bot.conversationId) chatSessions.drop(bot.id);
    set((current) => ({ fullBots: { ...current.fullBots, [bot.id]: bot } }));
  };

  const scheduleRefresh = () => {
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      get().refreshBotsInBackground();
    }, REFRESH_COALESCE_MS);
  };

  const readModels = async () => {
    try {
      const { models, defaultModelId, canAnswer, providers } = await botsApi.models();
      set({
        canAnswer,
        modelsLoaded: true,
        modelsFailed: false,
        providers,
        models,
        defaultModel: defaultModelId ?? undefined,
      });
    } catch (error) {
      console.error("Could not load the models; the model list keeps its last value", error);
      set({ modelsFailed: true });
    }
  };

  return {
    bots: [],
    botsLoaded: false,
    loading: false,
    error: null,
    canAnswer: false,
    modelsLoaded: false,
    modelsFailed: false,
    providers: [],
    defaultModel: undefined,
    models: [],
    fullBots: {},
    connections: {},

    loadBots: ({ join = false } = {}) => {
      if (join && botsInFlight) return botsInFlight;
      set({ loading: true, error: null });
      const load = (async () => {
        try {
          return await list.load(() => botsApi.list());
        } catch (error) {
          set({ loading: false, error: errorMessage(error, "Failed to load bots") });
          throw error;
        }
      })();
      botsInFlight = load;
      const done = () => {
        if (botsInFlight === load) botsInFlight = undefined;
      };
      load.then(done, done);
      return load;
    },

    loadModels: ({ join = false } = {}) => {
      if (join && modelsInFlight) return modelsInFlight;
      const load = readModels();
      modelsInFlight = load;
      void load.finally(() => {
        if (modelsInFlight === load) modelsInFlight = undefined;
      });
      return load;
    },

    togglePin: async (botId) => {
      const current = get().bots.find((bot) => bot.id === botId);
      if (!current) return;
      const pinned = current.pinnedAt === null;
      patchBot(botId, { pinnedAt: pinned ? new Date().toISOString() : null });
      try {
        const updated = await botsApi.pin({ params: { id: botId }, body: { pinned } });
        patchBot(botId, { pinnedAt: updated.pinnedAt });
      } catch (error) {
        patchBot(botId, { pinnedAt: current.pinnedAt });
        toast.error(errorMessage(error, "Failed to update pin"));
      }
    },

    setDefault: async (botId, isDefault) => {
      const before = get().bots.find((bot) => bot.isDefault)?.id ?? null;
      const mark = (defaultId: string | null) => {
        patchBots((bot) => ({ ...bot, isDefault: bot.id === defaultId }));
        set((state) => ({
          fullBots: Object.fromEntries(
            Object.entries(state.fullBots).map(([id, bot]) => [
              id,
              { ...bot, isDefault: id === defaultId },
            ]),
          ),
        }));
      };
      mark(isDefault ? botId : before === botId ? null : before);
      try {
        storeRow(await botsApi.setDefault({ params: { id: botId }, body: { isDefault } }));
      } catch (error) {
        mark(before);
        toast.error(errorMessage(error, "Failed to change the default bot"));
        return;
      }
      if (!isDefault || before === botId) return;
      const name = get().bots.find((bot) => bot.id === botId)?.name ?? "This bot";
      toast(`${name} is your default`, {
        action: {
          label: "Undo",
          onClick: () =>
            void (before ? get().setDefault(before, true) : get().setDefault(botId, false)),
        },
      });
    },

    refreshBotsInBackground: () => {
      void get().loadBots().catch(shownAsTheBotsError);
    },

    markRead: (botId) => {
      patchBot(botId, { unread: false });
      void botsApi.read({ params: { id: botId } }).catch(unreadReturnsOnTheNextLoad);
    },

    loadBot: async (botId, { fresh = false } = {}) => {
      const cached = get().fullBots[botId];
      if (cached && !fresh) return cached;
      const pending = botInFlight.get(botId);
      if (pending && !fresh) return pending;
      const load = botsApi.get({ params: { id: botId } }).then((bot) => {
        storeRow(bot);
        return bot;
      });
      botInFlight.set(botId, load);
      const done = () => {
        if (botInFlight.get(botId) === load) botInFlight.delete(botId);
      };
      load.then(done, done);
      return load;
    },

    previewName: (botId, name) => {
      const before = get().bots.find((bot) => bot.id === botId)?.name;
      patchBot(botId, { name });
      return () => {
        if (before !== undefined) patchBot(botId, { name: before });
      };
    },

    adoptBot: (bot) => {
      storeRow(bot);
      get().refreshBotsInBackground();
    },

    deleteBot: (bot) => {
      const hide = () =>
        set((state) => ({ bots: state.bots.filter((entry) => entry.id !== bot.id) }));
      const deleted = () => {
        chatSessions.drop(bot.id);
        set((state) => {
          const fullBots = { ...state.fullBots };
          delete fullBots[bot.id];
          return { fullBots };
        });
        get().refreshBotsInBackground();
        if (!bot.isDefault) return;
        const next = get().bots[0];
        toast("No default bot now", {
          description: "Work no other bot covers waits until you pick one.",
          ...(next
            ? {
                action: {
                  label: `Use ${next.name}`,
                  onClick: () => void get().setDefault(next.id, true),
                },
              }
            : {}),
        });
      };
      const hold = holdDelete(heldKey(bot.id), (closing) => {
        if (closing) {
          void fetch(apiClient.url(`/bots/${encodeURIComponent(bot.id)}`), {
            method: "DELETE",
            credentials: "include",
            keepalive: true,
          });
          return;
        }
        botsApi.remove({ params: { id: bot.id } }).then(deleted, (error: unknown) => {
          toast.error(errorMessage(error, `Failed to delete ${bot.name}`));
          get().refreshBotsInBackground();
        });
      });
      hide();
      toast(`Deleted ${bot.name}`, {
        duration: DELETE_HOLD_MS,
        action: {
          label: "Undo",
          onClick: () => {
            if (hold.undo()) get().refreshBotsInBackground();
          },
        },
      });
    },

    connectActivity: () => {
      if (activityConnection) return;
      activityConnection = subscribeSse(botStreams.events, {
        forLife: true,
        onEvent: (typed) => {
          if (typed.type === "models.changed") {
            void get().loadModels();
            return;
          }
          if (typed.type === "connection") {
            const { id, status, error } = typed;
            set((state) => ({
              connections: {
                ...state.connections,
                [id]: { status, ...(error !== undefined ? { error } : {}) },
              },
            }));
            for (const listener of connectionListeners) listener(typed);
            return;
          }
          if (typed.type === "tasks.changed") {
            for (const listener of tasksListeners) listener();
            scheduleRefresh();
            return;
          }
          if (typed.type === "chat.posted") {
            if (get().bots.some((bot) => bot.conversationId === typed.conversation)) {
              scheduleRefresh();
            }
            return;
          }
          if (typed.type !== "activity") return;
          if (!("conversation" in typed)) {
            const busy = new Set(typed.busy);
            patchBots((bot) => ({ ...bot, replying: busy.has(bot.conversationId) }));
            void get().loadBots({ join: true }).catch(shownAsTheBotsError);
            return;
          }
          const { conversation, approvals, questions } = typed;
          if (!get().bots.some((bot) => bot.conversationId === conversation)) return;
          patchBots((bot) =>
            bot.conversationId === conversation
              ? { ...bot, replying: typed.busy, approvals, questions }
              : bot,
          );
          if (!typed.busy) scheduleRefresh();
        },
      });
    },

    disconnectActivity: () => {
      activityConnection?.close();
      activityConnection = null;
      clearTimeout(refreshTimer);
      refreshTimer = undefined;
    },
  };
});

export type ModelStatus = "ready" | "checking" | "unchecked" | "none" | "down";

export function modelStatus(state: {
  canAnswer: boolean;
  modelsLoaded: boolean;
  modelsFailed: boolean;
  providers: ProviderSummary[];
}): ModelStatus {
  if (state.canAnswer) return "ready";
  if (state.modelsFailed) return "unchecked";
  if (!state.modelsLoaded) return "checking";
  return state.providers.some((provider) => provider.enabled) ? "down" : "none";
}
