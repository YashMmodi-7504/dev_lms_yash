import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

const RELOAD_FLAG = "edunet.chunkReload";
const CHUNK_ERROR = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

/**
 * After a new deploy the old chunk files are gone, so a tab opened before it can fail to load a page.
 * Reload once (a session flag stops a reload loop); if it still fails, the route error page shows.
 */
let reloading = false;

export function reloadOnceForNewVersion(): boolean {
  if (reloading) return true;
  try {
    if (sessionStorage.getItem(RELOAD_FLAG)) return false;
    sessionStorage.setItem(RELOAD_FLAG, String(Date.now()));
  } catch {
    return false;
  }
  reloading = true;
  window.location.reload();
  return true;
}

export const isChunkLoadError = (e: unknown) => e instanceof Error && CHUNK_ERROR.test(e.message);

const MISSING = "Failed to fetch dynamically imported module (page file missing)";

/**
 * Lazy-loads a named page export. Clears the reload flag only once the page really loaded, so a later deploy can
 * reload again. When Vite's preload fails, main.tsx's `vite:preloadError` handler starts the reload and the import
 * resolves to nothing: that counts as a failed load too (never as success, or the reload would loop).
 */
const preloaders: (() => Promise<unknown>)[] = [];

export function lazyPage<T extends Record<string, unknown>, K extends keyof T>(load: () => Promise<T>, name: K) {
  // One shared request per page file; a failed one is forgotten so the next attempt fetches again.
  let pending: Promise<T> | null = null;
  const fetchOnce = () => {
    pending ??= load().catch((e: unknown) => { pending = null; throw e; });
    return pending;
  };
  preloaders.push(fetchOnce);
  return lazy(async () => {
    let page: ComponentType | undefined;
    try {
      page = (await fetchOnce())?.[name] as ComponentType | undefined;
    } catch (e) {
      if (isChunkLoadError(e) && reloadOnceForNewVersion()) return new Promise<never>(() => {});
      throw e;
    }
    if (!page) {
      if (reloadOnceForNewVersion()) return new Promise<never>(() => {});
      throw new Error(MISSING);
    }
    try { sessionStorage.removeItem(RELOAD_FLAG); } catch { /* ignore */ }
    return { default: page };
  });
}

/**
 * Fetches every page file in the background once the browser is idle after start-up, so later navigation (and the
 * phone menu, which closes on the route change) doesn't wait for a download. Failures are ignored here: a real
 * navigation retries, with the reload-once handling above.
 */
export function preloadPagesWhenIdle() {
  const run = () => { for (const p of preloaders) void p().catch(() => {}); };
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  const whenIdle = () => (w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 3000 }) : window.setTimeout(run, 1500));
  // Never compete with the first page load: start only after the window's load event.
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
}

export function PageFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center p-6 text-sm text-muted-foreground" role="status" data-testid="page-loading">
      <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> Loading…
    </div>
  );
}

/** Wraps a lazy page in Suspense with the small loading fallback. */
export const suspended = (el: ReactNode) => <Suspense fallback={<PageFallback />}>{el}</Suspense>;
