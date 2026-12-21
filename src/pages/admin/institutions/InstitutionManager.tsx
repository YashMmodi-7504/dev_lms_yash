import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { useInstitutions, useLifecycleAction, type LifecycleAction } from "@/api/admin";
import type { Institution } from "@/types/admin";
import { cn } from "@/lib/utils";
import { ConfirmActionDialog } from "@/components/admin/ConfirmActionDialog";
import { RowActions } from "@/components/admin/RowActions";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { StatusFilter, matchesStatus, type StatusFilterValue } from "@/components/admin/StatusFilter";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InstitutionFormModal } from "./InstitutionFormModal";

type Pending = { action: LifecycleAction; institution: Institution } | null;

const haystack = (i: Institution) =>
  [i.name, i.code, i.district, i.state, i.contact_person, i.contact_email, i.contact_phone].join(" ").toLowerCase();

/**
 * ELAM-10 · T9 — InstitutionManager at /admin/institutions.
 * ELAM-41 directory, ELAM-42 create, ELAM-116 edit, ELAM-117 delete / archive / reactivate.
 */
export function InstitutionManager() {
  const { data, isLoading, isError, error, refetch } = useInstitutions();
  const lifecycle = useLifecycleAction("institutions");
  const [filter, setFilter] = useState<StatusFilterValue>("ALL");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<{ open: boolean; institution?: Institution }>({ open: false });
  const [pending, setPending] = useState<Pending>(null);

  const all = useMemo(() => data ?? [], [data]);
  const q = query.trim().toLowerCase();
  const rows = all.filter((i) => matchesStatus(filter, i.status) && (!q || haystack(i).includes(q)));
  const archived = all.filter((i) => i.status === "ARCHIVED");
  const run = (action: LifecycleAction, i: Institution) => lifecycle.mutateAsync({ id: i.id, action });

  const newButton = <Button onClick={() => setForm({ open: true })}><Plus aria-hidden="true" /> New institution</Button>;

  return (
    <div>
      <PageHeader
        title="Institutions"
        description="Colleges and institutes that host batches. Archived institutions stay listed for history."
        actions={newButton}
      />

      {all.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, code, district…" aria-label="Search institutions" className="pl-8" />
          </div>
          <StatusFilter value={filter} onChange={setFilter} items={all} ariaLabel="Filter institutions by status" />
          <p className="text-sm text-muted-foreground sm:ml-auto" aria-live="polite">{rows.length} of {all.length}</p>
        </div>
      )}

      <Card className="overflow-hidden">
        {isLoading ? (
          <LoadingState label="Loading institutions…" />
        ) : isError ? (
          <ErrorState title="Couldn't load institutions" message={error.message} onRetry={() => refetch()} />
        ) : all.length === 0 ? (
          <EmptyState title="No institutions yet" description="Add the first college or institute to start creating batches." action={newButton} />
        ) : rows.length === 0 ? (
          <EmptyState title="No institutions match" description="Try a different search or status." action={<Button variant="outline" size="sm" onClick={() => { setQuery(""); setFilter("ALL"); }}>Clear filters</Button>} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Institution</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>State</TableHead>
                <TableHead>District</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((i) => {
                const isArchived = i.status === "ARCHIVED";
                return (
                  <TableRow key={i.id} className={cn(isArchived && "bg-muted/40 text-muted-foreground")}>
                    <TableCell className="min-w-52">
                      <div className={cn("font-medium", !isArchived && "text-foreground")}>{i.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{i.code}</div>
                    </TableCell>
                    <TableCell><StatusBadge status={i.status} /></TableCell>
                    <TableCell className="whitespace-nowrap">{i.state}</TableCell>
                    <TableCell className="whitespace-nowrap">{i.district}</TableCell>
                    <TableCell className="min-w-48 text-xs">
                      <div className="text-sm">{i.contact_person}</div>
                      <div className="text-muted-foreground">{i.contact_phone}</div>
                      <div className="break-all text-muted-foreground">{i.contact_email}</div>
                    </TableCell>
                    <TableCell>
                      <RowActions
                        name={i.name}
                        onEdit={() => setForm({ open: true, institution: i })}
                        editDisabledReason={isArchived ? "Reactivate this institution to edit it" : undefined}
                        onArchive={isArchived ? undefined : () => setPending({ action: "archive", institution: i })}
                        onReactivate={isArchived ? () => setPending({ action: "reactivate", institution: i }) : undefined}
                        onDelete={() => setPending({ action: "delete", institution: i })}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      <InstitutionFormModal open={form.open} institution={form.institution} archived={archived} onOpenChange={(open) => setForm((f) => ({ ...f, open }))} />

      {pending && (
        <ConfirmActionDialog
          open
          onOpenChange={(o) => { if (!o) setPending(null); }}
          entityLabel="institution"
          {...confirmCopy(pending.action, pending.institution)}
          onConfirm={() => run(pending.action, pending.institution)}
          onArchiveInstead={pending.action === "delete" ? () => run("archive", pending.institution) : undefined}
          archiveSuccessMessage={`"${pending.institution.name}" archived`}
        />
      )}
    </div>
  );
}

function confirmCopy(action: LifecycleAction, i: Institution) {
  switch (action) {
    case "delete":
      return {
        title: `Delete "${i.name}"?`,
        tone: "destructive" as const,
        confirmLabel: "Delete institution",
        successMessage: `"${i.name}" deleted`,
        description: (
          <>
            <p>This permanently removes the institution.</p>
            <p>Delete is only allowed if it never hosted a batch. If it has past batches, you'll be offered to archive it instead.</p>
          </>
        ),
      };
    case "archive":
      return {
        title: `Archive "${i.name}"?`,
        tone: "default" as const,
        confirmLabel: "Archive institution",
        successMessage: `"${i.name}" archived`,
        description: (
          <>
            <p>It won't be available for new batches. Its history stays in reports, CSR exports and certificate checks.</p>
            <p className="font-medium text-foreground">If you're still working with this institution, keep it active — even when all its batches are closed.</p>
          </>
        ),
      };
    case "reactivate":
      return {
        title: `Reactivate "${i.name}"?`,
        tone: "default" as const,
        confirmLabel: "Reactivate",
        successMessage: `"${i.name}" is active again`,
        description: <p>It becomes active again: you can edit it and use it for new batches.</p>,
      };
  }
}
