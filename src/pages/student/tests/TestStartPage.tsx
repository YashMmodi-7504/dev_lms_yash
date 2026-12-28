import { Link, useParams } from "react-router-dom";
import { BarChart3, CalendarClock, Clock, Info, Lock, PlayCircle } from "lucide-react";
import { useStudentTest } from "@/api/tests";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ListSkeleton, SectionError } from "@/components/learning/shared";
import { BATCH_CLOSED_MESSAGE, StartAttemptButton } from "@/components/tests/StartAttemptButton";
import { TestStatusCard } from "@/components/tests/TestStatusCard";
import { Fact, marksText, minutes, TestAccessState, when } from "@/components/tests/shared";

const RULES = [
  "You can have one attempt open at a time.",
  "Your answers are saved automatically as you go.",
  "The timer keeps running if you leave the page. When it reaches zero, the test is submitted for you.",
  "After you submit, you can't go back and change your answers.",
];

/**
 * ELAM-194 · Test start page at /student/tests/:id. Shows the test, the rules and the TestStatusCard (ELAM-286),
 * then Start / Resume / Retake (ELAM-288) as the server allows. Every refusal reason comes from the server.
 */
export function TestStartPage() {
  const { id = "" } = useParams();
  const test = useStudentTest(id);

  if (test.isError) {
    const access = TestAccessState({ error: test.error, home: "/student" });
    if (access) return access;
  }
  const t = test.data;
  const used = t?.attempts_used ?? 0;

  return (
    <div>
      <PageHeader title={t?.title ?? "Test"} description={t ? <><span className="font-mono">{t.batch.batch_code}</span>{t.batch.program_name ? ` · ${t.batch.program_name}` : ""}</> : undefined} />
      {test.isLoading ? (
        <Card><ListSkeleton rows={4} label="Loading test…" /></Card>
      ) : test.isError || !t ? (
        <Card><SectionError title="Couldn't load this test" error={test.error} onRetry={() => test.refetch()} /></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <Card>
            <CardContent className="space-y-5 pt-6">
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Fact label="Questions"><span data-testid="test-questions">{t.question_count}</span></Fact>
                <Fact label="Duration">{minutes(t.duration_minutes)}</Fact>
                {marksText(t.total_marks) && <Fact label="Total marks"><span data-testid="total-marks">{t.total_marks}</span></Fact>}
                <Fact label="Opens">{when(t.opens_at)}</Fact>
                <Fact label="Closes">{when(t.closes_at)}</Fact>
              </dl>
              <div>
                <h2 className="mb-2 text-sm font-semibold">Before you start</h2>
                <ul className="space-y-1.5 text-sm" data-testid="test-rules">
                  {RULES.map((r) => (
                    <li key={r} className="flex items-start gap-2"><Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />{r}</li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardContent className="space-y-4 pt-6">
              <TestStatusCard info={t} />
              {t.batch.status === "CLOSED" ? (
                // The server says the batch is closed (not worked out from dates): no Start, Resume or Retake.
                <Alert data-testid="batch-closed-note">
                  <Lock />
                  <AlertTitle>This batch is closed</AlertTitle>
                  <AlertDescription>{BATCH_CLOSED_MESSAGE.replace("This batch is closed. ", "")}</AlertDescription>
                </Alert>
              ) : t.in_progress_attempt_id !== undefined && t.in_progress_attempt_id !== null ? (
                <div className="space-y-2">
                  <p className="text-sm">You have an attempt in progress. The timer is still running.</p>
                  <Button asChild data-testid="resume-test">
                    <Link to={`/student/tests/${t.id}/attempt/${t.in_progress_attempt_id}`}><PlayCircle aria-hidden="true" /> Resume test</Link>
                  </Button>
                </div>
              ) : t.test_status === "SCHEDULED" ? (
                <Alert>
                  <CalendarClock />
                  <AlertTitle>Not open yet</AlertTitle>
                  <AlertDescription>This test opens on {when(t.opens_at)}.</AlertDescription>
                </Alert>
              ) : t.test_status === "OPEN" && used === 0 ? (
                <StartAttemptButton testId={t.id} testTitle={t.title} />
              ) : used > 0 && t.can_retake ? (
                <StartAttemptButton testId={t.id} testTitle={t.title} retake />
              ) : t.test_status === "CLOSED" && used === 0 ? (
                <Alert>
                  <Clock />
                  <AlertTitle>This test has closed</AlertTitle>
                  <AlertDescription>The window ended before you took it.</AlertDescription>
                </Alert>
              ) : (
                <p className="text-sm text-muted-foreground" data-testid="no-retake">{t.retake_reason ?? "This test can't be taken again."}</p>
              )}
              {used > 0 && (
                <Button asChild variant="outline" size="sm">
                  <Link to={`/student/tests/${t.id}/results`}><BarChart3 aria-hidden="true" /> View results</Link>
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
