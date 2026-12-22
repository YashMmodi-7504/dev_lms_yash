import type { ReactNode } from "react";
import { Pencil } from "lucide-react";
import { useUser } from "@/api/users";
import type { ApiError } from "@/api/client";
import type { EntityId } from "@/types/admin";
import { formatDate } from "@/lib/catalog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { genderLabel, InviteBadge, RoleBadge, UserStatusBadges } from "./UserBadges";

/**
 * ELAM-167 — user details from GET /api/users/:id. Only non-sensitive fields; year, branch and
 * gender appear for students only. Closing returns to the same list state (the list lives in the URL).
 */
export function UserDetailsDialog({ userId, onClose, onEdit }: { userId?: EntityId; onClose: () => void; onEdit: (id: EntityId) => void }) {
  const open = userId !== undefined;
  const { data: user, isLoading, isError, error, refetch } = useUser(userId);
  const notFound = (error as ApiError | null)?.status === 404;

  const rows: [string, ReactNode][] = user
    ? [
        ["Email", <span className="break-all">{user.email}</span>],
        ["Phone", user.phone || "—"],
        ["Role", <RoleBadge role={user.role} />],
        ["Status", <UserStatusBadges user={user} />],
        ["Invite", <InviteBadge status={user.email_status} />],
        ...(user.role === "STUDENT"
          ? ([["Year", user.year ? `Year ${user.year}` : "—"], ["Branch", user.branch || "—"], ["Gender", genderLabel(user.gender)]] as [string, ReactNode][])
          : []),
        ...(user.created_at ? ([["Added on", formatDate(user.created_at)]] as [string, ReactNode][]) : []),
      ]
    : [];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="break-words">{user?.full_name ?? (notFound ? "User not found" : "User details")}</DialogTitle>
          <DialogDescription>{user ? "Account details. Passwords are never shown." : " "}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {isLoading ? (
            <LoadingState label="Loading user…" />
          ) : isError || !user ? (
            notFound
              ? <ErrorState title="User not found" message="This user may have been removed." />
              : <ErrorState title="Couldn't load this user" message={error?.message} onRetry={() => refetch()} />
          ) : (
            <dl className="grid gap-x-6 gap-y-4 pb-2 sm:grid-cols-2" data-testid="user-details">
              {rows.map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{k}</dt>
                  <dd className="mt-0.5 break-words">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          {user && <Button onClick={() => { const id = user.id; onClose(); onEdit(id); }}><Pencil aria-hidden="true" /> Edit</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
