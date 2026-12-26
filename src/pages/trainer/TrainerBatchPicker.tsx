import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useTrainerBatches } from "@/api/trainer";
import type { EntityId } from "@/types/admin";
import type { LearningBatch } from "@/types/learning";
import { formatDate } from "@/lib/catalog";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { BatchStatusPill, InfoList } from "@/components/learning/shared";
import { Skeleton } from "@/components/ui/skeleton";

export type TrainerSection = "attendance" | "attendance-summary" | "questions" | "tests" | "project" | "projects";

/** The trainer's own batch, found in their batch list (undefined while loading or when it isn't theirs). */
export function useTrainerBatch(batchId: EntityId) {
  const batches = useTrainerBatches();
  const batch = batches.data?.find((b) => String(b.id) === String(batchId));
  return { batch, batches };
}

/**
 * Batch picker for the per-batch trainer pages (ELAM-67, ELAM-232, ELAM-247). Lists only the trainer's own
 * batches; picking one changes the URL. Shows the selected batch's code, program and course.
 */
export function TrainerBatchPicker({ batchId, section, extra }: { batchId: EntityId; section: TrainerSection; extra?: [string, ReactNode][] }) {
  const navigate = useNavigate();
  const { batch, batches } = useTrainerBatch(batchId);
  const list: LearningBatch[] = batches.data ?? [];

  return (
    <Card className="mb-4">
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-end gap-3">
          <label className="w-full space-y-1.5 sm:w-80">
            <span className="text-sm font-medium">Batch</span>
            {batches.isLoading ? (
              <Skeleton className="h-9 w-full" />
            ) : (
              <NativeSelect
                aria-label="Batch"
                value={batch ? String(batch.id) : ""}
                onChange={(e) => { if (e.target.value) navigate(`/trainer/batches/${e.target.value}/${section}`); }}
              >
                {!batch && <option value="">Choose a batch…</option>}
                {list.map((b) => <option key={String(b.id)} value={String(b.id)}>{b.batch_code} · {b.program_name}</option>)}
              </NativeSelect>
            )}
          </label>
          {batch && <BatchStatusPill status={batch.status} />}
        </div>
        {batch && (
          <InfoList
            items={[
              ["Batch code", <span className="font-mono">{batch.batch_code}</span>],
              ["Program", batch.program_name],
              ["Course", batch.course_title],
              ["Institution", batch.institution_name],
              ["Dates", `${formatDate(batch.start_date)} – ${formatDate(batch.end_date)}`],
              ...(extra ?? []),
            ]}
          />
        )}
      </CardContent>
    </Card>
  );
}
