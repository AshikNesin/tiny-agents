import { createCdpTransport } from "../open";
import { alreadyClosed } from "../failures";
import type { BrowserSession, OpenBrowserOptions } from "../session";
import { startRelay, type Relay } from "./relay";
import { readMessage } from "./message";

export interface ExtensionLink {
  send(text: string): void;
  onMessage(listener: (text: string) => void): void;
  onClose(listener: () => void): void;
  close(): void;
}

export interface ExtensionDriver {
  id: string;
  label: string;
}

export interface TabEvent {
  event: string;
  driver?: string;
  tabId?: number;
  [field: string]: unknown;
}

export interface ExtensionChrome {
  open(driver: ExtensionDriver, open: OpenBrowserOptions): Promise<BrowserSession>;
  askOwner(driver: string, reason?: string): Promise<void>;
  onHandBack(listener: (driver: string) => void): void;
  onClose(listener: () => void): void;
  close(): void;
}

export const EXTENSION_GONE = "The owner's Chrome is not connected any more.";

interface Pending {
  resolve(result: unknown): void;
  reject(error: Error): void;
}

function oneByOne(receive: (text: string) => void): (text: string) => void {
  const inbox: string[] = [];
  const next = () => {
    receive(inbox[0]!);
    inbox.shift();
    if (inbox.length > 0) setImmediate(next);
  };
  return (text) => {
    inbox.push(text);
    if (inbox.length === 1) setImmediate(next);
  };
}

export function connectExtension(link: ExtensionLink): ExtensionChrome {
  const pending = new Map<number, Pending>();
  const relays = new Map<string, Relay>();
  const handBackListeners: ((driver: string) => void)[] = [];
  const closeListeners: (() => void)[] = [];
  let lastId = 0;
  let gone = false;

  const request = (op: string, params: Record<string, unknown> = {}): Promise<unknown> => {
    if (gone) return Promise.reject(new Error(EXTENSION_GONE));
    lastId += 1;
    const id = lastId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      link.send(JSON.stringify({ id, op, ...params }));
    });
  };

  const receive = (text: string) => {
    const message = readMessage(text);
    if (!message) return;
    if (typeof message.id === "number") {
      const waiting = pending.get(message.id);
      pending.delete(message.id);
      if (typeof message.error === "string") waiting?.reject(new Error(message.error));
      else waiting?.resolve(message.result);
      return;
    }
    if (typeof message.event !== "string") return;
    const event = message as TabEvent;
    if (event.driver !== undefined) relays.get(event.driver)?.receive(event);
    if (event.event !== "handBack" || event.driver === undefined) return;
    for (const listener of handBackListeners) listener(event.driver);
  };

  link.onMessage(oneByOne(receive));

  link.onClose(() => {
    gone = true;
    for (const waiting of pending.values()) waiting.reject(new Error(EXTENSION_GONE));
    pending.clear();
    for (const relay of relays.values()) relay.close();
    relays.clear();
    for (const listener of closeListeners) listener();
  });

  return {
    async askOwner(driver, reason) {
      await request("takeover", { driver, reason: reason ?? null });
    },
    onHandBack: (listener) => handBackListeners.push(listener),
    onClose: (listener) => closeListeners.push(listener),
    close: () => link.close(),
    async open(driver, open) {
      relays.get(driver.id)?.close();
      await request("startDriver", { driver: driver.id, label: driver.label });
      const relay = await startRelay(driver.id, request);
      let ended: Promise<unknown> = Promise.resolve();
      relays.set(driver.id, relay);
      relay.onClose(() => {
        if (relays.get(driver.id) !== relay) return;
        relays.delete(driver.id);
        if (gone) return;
        ended = request("endDriver", { driver: driver.id }).catch(
          alreadyClosed("closing the bot's tabs in the owner's Chrome"),
        );
      });
      try {
        const connect = createCdpTransport({ cdpUrl: relay.url, headers: relay.headers });
        const session = await connect(driver.id, open);
        return {
          ...session,
          async close() {
            await session.close();
            relay.close();
            await ended;
          },
        };
      } catch (error) {
        relay.close();
        throw error;
      }
    },
  };
}
