import { Link, useParams } from "react-router-dom";
import { Info, Lock, Hourglass } from "lucide-react";
import { useAuth } from "@/auth/useAuth";
import { useEnrollments } from "@/api/student";
import { useMySubmission, useMyTeam } from "@/api/projects";
import { ApiError } from "@/api/client";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { BatchAccessState, BatchStatusPill, ListSkeleton, SectionError } from "@/components/learning/shared";
import { ProgramRulesPanel, dueText, formatDateTime } from "@/components/projects/shared";
import { TeamBuilderPanel } from "@/components/projects/TeamBuilderPanel";
import { SubmissionPanel } from "@/components/projects/ProjectUploadBox";

/**
 * Epic 4 student capstone page at /student/batches/:id/project.
 * Participation (ELAM-27: solo or team) first, then Submission (ELAM-333). The project header comes from the
 * enrolment's batch (assumed fields); participation and submission come from my-team and my-submission.
 * Every rule is the server's: buttons show only when the server's data allows the action.
 */
export function StudentProjectPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const enrollments = useEnrollments();
  const enrollment = enrollments.data?.find((e) => String(e.batch.id) === String(id));
  const batch = enrollment?.batch;
  const configured = !!batch?.project_title;
  const myTeam = useMyTeam(id, configured);
  const mySub = useMySubmission(id, configured);

  if (enrollments.isSuccess && !batch) {
    return BatchAccessState({ error: new ApiError(403, "BATCH_ACCESS_DENIED", ""), home: "/student" });
  }
  const access = BatchAccessState({ error: myTeam.error, home: "/student" });
  if (access) return access;

  if (enrollments.isLoading) return <Card><ListSkeleton rows={5} label="Loading the project…" /></Card>;
  if (enrollments.isError) return <Card><SectionError title="Couldn't load your batches" error={enrollments.error} onRetry={() => enrollments.refetch()} /></Card>;
  if (!batch) return null;

  const rules = batch.project_rules;
  const closed = batch.status === "CLOSED";
  const passed = dueText(batch.project_deadline) === "Deadline passed";
  const lockReason = closed ? "This batch is closed." : passed ? "The project deadline has passed." : null;

  return (
    <div>
      <PageHeader
        title={batch.project_title || "Capstone project"}
        meta={<><span className="font-mono text-sm text-muted-foreground">{batch.batch_code}</span><BatchStatusPill status={batch.status} /></>}
        description={enrollment.program.name}
      />

      {!configured ? (
        <Card>
          <EmptyState
            title="Your trainer hasn't published the project yet"
            description="You'll be able to register solo or create a team once the project brief is published."
            action={<Button asChild variant="outline"><Link to="/student">Go to my dashboard</Link></Button>}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Project brief</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="whitespace-pre-line break-words text-sm" data-testid="project-brief">{batch.project_brief}</p>
              <p className="text-sm" data-testid="project-deadline">
                <span className="text-muted-foreground">Submission deadline: </span>
                <span className="font-medium">{formatDateTime(batch.project_deadline)}</span>
                {dueText(batch.project_deadline) && <span className="ml-2 font-medium text-primary">· {dueText(batch.project_deadline)}</span>}
              </p>
              <ProgramRulesPanel rules={rules} note={false} />
              {rules && !rules.project_required && (
                <Alert data-testid="project-optional">
                  <Info />
                  <AlertTitle>This project is optional</AlertTitle>
                  <AlertDescription>Your program doesn't require it, but you're welcome to take part.</AlertDescription>
                </Alert>
              )}
              {closed && (
                <Alert data-testid="project-closed">
                  <Lock />
                  <AlertTitle>This batch is closed</AlertTitle>
                  <AlertDescription>You can view your project, but nothing can be changed.</AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Participation</CardTitle></CardHeader>
            <CardContent data-testid="participation-section">
              {myTeam.isLoading ? <ListSkeleton rows={3} label="Loading your team…" />
                : myTeam.isError ? <SectionError title="Couldn't load your team" error={myTeam.error} onRetry={() => myTeam.refetch()} />
                : myTeam.data && rules ? (
                  <TeamBuilderPanel batchId={id} rules={rules} myTeam={myTeam.data} meId={user?.id} locked={closed || passed} lockReason={lockReason} />
                ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Submission</CardTitle></CardHeader>
            <CardContent data-testid="submission-section">
              {myTeam.data && !myTeam.data.mode ? (
                <div className="flex items-start gap-3 rounded-lg bg-muted/50 p-4 text-sm" data-testid="submission-not-registered">
                  <Hourglass className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <p>Choose solo or create a team first. Then you can submit your project here.</p>
                </div>
              ) : mySub.isLoading || myTeam.isLoading ? <ListSkeleton rows={3} label="Loading your submission…" />
                : mySub.isError ? <SectionError title="Couldn't load your submission" error={mySub.error} onRetry={() => mySub.refetch()} />
                : mySub.data ? (
                  <SubmissionPanel
                    batchId={id}
                    data={mySub.data}
                    teamId={myTeam.data?.mode === "TEAM" && myTeam.data.team ? myTeam.data.team.id : null}
                  />
                ) : null}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
