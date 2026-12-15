import type { ResolvedTheme } from "@groot/shell/lib/theme";

const THEME_COLOR: Record<ResolvedTheme, string> = {
  light: "#ffffff",
  dark: "#0e0e0e",
};

export function syncThemeColor(resolvedTheme: ResolvedTheme): void {
  if (typeof document === "undefined") return;
  const color = THEME_COLOR[resolvedTheme];
  const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
  const primary = metas[0] ?? document.createElement("meta");
  primary.name = "theme-color";
  primary.removeAttribute("media");
  primary.content = color;
  if (!primary.isConnected) document.head.append(primary);
  for (const extra of metas.slice(1)) extra.remove();
}

function ignoreRegistrationFailure(_error: unknown) {}

export function registerServiceWorker(): void {
  if (typeof window === "undefined" || typeof navigator === "undefined") return;
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  void navigator.serviceWorker
    .register("/sw.js", { scope: "/", updateViaCache: "none" })
    .catch(ignoreRegistrationFailure);
}

const NAVIGATE_MESSAGE = "tiny-agents:navigate";

export function inAppPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}

export function onNotificationNavigate(go: (path: string) => void): () => void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => {};
  const listener = (event: MessageEvent) => {
    const data: unknown = event.data;
    if (!data || typeof data !== "object") return;
    const message = data as { type?: unknown; path?: unknown };
    if (message.type !== NAVIGATE_MESSAGE) return;
    const path = inAppPath(message.path);
    if (path) go(path);
  };
  navigator.serviceWorker.addEventListener("message", listener);
  return () => navigator.serviceWorker.removeEventListener("message", listener);
}
