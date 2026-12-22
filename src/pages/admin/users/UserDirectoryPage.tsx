import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Loader2, MailWarning, Plus, Search, Send, UserX, X } from "lucide-react";
import { useDeactivateUser, useFailedInviteCount, useResendInvite, useUsers } from "@/api/users";
import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/useAuth";
import type { Role } from "@/types/auth";
import type { EntityId } from "@/types/admin";
import type { EmailStatus, User, UserListQuery } from "@/types/users";
import { ConfirmActionDialog } from "@/components/admin/ConfirmActionDialog";
import { RowActions } from "@/components/admin/RowActions";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { INVITE_LABEL, InviteBadge, ROLES, RoleBadge, UserStatusBadges } from "./UserBadges";
import { UserDetailsDialog } from "./UserDetailsDialog";
import { UserFormModal } from "./UserFormModal";

const SIZES = [10, 20, 50] as const;
const DEFAULT_SIZE = 20;
const ROLE_VALUES: Role[] = ["SUPER_ADMIN", "TRAINER", "STUDENT"];
const BOOLS = ["true", "false"] as const;
const INVITES: (EmailStatus | "NONE")[] = ["PENDING", "SENT", "FAILED", "NONE"];
/** Every list setting lives in the URL, so it survives details, Back and refresh. */
const FILTER_KEYS = ["q", "role", "is_active", "is_locked", "email_status"] as const;

const pick = <T extends string>(v: string | null, allowed: readonly T[]) => (v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined);

function readQuery(sp: URLSearchParams): UserListQuery {
  const limit = Number(sp.get("limit"));
  return {
    q: sp.get("q")?.trim() || undefined,
    role: pick(sp.get("role"), ROLE_VALUES),
    is_active: pick(sp.get("is_active"), BOOLS),
    is_locked: pick(sp.get("is_locked"), BOOLS),
    email_status: pick(sp.get("email_status"), INVITES),
    page: Math.max(1, Math.floor(Number(sp.get("page"))) || 1),
    limit: (SIZES as readonly number[]).includes(limit) ? limit : DEFAULT_SIZE,
  };
}

/**
 * ELAM-139 · T17 — User directory at /admin/users (ELAM-164–171, 174).
 * Search, filters and paging are done by the server (GET /api/users). Search waits 300 ms after typing stops,
 * and any search or filter change goes back to page 1. Details open from the URL (?user=<id>).
 */
