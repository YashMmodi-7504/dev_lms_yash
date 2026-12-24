import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { GraduationCap, LogOut } from "lucide-react";
import { useAuth } from "@/auth/useAuth";
import { ROLE_HOME, ROLE_LABEL } from "@/auth/roles";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { BackButton } from "./BackButton";
import { MobileNav } from "./MobileNav";
import { NAV, isExtraActive } from "./navConfig";

export function AppShell() {
  const { user, logout } = useAuth();
  // useLocation re-renders the shell on every navigation, so the Back state below stays current.
  const { pathname } = useLocation();
  if (!user) return null;
  const items = NAV[user.role];
  const home = ROLE_HOME[user.role];
  // Back is always disabled on the role's own dashboard, whatever the browser history,
  // and during an active test attempt (ELAM-194), where leaving goes through the test's own warning.
  const backDisabled = pathname.replace(/\/+$/, "") === home || /^\/student\/tests\/[^/]+\/attempt\/[^/]+\/?$/.test(pathname);

  return (
    <div className="flex min-h-screen bg-muted/40">
      <aside className="hidden w-60 shrink-0 flex-col border-r bg-background md:flex">
        <div className="flex h-14 items-center gap-2 border-b px-5 font-semibold">
          <GraduationCap className="size-5 text-primary" />
          Edunet LMS
        </div>
        <nav className="flex-1 space-y-1 p-3">
          {items.map((item) => {
            const { to, label, icon: Icon, end } = item;
            const cls = (active: boolean) =>
              cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground",
                active && "bg-accent font-medium text-foreground",
              );
            const body = <><Icon className="size-4" />{label}</>;
            return isExtraActive(item, pathname) ? (
              <Link key={to} to={to} aria-current="page" className={cls(true)}>{body}</Link>
            ) : (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => cls(isActive)}>{body}</NavLink>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b bg-background px-6">
          <div className="flex items-center gap-3">
            <MobileNav items={items} />
            <BackButton label="Back" fallback={home} disabled={backDisabled} />
            <span className="hidden text-sm text-muted-foreground sm:inline md:hidden">Edunet LMS</span>
          </div>
          <div className="ml-auto flex min-w-0 items-center gap-4">
            <div className="min-w-0 truncate whitespace-nowrap text-right leading-tight">
              <div className="text-sm font-medium">{user.full_name}</div>
              <div className="text-xs text-muted-foreground">{ROLE_LABEL[user.role]}</div>
            </div>
            <Button variant="outline" size="sm" onClick={logout} aria-label="Log out" className="shrink-0">
              <LogOut aria-hidden="true" /> <span className="hidden sm:inline">Log out</span>
            </Button>
          </div>
        </header>
        <main className="flex-1 p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
