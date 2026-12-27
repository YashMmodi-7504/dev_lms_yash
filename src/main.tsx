import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { env } from "./config/env";
import { preloadPagesWhenIdle, reloadOnceForNewVersion } from "./lib/lazyPage";
import { ConfigErrorPage } from "./pages/ConfigErrorPage";
import "./index.css";

// A chunk preloaded by Vite is missing (a new deploy replaced it): reload once instead of breaking the page.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadOnceForNewVersion()) event.preventDefault();
});

async function enableMocks() {
  if (!env.useMocks) return;
  const { worker } = await import("./mocks/browser");
  await worker.start({ onUnhandledRequest: "bypass" });
}

// If the mock worker can't start, log why and render anyway, so the page is never blank.
enableMocks()
  .catch((err: unknown) => console.error("Mock API failed to start; continuing without it.", err))
  .finally(() => {
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        {env.apiConfigured ? <App /> : <ConfigErrorPage />}
      </StrictMode>,
    );
    if (env.apiConfigured) preloadPagesWhenIdle();
  });
