import { useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { env } from "@/config/env";
import { router } from "@/routes/router";

const pathname = () => router.state.location.pathname;
const DISMISS_KEY = "edunet.demoBadgeDismissed";

function wasDismissed() {
  try { return sessionStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
}
function rememberDismissed() {
  try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* storage blocked: hidden until the next reload */ }
}

/**
 * A small "Demo mode — sample data" pill, shown only when the mock API is on (VITE_USE_MOCKS=true).
 * - Phones (under 640 px): it sits in the page flow after the content, so it never covers buttons or text.
 * - Wider screens: a small pill in the bottom-left corner, over the sidebar's empty foot.
 * Either can be dismissed with ×; that's remembered for the tab (sessionStorage). Hidden on the public /verify pages,
 * which employers open from a certificate QR code.
 */
export function DemoModeBadge() {
  const path = useSyncExternalStore(router.subscribe, pathname, pathname);
  const [dismissed, setDismissed] = useState(wasDismissed);
  if (!env.useMocks || dismissed || path === "/verify" || path.startsWith("/verify/")) return null;

  const dismiss = () => { rememberDismissed(); setDismissed(true); };
  const pill = (
    <span className="inline-flex items-center gap-1 rounded-full border bg-background/95 py-0.5 pl-2 pr-0.5 text-[11px] font-medium text-muted-foreground shadow-sm">
      Demo mode — sample data
      <button
        type="button"
        onClick={dismiss}
        aria-label="Hide the demo mode label"
        className="inline-flex size-5 items-center justify-center rounded-full hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    </span>
  );
  // One element for both layouts: in the page flow on phones, fixed bottom-left from 640 px up.
  return (
    <div className="flex justify-center px-3 pb-3 pt-1 print:hidden sm:fixed sm:bottom-2 sm:left-2 sm:z-40 sm:block sm:p-0" data-testid="demo-badge">
      {pill}
    </div>
  );
}
