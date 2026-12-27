/// <reference types="vite/client" />
/** Read only through src/config/env.ts. */
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_USE_MOCKS?: string;
  readonly VITE_PUBLIC_APP_URL?: string;
  /** Dev server only — see vite.config.ts. */
  readonly VITE_DEV_PROXY_TARGET?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv; }
