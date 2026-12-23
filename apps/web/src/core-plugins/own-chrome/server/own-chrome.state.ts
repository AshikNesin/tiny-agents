import type { ExtensionChrome } from "@tiny-agents/browser-sdk/extension";

interface ConnectedChrome {
  id: string;
  chrome: ExtensionChrome;
}

export interface OwnChromeState {
  pairing: Map<string, { userId: number; expiresAt: number }>;
  connected: ConnectedChrome[];
  applying: Promise<void>;
}

export const emptyOwnChromeState = (): OwnChromeState => ({
  pairing: new Map(),
  connected: [],
  applying: Promise.resolve(),
});
