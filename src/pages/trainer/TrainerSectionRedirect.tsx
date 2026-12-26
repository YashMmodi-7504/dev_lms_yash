import { Link, Navigate } from "react-router-dom";
import { useTrainerBatches } from "@/api/trainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { ListSkeleton, SectionError } from "@/components/learning/shared";
import type { TrainerSection } from "./TrainerBatchPicker";

const TITLES: Record<TrainerSection, string> = {
  attendance: "Attendance", "attendance-summary": "Attendance summary", questions: "Question bank", tests: "Tests",
  project: "Project setup", projects: "Project reviews", // Epic 4
};

/**
 * Menu entry for a per-batch page (/trainer/attendance etc.): opens that page for the trainer's first
 * active batch (or first batch), where the batch picker switches to any other. Keeps every page one tap from the phone menu.
 */
export function TrainerSectionRedirect({ section }: { section: TrainerSection }) {
  const batches = useTrainerBatches();
  const list = batches.data ?? [];
  const first = list.find((b) => b.status === "ACTIVE") ?? list[0];
  if (first) return <Navigate to={`/trainer/batches/${first.id}/${section}`} replace />;
  return (
    <div>
      <PageHeader title={TITLES[section]} />
      <Card>
        {batches.isLoading ? <ListSkeleton label="Loading your batches…" />
          : batches.isError ? <SectionError title="Couldn't load your batches" error={batches.error} onRetry={() => batches.refetch()} />
          : <EmptyState title="No batches assigned yet" action={<Button asChild variant="outline"><Link to="/trainer">Go to my dashboard</Link></Button>} />}
      </Card>
    </div>
  );
}
