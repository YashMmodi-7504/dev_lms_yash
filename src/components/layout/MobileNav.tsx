import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { GraduationCap, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { isExtraActive, type NavItem } from "./navConfig";

/**
 * Phone menu (below md): a sheet that slides in from the left with the same links as the sidebar.
 * Closes on picking a link, Escape, tapping outside, or any route change.
 */
export function MobileNav({ items }: { items: NavItem[] }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button variant="ghost" size="icon" className="-ml-2 shrink-0 md:hidden" aria-label="Open menu" aria-expanded={open}>
          <Menu aria-hidden="true" />
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-900/50 data-[state=open]:animate-[overlay-in_200ms_ease-out] motion-reduce:animate-none md:hidden" />
        <DialogPrimitive.Content
          className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r bg-background shadow-xl focus:outline-none data-[state=open]:animate-[sheet-in_200ms_ease-out] motion-reduce:animate-none md:hidden"
        >
          <div className="flex h-14 items-center gap-2 border-b px-5 font-semibold">
            <GraduationCap className="size-5 text-primary" aria-hidden="true" />
            <span aria-hidden="true">Edunet LMS</span>
            <DialogPrimitive.Title className="sr-only">Main menu</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">Pick a page to open.</DialogPrimitive.Description>
            <DialogPrimitive.Close
              className="ml-auto rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Close menu"
            >
              <X className="size-4" aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
          <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Main">
            {items.map((item) => {
              const { to, label, icon: Icon, end } = item;
              const cls = (active: boolean) =>
                cn(
                  "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground",
                  active && "bg-accent font-medium text-foreground",
                );
              const body = <><Icon className="size-4" aria-hidden="true" />{label}</>;
              // Close first: if the page blocks leaving (unsaved changes), its own dialog then opens on a closed menu.
              const close = () => setOpen(false);
              return isExtraActive(item, pathname) ? (
                <Link key={to} to={to} aria-current="page" onClick={close} className={cls(true)}>{body}</Link>
              ) : (
                <NavLink key={to} to={to} end={end} onClick={close} className={({ isActive }) => cls(isActive)}>{body}</NavLink>
              );
            })}
          </nav>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
