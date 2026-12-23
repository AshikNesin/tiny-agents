import { setDefaultTheme, initTheme, resolveTheme } from "@groot/shell/lib/theme";
import { startApp } from "./boot";
import { reloadPage, watchFailedRequests } from "./lib/crash";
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
  reloadPage();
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
watchFailedRequests();

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element not found");
}

await startApp(rootElement, async () => {
  setOwnerWebPlugins(await loadOwnerWebPlugins());
  return (await import("./App")).default;
});
