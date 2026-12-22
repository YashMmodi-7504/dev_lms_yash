import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Pencil, Trash2 } from "lucide-react";
import { useBatch, useDeleteBatch } from "@/api/admin";
import type { ApiError } from "@/api/client";
import { formatDate } from "@/lib/catalog";
import { ConfirmActionDialog } from "@/components/admin/ConfirmActionDialog";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { BatchCreatorModal } from "./BatchCreatorModal";
import { BatchStatusBadge, deleteBatchCopy } from "./BatchListPage";
import { StudentCsvUploader } from "./StudentCsvUploader";

/**
 * ELAM-14 · T13 — Batch detail at /admin/batches/:id: info card with Edit (ELAM-134) and Delete (ELAM-135).
 * ELAM-137 · T15 — the student CSV import card sits under it.
 */
export function BatchDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { data: batch, isLoading, isError, error, refetch } = useBatch(id);
  const del = useDeleteBatch();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (isLoading) return <LoadingState label="Loading batch…" />;
  if (isError || !batch) {
    const notFound = (error as ApiError | null)?.status === 404;
    return (
      <Card>
        <ErrorState title={notFound ? "Batch not found" : "Couldn't load this batch"} message={notFound ? "It may have been deleted." : error?.message} onRetry={notFound ? undefined : () => refetch()} />
        {notFound && <div className="pb-8 text-center"><Button asChild variant="outline"><Link to="/admin/batches">Go to batches</Link></Button></div>}
      </Card>
    );
  }

  const rows: [string, ReactNode][] = [
    ["Program", batch.program_name],
    ["Institution", batch.institution_name],
    ["Course", batch.course_title],
    ["Trainer", batch.trainer_name],
    ["Start date", formatDate(batch.start_date)],
    ["End date", formatDate(batch.end_date)],
    ["Students", batch.student_count],
  ];

  return (
    <div>
      <PageHeader
        title={<span className="font-mono">{batch.batch_code}</span>}
        meta={<BatchStatusBadge status={batch.status} />}
        actions={
          <>
            <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil aria-hidden="true" /> Edit</Button>
            <Button variant="outline" onClick={() => setDeleteOpen(true)}><Trash2 aria-hidden="true" /> Delete</Button>
          </>
        }
      />
      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            {rows.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{k}</dt>
                <dd className="mt-0.5 break-words">{v}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <StudentCsvUploader key={String(batch.id)} batch={batch} />

      <BatchCreatorModal open={editOpen} onOpenChange={setEditOpen} batch={batch} />
      {deleteOpen && (
        <ConfirmActionDialog
          open
          onOpenChange={setDeleteOpen}
          entityLabel="batch"
          {...deleteBatchCopy(batch)}
          tone="destructive"
          confirmLabel="Delete batch"
          successMessage={`Batch ${batch.batch_code} deleted`}
          onConfirm={async () => { await del.mutateAsync(batch.id); navigate("/admin/batches", { replace: true }); }}
        />
      )}
    </div>
  );
}
