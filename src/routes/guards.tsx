import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/auth/useAuth";
import { ROLE_HOME } from "@/auth/roles";
import type { Role } from "@/types/auth";

/** Must be logged in. Remembers where the user was going. */
export function RequireAuth() {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

/** F8: blocks every screen until the temporary password is changed. */
export function RequirePasswordChanged() {
  const { user } = useAuth();
  if (user?.is_first_login) return <Navigate to="/change-password" replace />;
  return <Outlet />;
}

/** Role scoping — wrong role gets the 403 page (matches backend 403). */
export function RequireRole({ roles }: { roles: Role[] }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) return <Navigate to="/403" replace />;
  return <Outlet />;
}

/** Login / forgot-password pages: send logged-in users to their dashboard. */
export function GuestOnly() {
  const { user } = useAuth();
  if (user) return <Navigate to={user.is_first_login ? "/change-password" : ROLE_HOME[user.role]} replace />;
  return <Outlet />;
}

/** "/" → the right dashboard for whoever is logged in. */
export function HomeRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.is_first_login ? "/change-password" : ROLE_HOME[user.role]} replace />;
}
