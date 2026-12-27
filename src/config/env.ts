/**
 * The ONE place that reads `import.meta.env` (Vite bakes these values in at build time — change them, then rebuild).
 *
 * - VITE_API_BASE_URL — backend address, with or without a trailing `/api` (both work; `/api` is added when missing).
 *   Required when mocks are off; without it the app shows "API URL not configured" instead of a blank page.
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

export const env = {
  /** True when the in-browser mock API should start (demo mode). */
  useMocks,
  /** False when mocks are off and no backend address was set: the app shows a configuration error screen. */
  apiConfigured: useMocks || configuredApi !== null,
  /**
   * Base URL for API calls, always ending in `/api`. With mocks on and no address set, the relative `/api`
   * is used (the mock answers it on any host).
   */
  apiBaseUrl: configuredApi ?? "/api",
  /** This frontend's public address, without a trailing slash. */
  get publicAppUrl(): string {
    const v = raw.VITE_PUBLIC_APP_URL?.trim();
    return v ? trimSlash(v) : window.location.origin;
  },
} as const;
