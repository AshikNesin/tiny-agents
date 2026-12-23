import { StrictMode, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { ShellQueryProvider, createShellQueryClient } from "@groot/shell/lib/query-client";
import { FullCrashScreen } from "./components/CrashScreen";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { noteCrash } from "./lib/crash";

function showPlainCrash(place: HTMLElement): void {
  const text = document.createElement("p");
  text.textContent = "Something went wrong.";
  const again = document.createElement("a");
  again.href = "/";
  again.textContent = "Reload the app";
  const box = document.createElement("main");
  box.className = "p-6 text-center text-sm";
  box.append(text, again);
  window.setTimeout(() => place.replaceChildren(box));
}

export async function startApp(
  place: HTMLElement,
  loadApp: () => Promise<ComponentType>,
): Promise<void> {
  const root = createRoot(place, {
    onCaughtError(error, info) {
      noteCrash(error, info);
      console.error(error, info.componentStack);
    },
    onUncaughtError(error, info) {
      console.error(error, info.componentStack);
      showPlainCrash(place);
    },
  });
  const queryClient = createShellQueryClient({ mutations: { retry: 1 } });
  try {
    const App = await loadApp();
    root.render(
      <StrictMode>
        <ErrorBoundary fallback={(error) => <FullCrashScreen error={error} />}>
          <ShellQueryProvider client={queryClient}>
            <App />
          </ShellQueryProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
  } catch (error) {
    console.error("The app could not start.", error);
    root.render(<FullCrashScreen error={error} />);
  }
}
