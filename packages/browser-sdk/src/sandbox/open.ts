import type { Sandbox } from "@tiny-agents/sandbox-sdk";
import { browserOf, type Browser } from "../browser";
import { viewportOf, type BrowserViewport } from "../open";
import type { BrowserPhase } from "../session";
import { createRemoteCdpTransport } from "./remote-cdp";

export interface OpenSandboxBrowserOptions extends BrowserViewport {
  profile?: string;
  scale?: 1 | 2;
  locale?: string;
  timezone?: string;
  onPhase?: (phase: BrowserPhase) => void;
}

export interface SandboxBrowser extends Browser {
  close(options?: { wipe?: boolean }): Promise<void>;
}

export async function openSandboxBrowser(
  box: Sandbox,
  options: OpenSandboxBrowserOptions = {},
): Promise<SandboxBrowser> {
  const profile = options.profile ?? "default";
  const transport = createRemoteCdpTransport({
    connection: box.connection,
    ...(options.locale ? { locale: options.locale } : {}),
    ...(options.timezone ? { timezone: options.timezone } : {}),
  });
  const session = await transport(profile, {
    ...viewportOf(options),
    scale: options.scale ?? 2,
    ...(options.onPhase ? { onPhase: options.onPhase } : {}),
  });
  let wipe = false;
  const browser = browserOf(
    session,
    session.vnc ? { kind: "vnc", view: session.vnc } : undefined,
    async () => {
      if (wipe) await transport.wipe?.(profile);
    },
  );
  return {
    ...browser,
    close: (closeOptions = {}) => {
      wipe ||= closeOptions.wipe === true;
      return browser.close();
    },
  };
}
