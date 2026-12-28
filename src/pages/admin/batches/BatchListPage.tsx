import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, Search, X } from "lucide-react";
import { useBatches, useDeleteBatch } from "@/api/admin";
import type { Batch, BatchStatus } from "@/types/admin";
import { formatDate, isEndedNotClosed } from "@/lib/catalog";
import { ConfirmActionDialog } from "@/components/admin/ConfirmActionDialog";
import { RowActions } from "@/components/admin/RowActions";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BatchStatusPill } from "@/components/learning/shared";
import { BatchCreatorModal } from "./BatchCreatorModal";

/** The server's status, plus the "Ended — ready to close" hint when an active batch's end date has passed (IST). */
export const BatchStatusBadge = ({ batch }: { batch: Pick<Batch, "status" | "end_date"> }) => <BatchStatusPill status={batch.status} endDate={batch.end_date} />;

export const CLOSED_BATCH_REASON = "Closed batches can't be changed";
/** Edit / delete allowed: the server's can_edit / can_delete when sent, otherwise "not closed". */
export const canEditBatch = (b: Batch) => b.can_edit ?? b.status !== "CLOSED";
export const canDeleteBatch = (b: Batch) => b.can_delete ?? b.status !== "CLOSED";

/** "Ended (not closed)": the server's ENDED status, or ACTIVE past its end date (display hint only). */
type StatusFilter = "" | BatchStatus | "ENDED_NOT_CLOSED";
const matchesStatus = (b: Batch, f: StatusFilter) =>
  !f || (f === "ENDED_NOT_CLOSED" ? b.status === "ENDED" || isEndedNotClosed(b) : b.status === f);

export const deleteBatchCopy = (b: Batch) => ({
  title: `Delete batch ${b.batch_code}?`,
  description: (
    <>
      <p>This permanently removes the batch.</p>
      <p>A batch that has students, attendance or results can't be deleted.</p>
    </>
  ),
});

const haystack = (b: Batch) => [b.batch_code, b.program_name, b.institution_name, b.course_title, b.trainer_name].join(" ").toLowerCase();

/** ELAM-14 · T13 — Batch list at /admin/batches (ELAM-49), create (ELAM-50), edit (ELAM-134), delete (ELAM-135). */
export function BatchListPage() {
  const { data, isLoading, isError, error, refetch } = useBatches();
  const del = useDeleteBatch();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("");
  const [program, setProgram] = useState("");
  const [form, setForm] = useState<{ open: boolean; batch?: Batch }>({ open: false });
  const [toDelete, setToDelete] = useState<Batch | null>(null);

  const all = useMemo(() => data ?? [], [data]);
  const programNames = useMemo(() => [...new Set(all.map((b) => b.program_name))].sort(), [all]);
  const q = query.trim().toLowerCase();
  const rows = all.filter((b) => (!q || haystack(b).includes(q)) && matchesStatus(b, status) && (!program || b.program_name === program));
  const filtered = !!(q || status || program);

  const newButton = <Button onClick={() => setForm({ open: true })}><Plus aria-hidden="true" /> New batch</Button>;

  return (
    <div>
      <PageHeader title="Batches" description="Each batch runs one program's course at one institution, with one trainer." actions={newButton} />

      {all.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search code, program, trainer…" aria-label="Search batches" className="pl-8" />
          </div>
          <div className="w-[calc(50%-0.25rem)] sm:w-44">
            <NativeSelect value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} aria-label="Filter by status">
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="ENDED_NOT_CLOSED">Ended (not closed)</option>
              <option value="CLOSED">Closed</option>
            </NativeSelect>
          </div>
          <div className="w-[calc(50%-0.25rem)] sm:w-56">
            <NativeSelect value={program} onChange={(e) => setProgram(e.target.value)} aria-label="Filter by program">
              <option value="">All programs</option>
              {programNames.map((p) => <option key={p} value={p}>{p}</option>)}
            </NativeSelect>
          </div>
          {filtered && (
            <Button variant="ghost" size="sm" onClick={() => { setQuery(""); setStatus(""); setProgram(""); }}>
              <X aria-hidden="true" /> Clear
            </Button>
          )}
          <p className="text-sm text-muted-foreground sm:ml-auto" aria-live="polite">{rows.length} of {all.length}</p>
        </div>
      )}

      <Card className="overflow-hidden">
        {isLoading ? (
          <LoadingState label="Loading batches…" />
        ) : isError ? (
          <ErrorState title="Couldn't load batches" message={error.message} onRetry={() => refetch()} />
        ) : all.length === 0 ? (
          <EmptyState title="No batches yet" description="Create a batch once you have an active program, institution, published course and trainer." action={newButton} />
        ) : rows.length === 0 ? (
          <EmptyState title="No batches match" description="Try a different search or filter." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Batch</TableHead>
                <TableHead>Program</TableHead>
                <TableHead>Institution</TableHead>
                <TableHead>Course</TableHead>
                <TableHead>Trainer</TableHead>
                <TableHead>Start</TableHead>
                <TableHead>End</TableHead>
                <TableHead className="text-right">Enrolled</TableHead>
                <TableHead>Status</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="whitespace-nowrap">
                    <Link to={`/admin/batches/${b.id}`} className="font-mono font-medium text-primary hover:underline">{b.batch_code}</Link>
                  </TableCell>
                  <TableCell className="min-w-44">{b.program_name}</TableCell>
                  <TableCell className="min-w-44">{b.institution_name}</TableCell>
                  <TableCell className="min-w-40">{b.course_title}</TableCell>
                  <TableCell className="whitespace-nowrap">{b.trainer_name}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(b.start_date)}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(b.end_date)}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.student_count}</TableCell>
                  <TableCell className="min-w-24"><BatchStatusBadge batch={b} /></TableCell>
                  <TableCell>
                    {/* Closed batches: Edit stays visible but disabled with the reason; Delete isn't offered. */}
                    <RowActions
                      name={b.batch_code}
                      onView={() => navigate(`/admin/batches/${b.id}`)}
                      onEdit={() => setForm({ open: true, batch: b })}
                      editDisabledReason={canEditBatch(b) ? undefined : CLOSED_BATCH_REASON}
                      onDelete={canDeleteBatch(b) ? () => setToDelete(b) : undefined}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <BatchCreatorModal open={form.open} batch={form.batch} onOpenChange={(open) => setForm((f) => ({ ...f, open }))} />

      {toDelete && (
        <ConfirmActionDialog
          open
          onOpenChange={(o) => { if (!o) setToDelete(null); }}
          entityLabel="batch"
          {...deleteBatchCopy(toDelete)}
          tone="destructive"
          confirmLabel="Delete batch"
          successMessage={`Batch ${toDelete.batch_code} deleted`}
          onConfirm={() => del.mutateAsync(toDelete.id)}
        />
      )}
    </div>
  );
}
