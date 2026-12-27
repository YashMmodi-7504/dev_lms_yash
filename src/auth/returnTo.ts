import type { Location } from "react-router-dom";
import { dashboardPath, ROLE_HOME } from "@/auth/roles";
import type { AuthUser } from "@/types/auth";

/**
 * Where to go after sign-in. The page the user opened comes from RequireAuth (router state `from`) or a `?next=` link.
 * Only internal paths are accepted: they must start with a single `/` (never `//`, `/\`, or a full URL), so the login
 * page can't be used as an open redirect.
 */
export function requestedPath(location: Location): string | null {
  const from = (location.state as { from?: Partial<Location> } | null)?.from;
  if (from?.pathname) return safeInternalPath(`${from.pathname}${from.search ?? ""}${from.hash ?? ""}`);
  return safeInternalPath(new URLSearchParams(location.search).get("next"));
}

export function safeInternalPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  // Any control character (tabs, newlines) can turn "/\t/evil.com" into a protocol-relative URL in some browsers.
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/**
 * The page to open after sign-in: the requested page when it lies inside the user's own area (e.g. /admin/…
 * for a Super Admin), otherwise the user's dashboard. A forced password change always comes first.
 */
export function afterLoginPath(user: AuthUser, location: Location): string {
  if (user.is_first_login) return dashboardPath(user);
  const home = ROLE_HOME[user.role];
  const target = requestedPath(location);
  if (!target) return home;
  const pathname = target.split(/[?#]/)[0];
  return pathname === home || pathname.startsWith(`${home}/`) ? target : home;
}
