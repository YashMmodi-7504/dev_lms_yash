import { Link } from "react-router-dom";
import { ArrowRight, BookOpen, CalendarCheck, CheckCircle2, FolderKanban, Layers, Lock, PlayCircle } from "lucide-react";
import { useEnrollments, useStudentSummary } from "@/api/student";
import { studentLabel, useStudentTests } from "@/api/tests";
import { useAuth } from "@/auth/useAuth";
import type { Enrollment } from "@/types/learning";
import type { StudentTest } from "@/types/tests";
import { formatDate } from "@/lib/catalog";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { StudentCertificates } from "@/components/certification/StudentCertificates";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProgressBar } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/states";
import {
  BatchStatusPill, EligibilityBadge, ListSkeleton, pct, SectionError, SectionTitle, SummaryCard, SummaryCardsSkeleton,
} from "@/components/learning/shared";
import { TestStatusCard } from "@/components/tests/TestStatusCard";

const dateTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
};

/** Tests still to take: upcoming or open, by the server's status. */
/** ELAM-275: the dashboard lists tests labelled Upcoming, Available or Ongoing (labels mapped from the server's values). */
const isUpcoming = (t: StudentTest) => ["UPCOMING", "AVAILABLE", "ONGOING"].includes(studentLabel(t));

/** Group enrollments by program, keeping the server's order (ELAM-58). */
function byProgram(list: Enrollment[]) {
  const groups = new Map<string, { name: string; items: Enrollment[] }>();
  for (const e of list) {
    const key = String(e.program.id ?? e.program.name);
    const g = groups.get(key) ?? { name: e.program.name, items: [] };
    g.items.push(e);
    groups.set(key, g);
  }
  return [...groups.values()];
}

/**
 * ELAM-18 · T23 — Student dashboard at /student (ELAM-57 layout, ELAM-59 cards, ELAM-58 enrollments,
 * ELAM-208 progress and attendance, ELAM-209 tests and certificates, ELAM-210 APIs, ELAM-211 states).
 * The summary and the enrollments are separate requests, so each section loads and fails on its own.
 */
