import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setDefaultTheme, initTheme, resolveTheme } from "@groot/shell/lib/theme";
import { ShellQueryProvider, createShellQueryClient } from "@groot/shell/lib/query-client";
import { loadOwnerWebPlugins } from "./lib/owner-web-plugins";
import { setOwnerWebPlugins } from "./plugins";
import { registerServiceWorker, syncThemeColor } from "./lib/pwa";
import "@fontsource-variable/inter";
import "@groot/shell/index.css";
import "streamdown/styles.css";
import "./app.css";

window.addEventListener("vite:preloadError", (event) => {
  try {
    if (sessionStorage.getItem("chunk-reload") === "1") return;
    sessionStorage.setItem("chunk-reload", "1");
  } catch {
    return;
  }
  event.preventDefault();
  window.location.reload();
});
window.setTimeout(() => {
  try {
    sessionStorage.removeItem("chunk-reload");
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}, 10_000);

setDefaultTheme("dark");
syncThemeColor(resolveTheme(initTheme()));
registerServiceWorker();

const queryClient = createShellQueryClient({ mutations: { retry: 1 } });

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element not found");
}

setOwnerWebPlugins(await loadOwnerWebPlugins());
const { default: App } = await import("./App");

createRoot(rootElement).render(
  <StrictMode>
    <ShellQueryProvider client={queryClient}>
      <App />
    </ShellQueryProvider>
  </StrictMode>,
);
