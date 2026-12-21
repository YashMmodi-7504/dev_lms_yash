import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { useLifecycleAction, usePrograms, type LifecycleAction } from "@/api/admin";
import type { Program } from "@/types/admin";
import { BRANCHES, YEARS } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { ConfirmActionDialog } from "@/components/admin/ConfirmActionDialog";
import { RowActions } from "@/components/admin/RowActions";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { StatusFilter, matchesStatus, type StatusFilterValue } from "@/components/admin/StatusFilter";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ProgramFormModal } from "./ProgramFormModal";

const yearLabel = (ys: number[]) => (ys.length === YEARS.length ? "All years" : `Year ${ys.join(", ")}`);
const branchLabel = (bs: string[]) => {
  if (bs.length === BRANCHES.length) return "All branches";
  return bs.length > 3 ? `${bs.slice(0, 3).join(", ")} +${bs.length - 3}` : bs.join(", ");
};
const genderLabel = (g: Program["eligibility_gender"]) => (g === "FEMALE" ? "Women only" : g === "MALE" ? "Men only" : null);
const projectLabel = (p: Program) => {
  if (!p.project_required) return "Not required";
  if (p.project_mode === "SOLO") return "Solo";
  return `${p.project_mode === "TEAM" ? "Teams" : "Solo or teams"} · up to ${p.max_team_size ?? "?"}`;
};

type Pending = { action: LifecycleAction; program: Program } | null;

/**
 * ELAM-91 · T7 — Program Management UI at /admin/programs.
 * ELAM-109 list, ELAM-110 create, ELAM-111 edit, ELAM-112 delete / archive / reactivate.
 */
export function ProgramsPage() {
  const { data, isLoading, isError, error, refetch } = usePrograms();
  const lifecycle = useLifecycleAction("programs");
  const [filter, setFilter] = useState<StatusFilterValue>("ALL");
  const [form, setForm] = useState<{ open: boolean; program?: Program }>({ open: false });
  const [pending, setPending] = useState<Pending>(null);

  const programs = useMemo(() => data ?? [], [data]);
  const rows = programs.filter((p) => matchesStatus(filter, p.status));
  const run = (action: LifecycleAction, program: Program) => lifecycle.mutateAsync({ id: program.id, action });

  const newButton = <Button onClick={() => setForm({ open: true })}><Plus aria-hidden="true" /> New program</Button>;

  return (
    <div>
      <PageHeader
        title="Programs"
        description="Sponsored programs and the rules their batches follow. Archived programs stay in reports but can't be used for new batches."
        actions={newButton}
      />

      {programs.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <StatusFilter value={filter} onChange={setFilter} items={programs} ariaLabel="Filter programs by status" />
        </div>
      )}

      <Card className="overflow-hidden">
        {isLoading ? (
          <LoadingState label="Loading programs…" />
        ) : isError ? (
          <ErrorState title="Couldn't load programs" message={error.message} onRetry={() => refetch()} />
        ) : programs.length === 0 ? (
          <EmptyState title="No programs yet" description="Create the first program to start setting up batches." action={newButton} />
        ) : rows.length === 0 ? (
          <EmptyState title={filter === "ARCHIVED" ? "No archived programs" : "No active programs"} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Program</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Eligibility</TableHead>
                <TableHead className="text-right">Attendance</TableHead>
                <TableHead className="text-right">Pass</TableHead>
                <TableHead className="text-right">Retakes</TableHead>
                <TableHead>Project</TableHead>
                <TableHead className="text-right">Batches</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => {
                const archived = p.status === "ARCHIVED";
                const gender = genderLabel(p.eligibility_gender);
                return (
                  <TableRow key={p.id} className={cn(archived && "bg-muted/40 text-muted-foreground")}>
                    <TableCell className="min-w-48">
                      <div className={cn("font-medium", !archived && "text-foreground")}>{p.name}</div>
                      <div className="text-xs text-muted-foreground">{p.sponsor}</div>
                    </TableCell>
                    <TableCell><StatusBadge status={p.status} /></TableCell>
                    <TableCell className="min-w-44 text-xs">
                      <div>{yearLabel(p.eligibility_years)}</div>
                      <div className="text-muted-foreground">{branchLabel(p.eligibility_branches)}</div>
                      {gender && <div className="text-muted-foreground">{gender}</div>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{p.min_attendance_pct}%</TableCell>
                    <TableCell className="text-right tabular-nums">{p.pass_pct}%</TableCell>
                    <TableCell className="text-right tabular-nums">{p.max_retakes}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{projectLabel(p)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.batch_count ?? 0}</TableCell>
                    <TableCell>
                      <RowActions
                        name={p.name}
                        onEdit={() => setForm({ open: true, program: p })}
                        editDisabledReason={archived ? "Reactivate this program to edit it" : undefined}
                        onArchive={archived ? undefined : () => setPending({ action: "archive", program: p })}
                        onReactivate={archived ? () => setPending({ action: "reactivate", program: p }) : undefined}
                        onDelete={() => setPending({ action: "delete", program: p })}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      <ProgramFormModal open={form.open} program={form.program} onOpenChange={(open) => setForm((f) => ({ ...f, open }))} />

      {pending && (
        <ConfirmActionDialog
          open
          onOpenChange={(o) => { if (!o) setPending(null); }}
          entityLabel="program"
          {...confirmCopy(pending.action, pending.program)}
          onConfirm={() => run(pending.action, pending.program)}
          onArchiveInstead={pending.action === "delete" ? () => run("archive", pending.program) : undefined}
          archiveSuccessMessage={`"${pending.program.name}" archived`}
        />
      )}
    </div>
  );
}

function confirmCopy(action: LifecycleAction, p: Program) {
  switch (action) {
    case "delete":
      return {
        title: `Delete "${p.name}"?`,
        tone: "destructive" as const,
        confirmLabel: "Delete program",
        successMessage: `"${p.name}" deleted`,
        description: (
          <>
            <p>This permanently removes the program.</p>
            <p>Delete is only allowed if the program never had a batch. If it has past batches, you'll be offered to archive it instead.</p>
          </>
        ),
      };
    case "archive":
      return {
        title: `Archive "${p.name}"?`,
        tone: "default" as const,
        confirmLabel: "Archive program",
        successMessage: `"${p.name}" archived`,
        description: (
          <>
            <p>It won't be available for new batches, and its rules are locked until you reactivate it.</p>
            <p>Its history stays in reports, CSR exports and certificate checks.</p>
            <p className="font-medium text-foreground">Only archive it if the partnership has ended.</p>
          </>
        ),
      };
    case "reactivate":
      return {
        title: `Reactivate "${p.name}"?`,
        tone: "default" as const,
        confirmLabel: "Reactivate",
        successMessage: `"${p.name}" is active again`,
        description: <p>It becomes active again: you can edit it and use it for new batches.</p>,
      };
  }
}
