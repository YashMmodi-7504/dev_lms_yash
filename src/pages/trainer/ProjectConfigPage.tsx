import { Link, useParams } from "react-router-dom";
import { ClipboardCheck, Lock } from "lucide-react";
import { ApiError } from "@/api/client";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BatchAccessState, ListSkeleton, SectionError } from "@/components/learning/shared";
import { ProgramRulesPanel, formatDateTime } from "@/components/projects/shared";
import { ProjectBriefForm } from "@/components/projects/ProjectBriefForm";
import { TrainerBatchPicker, useTrainerBatch } from "./TrainerBatchPicker";

/**
 * ELAM-25 · T39 — Batch project configuration at /trainer/batches/:id/project (ELAM-72, 73, 295–298; API ELAM-24).
 * The saved configuration is read from the trainer's batch data (GET /trainer/batches — assumed fields), not a new endpoint.
 * The program rules are read-only here. A closed batch is read-only; another trainer's batch shows the no-access screen.
 */
export function ProjectConfigPage() {
  const { id = "" } = useParams();
  const { batch, batches } = useTrainerBatch(id);

  if (batches.isSuccess && !batch) {
    return BatchAccessState({ error: new ApiError(403, "BATCH_ACCESS_DENIED", ""), home: "/trainer" });
  }
  const closed = batch?.status === "CLOSED";

  return (
    <div>
      <PageHeader
        title="Project setup"
        description="Set the capstone project title, brief and submission deadline for this batch."
        actions={batch && (
          <Button asChild variant="outline">
            <Link to={`/trainer/batches/${batch.id}/projects`}><ClipboardCheck aria-hidden="true" /> Project reviews</Link>
          </Button>
        )}
      />
      <TrainerBatchPicker batchId={id} section="project" />

      {batches.isLoading ? (
        <Card><ListSkeleton rows={4} label="Loading the project…" /></Card>
      ) : batches.isError ? (
        <Card><SectionError title="Couldn't load your batches" error={batches.error} onRetry={() => batches.refetch()} /></Card>
      ) : batch ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Project brief</CardTitle>
              {batch.project_title
                ? <p className="text-sm text-muted-foreground" data-testid="config-status">Saved · deadline {formatDateTime(batch.project_deadline)}</p>
                : <p className="text-sm text-muted-foreground" data-testid="config-status">Not set up yet — students can't register until you save it.</p>}
            </CardHeader>
            <CardContent className="space-y-4">
              {closed && (
                <Alert data-testid="config-closed">
                  <Lock />
                  <AlertTitle>This batch is closed</AlertTitle>
                  <AlertDescription>Its project can be viewed but not changed.</AlertDescription>
                </Alert>
              )}
              <ProjectBriefForm key={String(batch.id)} batch={batch} readOnly={closed} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Program rules</CardTitle></CardHeader>
            <CardContent><ProgramRulesPanel rules={batch.project_rules} /></CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
