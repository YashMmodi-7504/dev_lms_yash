import { useSyncExternalStore } from "react";
import { env } from "@/config/env";
import { router } from "@/routes/router";

const pathname = () => router.state.location.pathname;

/**
 * A small "Demo mode — sample data" badge, shown only when the mock API is on (VITE_USE_MOCKS=true).
 * Hidden on the public /verify pages, which employers open from a certificate QR code. It never takes clicks.
 */
export function DemoModeBadge() {
  const path = useSyncExternalStore(router.subscribe, pathname, pathname);
  if (!env.useMocks || path === "/verify" || path.startsWith("/verify/")) return null;
  return (
    <div
      className="pointer-events-none fixed bottom-2 left-2 z-40 rounded-full border bg-background/90 px-2.5 py-1 text-[11px] font-medium text-muted-foreground shadow-sm print:hidden"
      data-testid="demo-badge"
    >
      Demo mode — sample data
    </div>
  );
}
