import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Star } from "lucide-react";
import { useStudentTestResults } from "@/api/tests";
import type { AttemptResult } from "@/types/tests";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ListSkeleton, pct, SectionError } from "@/components/learning/shared";
import { StartAttemptButton } from "@/components/tests/StartAttemptButton";
import { TestStatusCard } from "@/components/tests/TestStatusCard";
import { ResultBadge, TestAccessState, when } from "@/components/tests/shared";

const STATUS_LABEL: Record<string, string> = { SUBMITTED: "Submitted", AUTO_SUBMITTED: "Submitted when time ran out", IN_PROGRESS: "In progress" };

/**
 * ELAM-195 · Assessment Results UI, student side at /student/tests/:id/results (ELAM-280 latest score, ELAM-281 best
 * score with Pass/Fail and attempt history, ELAM-284 API GET /api/student/tests/:id/results) plus the retake status
 * (ELAM-286–289). Every score, pass/fail and retake decision is the server's. Questions and answers are never shown here.
 */
export function StudentTestResultsPage() {
  const { id = "" } = useParams();
  const results = useStudentTestResults(id);

  if (results.isError) {
    const access = TestAccessState({ error: results.error, home: "/student" });
    if (access) return access;
  }
  const r = results.data;
  // The newest attempt by its server number (choosing a row, not working out a score).
  const latest = r?.attempts.reduce<AttemptResult | undefined>((a, x) => (!a || x.attempt_number > a.attempt_number ? x : a), undefined);
  const bestNumber = r?.best_attempt_number ?? (r?.best_score_pct != null ? r.attempts.find((a) => a.score_pct === r.best_score_pct)?.attempt_number : undefined);

  return (
    <div>
      <PageHeader title={r ? `Results: ${r.test.title}` : "Test results"} description={r?.test.batch_code ? <span className="font-mono">{r.test.batch_code}</span> : undefined} />
      {results.isLoading ? (
        <Card><ListSkeleton rows={4} label="Loading your results…" /></Card>
      ) : results.isError || !r ? (
        <Card><SectionError title="Couldn't load your results" error={results.error} onRetry={() => results.refetch()} /></Card>
      ) : r.attempts.length === 0 ? (
        <Card>
          <EmptyState
            title="You haven't taken this test yet"
            description="Your score will show here after you submit an attempt."
            action={<Button asChild variant="outline" size="sm"><Link to={`/student/tests/${id}`}><ArrowLeft aria-hidden="true" /> Go to the test</Link></Button>}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {/* ELAM-280 */}
            <Card className="p-4" data-testid="latest-score">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Latest attempt</p>
              <p className="mt-1 text-3xl font-semibold tabular-nums">{pct(latest?.score_pct)}</p>
              <p className="text-sm text-muted-foreground">
                Attempt {latest?.attempt_number}
                {latest && latest.correct !== null && latest.total !== null ? ` · ${latest.correct} of ${latest.total} correct` : ""}
              </p>
            </Card>
            {/* ELAM-281 */}
            <Card className="p-4" data-testid="best-score-card">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Best score</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <p className="text-3xl font-semibold tabular-nums">{pct(r.best_score_pct)}</p>
                <span data-testid="pass-badge"><ResultBadge passed={r.passed} /></span>
              </div>
              <p className="text-sm text-muted-foreground">Pass mark {pct(r.pass_pct)}</p>
            </Card>
          </div>

          {/* ELAM-286–289 */}
          <Card>
            <CardContent className="space-y-3 pt-6">
              <TestStatusCard
                info={{
                  ...r,
                  // The server's values; if it leaves them out, the attempts listed here are the submitted ones.
                  test_status: r.test_status ?? "CLOSED",
                  attempt_status: r.attempt_status !== undefined ? r.attempt_status : r.attempts.length ? "SUBMITTED" : null,
                  best_score_pct: r.best_score_pct, passed: r.passed, pass_pct: r.pass_pct,
                }}
              />
              {r.can_retake ? (
                <StartAttemptButton testId={id} testTitle={r.test.title} retake />
              ) : (
                <p className="text-sm text-muted-foreground" data-testid="no-retake">{r.retake_reason ?? "No retake is available for this test."}</p>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <h2 className="border-b px-4 py-3 text-sm font-semibold">Attempt history</h2>
            <Table data-testid="attempts-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Attempt</TableHead>
                  <TableHead className="text-right">Score</TableHead>
                  <TableHead className="text-right">Correct</TableHead>
                  <TableHead>Submitted</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...r.attempts].sort((a, b) => a.attempt_number - b.attempt_number).map((a) => {
                  const best = a.attempt_number === bestNumber;
                  return (
                    <TableRow key={a.attempt_number} data-testid="attempt-row" data-best={best || undefined} className={cn(best && "bg-success/10 hover:bg-success/15")}>
                      <TableCell className="whitespace-nowrap">
                        <span className="font-medium">#{a.attempt_number}</span>
                        {best && <Badge variant="success" className="ml-2"><Star aria-hidden="true" /> Best</Badge>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{pct(a.score_pct)}</TableCell>
                      <TableCell className="text-right tabular-nums">{a.correct !== null && a.total !== null ? `${a.correct} / ${a.total}` : "—"}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{when(a.submitted_at)}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{STATUS_LABEL[a.status] ?? "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}
    </div>
  );
}