export function StudentDashboardPage() {
  const { user } = useAuth();
  const summary = useStudentSummary();
  const enrollments = useEnrollments();
  const tests = useStudentTests();
  const upcoming = (tests.data ?? []).filter(isUpcoming);
  const s = summary.data;

  return (
    <div>
      <PageHeader title="Dashboard" description={`Welcome${user ? `, ${user.full_name.split(" ")[0]}` : ""}. Your courses, attendance, tests and certificates.`} />

      {/* ELAM-59 */}
      <section aria-labelledby="student-summary-heading">
        <h2 id="student-summary-heading" className="sr-only">Summary</h2>
        {summary.isLoading ? (
          <SummaryCardsSkeleton label="Loading summary…" />
        ) : summary.isError ? (
          <Card><SectionError title="Couldn't load your summary" error={summary.error} onRetry={() => summary.refetch()} /></Card>
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SummaryCard label="Programs" value={s?.total_programs} icon={Layers} />
            <SummaryCard label="Batches" value={s?.total_batches} icon={BookOpen} />
            <SummaryCard label="Active" value={s?.active_batches} icon={CheckCircle2} />
            <SummaryCard label="Closed" value={s?.closed_batches} icon={Lock} />
          </div>
        )}
      </section>

      {/* ELAM-58 / ELAM-208 */}
      <section aria-labelledby="enrollments-heading">
        <SectionTitle><span id="enrollments-heading">My batches</span></SectionTitle>
        {enrollments.isLoading ? (
          <Card><ListSkeleton label="Loading your batches…" /></Card>
        ) : enrollments.isError ? (
          <Card><SectionError title="Couldn't load your batches" error={enrollments.error} onRetry={() => enrollments.refetch()} /></Card>
        ) : !enrollments.data?.length ? (
          <Card><EmptyState title="You're not enrolled in any batch yet" description="When your institution adds you to a batch, it will appear here." /></Card>
        ) : (
          <div className="space-y-5">
            {byProgram(enrollments.data).map((g) => (
              <div key={g.name} data-testid="program-group">
                <h3 className="mb-2 text-sm font-semibold text-muted-foreground">{g.name}</h3>
                <div className="grid gap-3 md:grid-cols-2">
                  {g.items.map((e) => <EnrollmentCard key={String(e.batch.id)} e={e} />)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-x-4 lg:grid-cols-2">
        {/* ELAM-209: upcoming tests, from GET /api/student/tests (ELAM-194), each with its TestStatusCard (ELAM-286) */}
        <section aria-labelledby="tests-heading">
          <SectionTitle action={<Button asChild variant="link" size="sm" className="px-0"><Link to="/student/tests">All my tests <ArrowRight aria-hidden="true" /></Link></Button>}>
            <span id="tests-heading">Upcoming tests</span>
          </SectionTitle>
          <Card>
            {tests.isLoading ? <ListSkeleton label="Loading tests…" />
              : tests.isError ? <SectionError title="Couldn't load your tests" error={tests.error} onRetry={() => tests.refetch()} />
              : upcoming.length === 0 ? <EmptyState title="No upcoming tests" description="You're all caught up." />
              : <ul className="divide-y" aria-label="Upcoming tests">{upcoming.map((t) => <TestItem key={String(t.id)} t={t} />)}</ul>}
          </Card>
        </section>

        {/* ELAM-209 / ELAM-31 (Epic 5): certificates, batch by batch, from each enrollment's `certificate` */}
        <StudentCertificates enrollments={enrollments} />
      </div>
    </div>
  );
}

function EnrollmentCard({ e }: { e: Enrollment }) {
  const b = e.batch;
  const hasProgress = typeof e.progress_pct === "number";
  return (
    <Card className="flex flex-col gap-3 p-4" data-testid="enrollment">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-sm font-medium">{b.batch_code}</p>
          <p className="break-words font-medium">{b.course_title}</p>
          <p className="text-xs text-muted-foreground">{b.institution_name} · {formatDate(b.start_date)} – {formatDate(b.end_date)}</p>
        </div>
        <BatchStatusPill status={b.status} />
      </div>

      <div className="space-y-1">
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">Course progress</span>
          <span className="font-medium tabular-nums" data-testid="enrollment-progress">{hasProgress ? pct(e.progress_pct) : "Not available yet"}</span>
        </div>
        {hasProgress && <ProgressBar value={e.progress_pct as number} label={`Course progress for ${b.batch_code}`} />}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>
          <span className="text-muted-foreground">Attendance </span>
          <span className="font-medium tabular-nums" data-testid="enrollment-attendance">{pct(e.attendance_pct)}</span>
          <span className="text-muted-foreground"> · minimum {pct(e.min_attendance_pct)}</span>
        </span>
        {e.eligibility !== undefined ? <EligibilityBadge value={e.eligibility} /> : <Badge variant="muted">Not available yet</Badge>}
      </div>

      <div className="mt-auto flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link to={`/student/batches/${b.id}/learn`} aria-label={`Continue learning in ${b.batch_code}`}><PlayCircle aria-hidden="true" /> Continue learning</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link to={`/student/batches/${b.id}/attendance`} aria-label={`My attendance in ${b.batch_code}`}><CalendarCheck aria-hidden="true" /> My attendance</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link to={`/student/batches/${b.id}/project`} aria-label={`Project for ${b.batch_code}`}><FolderKanban aria-hidden="true" /> Project</Link>
        </Button>
      </div>
    </Card>
  );
}

function TestItem({ t }: { t: StudentTest }) {
  return (
    <li className="space-y-2 p-4" data-testid="test-item">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-medium">{t.title}</p>
          <p className="text-xs text-muted-foreground"><span className="font-mono">{t.batch.batch_code}</span> · {dateTime(t.opens_at)} – {dateTime(t.closes_at)}</p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link to={`/student/tests/${t.id}`} aria-label={`Open ${t.title}`}>Open</Link>
        </Button>
      </div>
      <TestStatusCard info={t} compact />
    </li>
  );
}
