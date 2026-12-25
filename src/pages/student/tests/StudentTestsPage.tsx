import { Link } from "react-router-dom";
import { ArrowRight, BarChart3 } from "lucide-react";
import { useStudentTests } from "@/api/tests";
import type { StudentTest } from "@/types/tests";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { ListSkeleton, SectionError } from "@/components/learning/shared";
import { TestStatusCard } from "@/components/tests/TestStatusCard";
import { marksText, minutes, when } from "@/components/tests/shared";

/**
 * ELAM-194 · My tests at /student/tests (assumed GET /api/student/tests): every published test in the student's batches,
 * in the server's order, each with its TestStatusCard (ELAM-286).
 */
export function StudentTestsPage() {
  const tests = useStudentTests();
  return (
    <div>
      <PageHeader title="My tests" description="Tests from all your batches: when they open, how long they take and how you did." />
      {tests.isLoading ? (
        <Card><ListSkeleton rows={4} label="Loading your tests…" /></Card>
      ) : tests.isError ? (
        <Card><SectionError title="Couldn't load your tests" error={tests.error} onRetry={() => tests.refetch()} /></Card>
      ) : !tests.data?.length ? (
        <Card><EmptyState title="No tests yet" description="When your trainer publishes a test, it will appear here." /></Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2" aria-label="My tests">
          {tests.data.map((t) => <TestCard key={String(t.id)} t={t} />)}
        </ul>
      )}
    </div>
  );
}

export function TestCard({ t }: { t: StudentTest }) {
  const hasAttempts = (t.attempts_used ?? 0) > 0;
  return (
    <li className="flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm" data-testid="student-test">
      <div className="min-w-0">
        <p className="break-words font-medium">{t.title}</p>
        <p className="text-xs text-muted-foreground">
          <span className="font-mono">{t.batch.batch_code}</span> · {t.question_count} questions · {minutes(t.duration_minutes)}
          {marksText(t.total_marks) && <span data-testid="total-marks"> · {marksText(t.total_marks)}</span>}
        </p>
        <p className="text-xs text-muted-foreground">{when(t.opens_at)} – {when(t.closes_at)}</p>
      </div>
      <TestStatusCard info={t} compact />
      <div className="mt-auto flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link to={`/student/tests/${t.id}`} aria-label={`Open ${t.title}`}>Open test <ArrowRight aria-hidden="true" /></Link>
        </Button>
        {hasAttempts && (
          <Button asChild size="sm" variant="outline">
            <Link to={`/student/tests/${t.id}/results`} aria-label={`Results for ${t.title}`}><BarChart3 aria-hidden="true" /> Results</Link>
          </Button>
        )}
      </div>
    </li>
  );
}
