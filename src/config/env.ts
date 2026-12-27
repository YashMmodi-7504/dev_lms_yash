/**
 * The ONE place that reads `import.meta.env` (Vite bakes these values in at build time — change them, then rebuild).
 *
 * - VITE_API_BASE_URL — backend address without `/api` (e.g. `https://api.example.com`); the client adds `/api`.
 *   A value that already ends in `/api` is accepted too. Required in a build with mocks off; without it the app shows
 *   "API URL not configured" instead of a blank page. In the dev server it may be left empty when VITE_DEV_PROXY_TARGET
 *   is set (vite.config.ts): calls then go to the relative `/api` and the dev server forwards them.
 * - VITE_USE_MOCKS — `"true"` turns on the in-browser mock API (demo mode). Anything else means the real backend.
 * - VITE_PUBLIC_APP_URL — this frontend's public address (QR codes, verify links). Falls back to the current origin,
 *   so Vercel preview deployments work without it.
 */
const raw = import.meta.env;

const trimSlash = (v: string) => v.replace(/\/+$/, "");

/** Normalises the backend address to end in `/api`. Returns null when it isn't set. */
function apiBase(value: string | undefined): string | null {
  const v = value?.trim();
  if (!v) return null;
  const base = trimSlash(v);
  return /\/api$/.test(base) ? base : `${base}/api`;
}

const useMocks = raw.VITE_USE_MOCKS === "true";
const configuredApi = apiBase(raw.VITE_API_BASE_URL);
/**
 * Dev server only: mocks off, no address, and VITE_DEV_PROXY_TARGET set → relative `/api`, forwarded by the dev proxy
 * (vite.config.ts). In a build `raw.DEV` is false, so this is always false there.
 */
const devProxy = raw.DEV && !useMocks && configuredApi === null && !!raw.VITE_DEV_PROXY_TARGET?.trim();

export const env = {
  /** True when the in-browser mock API should start (demo mode). */
  useMocks,
  /** False when mocks are off and no backend address was set: the app shows a configuration error screen. */
  apiConfigured: useMocks || devProxy || configuredApi !== null,
  /**
   * Base URL for API calls, always ending in `/api`. With no address set, the relative `/api` is used: the mock
   * answers it (mocks on), or the dev proxy forwards it (dev server, mocks off).
   */
  apiBaseUrl: configuredApi ?? "/api",
  /** This frontend's public address, without a trailing slash. */
  get publicAppUrl(): string {
    const v = raw.VITE_PUBLIC_APP_URL?.trim();
    return v ? trimSlash(v) : window.location.origin;
  },
} as const;