export function UserDirectoryPage() {
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user: me } = useAuth();
  const query = useMemo(() => readQuery(sp), [sp]);
  const { data, isLoading, isError, error, refetch, isFetching } = useUsers(query);
  const failed = useFailedInviteCount();
  const deactivate = useDeactivateUser();
  const resend = useResendInvite();

  const [form, setForm] = useState<{ open: boolean; userId?: EntityId }>({ open: false });
  const [toDeactivate, setToDeactivate] = useState<User | null>(null);
  const [toResend, setToResend] = useState<User | null>(null);

  /**
   * Changes URL settings. Any change other than the page itself sends the list back to page 1.
   * Builds on the latest URL (through a ref, not this render's copy), so the delayed search update never undoes
   * a filter that changed while it was waiting.
   */
  const spRef = useRef(sp);
  spRef.current = sp;
  const update = (changes: Record<string, string | undefined>, opts: { replace?: boolean } = {}) => {
    const next = new URLSearchParams(spRef.current);
    for (const [k, v] of Object.entries(changes)) {
      if (v === undefined || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (!("page" in changes)) next.delete("page");
    setSp(next, { replace: opts.replace });
  };

  // ---- search box: 300 ms after typing stops ----
  const urlQ = sp.get("q") ?? "";
  const [text, setText] = useState(urlQ);
  const urlQRef = useRef(urlQ);
  urlQRef.current = urlQ;
  useEffect(() => { setText(urlQ); }, [urlQ]);
  useEffect(() => {
    if (text.trim() === urlQRef.current.trim()) return;
    const t = setTimeout(() => update({ q: text.trim() || undefined }, { replace: true }), 300);
    return () => clearTimeout(t);
    // Only the typed text restarts the timer; the URL value is read through a ref.
  }, [text]);

  const filtered = FILTER_KEYS.some((k) => !!sp.get(k));
  const clearAll = () => { setText(""); update(Object.fromEntries(FILTER_KEYS.map((k) => [k, undefined]))); };

  // ---- details from the URL ----
  const viewId = sp.get("user") ?? undefined;
  const openDetails = (u: User) => {
    const next = new URLSearchParams(sp);
    next.set("user", String(u.id));
    setSp(next, { state: { detailsFromList: true } });
  };
  const closeDetails = () => {
    if ((location.state as { detailsFromList?: boolean } | null)?.detailsFromList) navigate(-1);
    else { const next = new URLSearchParams(sp); next.delete("user"); setSp(next, { replace: true }); }
  };

  const total = data?.total ?? 0;
  const page = data?.page ?? query.page;
  const limit = data?.limit ?? query.limit;
  const pages = Math.max(1, Math.ceil(total / limit));
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(total, (page - 1) * limit + (data?.items.length ?? 0));
  const goPage = (p: number) => update({ page: p <= 1 ? undefined : String(p) });

  const newButton = <Button onClick={() => setForm({ open: true })}><Plus aria-hidden="true" /> New user</Button>;
  const failedCount = failed.data ?? 0;
  const failedActive = query.email_status === "FAILED";

  const selects: { key: (typeof FILTER_KEYS)[number]; label: string; options: { value: string; label: string }[] }[] = [
    { key: "role", label: "Role", options: [{ value: "", label: "All roles" }, ...ROLES] },
    { key: "is_active", label: "Status", options: [{ value: "", label: "Active and inactive" }, { value: "true", label: "Active" }, { value: "false", label: "Inactive" }] },
    { key: "is_locked", label: "Lock", options: [{ value: "", label: "Locked or not" }, { value: "true", label: "Locked" }, { value: "false", label: "Not locked" }] },
    { key: "email_status", label: "Invite", options: [{ value: "", label: "Any invite status" }, ...INVITES.map((v) => ({ value: v, label: `Invite: ${INVITE_LABEL[v]}` }))] },
  ];

  return (
    <div>
      <PageHeader
        title="Users"
        description="Everyone who can sign in: Super Admins, trainers and students. New users get an email with a temporary password."
        actions={newButton}
      />

      <div className="mb-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name or email" aria-label="Search users by name or email" className="pl-8" />
          </div>
          {failedCount > 0 && (
            <button
              type="button"
              aria-pressed={failedActive}
              onClick={() => update({ email_status: failedActive ? undefined : "FAILED" })}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                failedActive ? "border-destructive bg-destructive text-white" : "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15",
              )}
            >
              <MailWarning className="size-3.5" aria-hidden="true" />
              {failedCount} {failedCount === 1 ? "invite" : "invites"} failed
            </button>
          )}
          {isFetching && !isLoading && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Updating" />}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {selects.map((s) => (
            <div key={s.key} className="min-w-0 sm:w-44">
              <NativeSelect aria-label={s.label} value={sp.get(s.key) ?? ""} onChange={(e) => update({ [s.key]: e.target.value || undefined })}>
                {s.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </NativeSelect>
            </div>
          ))}
          {filtered && (
            <Button variant="ghost" className="col-span-2 sm:col-span-1" onClick={clearAll}><X aria-hidden="true" /> Clear all</Button>
          )}
        </div>
      </div>

      <Card className="overflow-hidden">
        {isLoading ? (
          <LoadingState label="Loading users…" />
        ) : isError ? (
          <ErrorState title="Couldn't load users" message={error?.message} onRetry={() => refetch()} />
        ) : !data || data.items.length === 0 ? (
          filtered ? (
            <EmptyState title="No users match" description="Try a different search or fewer filters." action={<Button variant="outline" onClick={clearAll}>Clear all</Button>} />
          ) : query.page > 1 && total > 0 ? (
            <EmptyState title="This page is empty" action={<Button variant="outline" onClick={() => goPage(1)}>Go to the first page</Button>} />
          ) : (
            <EmptyState title="No users yet" description="Add a trainer or student, or import students from a batch." action={newButton} />
          )
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Invite</TableHead>
                  <TableHead className="sr-only">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((u) => {
                  const isMe = !!me && String(me.id) === String(u.id);
                  return (
                    <TableRow key={String(u.id)} data-testid="user-row">
                      <TableCell className="min-w-36 font-medium">{u.full_name}{isMe && <span className="ml-1 text-xs font-normal text-muted-foreground">(you)</span>}</TableCell>
                      <TableCell className="min-w-44 break-all">{u.email}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">{u.phone || "—"}</TableCell>
                      <TableCell><RoleBadge role={u.role} /></TableCell>
                      <TableCell className="min-w-28"><UserStatusBadges user={u} /></TableCell>
                      <TableCell><InviteBadge status={u.email_status} /></TableCell>
                      <TableCell>
                        <RowActions
                          name={u.full_name}
                          onView={() => openDetails(u)}
                          onEdit={() => setForm({ open: true, userId: u.id })}
                          extra={[
                            {
                              key: "deactivate", icon: UserX, label: "Deactivate", tone: "destructive", onClick: () => setToDeactivate(u),
                              disabledReason: isMe ? "You can't deactivate your own account" : !u.is_active ? "Already inactive" : undefined,
                            },
                            {
                              key: "resend", icon: Send, label: "Resend invite", onClick: () => setToResend(u),
                              disabledReason: !u.is_active ? "Inactive users can't be sent an invite" : undefined,
                            },
                          ]}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-3 py-3 text-sm">
              <p className="text-muted-foreground" aria-live="polite" data-testid="users-range">Showing {from}–{to} of {total}</p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-muted-foreground">
                  <span className="hidden whitespace-nowrap sm:inline">Per page</span>
                  <span className="w-20">
                    <NativeSelect aria-label="Users per page" value={String(limit)} onChange={(e) => update({ limit: e.target.value === String(DEFAULT_SIZE) ? undefined : e.target.value })}>
                      {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                    </NativeSelect>
                  </span>
                </label>
                <Button variant="outline" size="sm" onClick={() => goPage(page - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft aria-hidden="true" /></Button>
                <span className="whitespace-nowrap tabular-nums" data-testid="users-page">Page {page} of {pages}</span>
                <Button variant="outline" size="sm" onClick={() => goPage(page + 1)} disabled={page >= pages} aria-label="Next page"><ChevronRight aria-hidden="true" /></Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <UserDetailsDialog userId={viewId} onClose={closeDetails} onEdit={(id) => setForm({ open: true, userId: id })} />
      <UserFormModal open={form.open} onOpenChange={(o) => setForm((f) => ({ ...f, open: o }))} userId={form.userId} />

      {toDeactivate && (
        <ConfirmActionDialog
          open
          onOpenChange={(o) => { if (!o) setToDeactivate(null); }}
          entityLabel="user"
          title={`Deactivate ${toDeactivate.full_name}?`}
          description={
            <>
              <p>They'll lose access to the LMS and won't be able to sign in.</p>
              <p>Their records, attendance and results are kept, and they stay in this list as Inactive.</p>
            </>
          }
          tone="destructive"
          confirmLabel="Deactivate"
          successMessage={`${toDeactivate.full_name} was deactivated`}
          onConfirm={() => deactivate.mutateAsync(toDeactivate.id)}
        />
      )}
      {toResend && (
        <ConfirmActionDialog
          open
          onOpenChange={(o) => { if (!o) setToResend(null); }}
          entityLabel="user"
          title={`Resend the invite to ${toResend.full_name}?`}
          description={
            <>
              <p>A new temporary password will be emailed to <span className="break-all font-medium text-foreground">{toResend.email}</span>.</p>
              <p>The old temporary password stops working.</p>
            </>
          }
          confirmLabel="Resend invite"
          successMessage={`Invite sent again to ${toResend.email}`}
          onConfirm={async () => {
            const res = (await resend.mutateAsync(toResend.id)) as Partial<User> | null;
            if (res?.email_status === "FAILED") {
              throw new ApiError(200, "INVITE_FAILED", "The email couldn't be delivered again. Check the address with an Edit, then try again.");
            }
          }}
        />
      )}
    </div>
  );
}
