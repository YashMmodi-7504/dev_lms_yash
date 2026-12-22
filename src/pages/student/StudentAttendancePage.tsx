import { useParams } from "react-router-dom";
import { CalendarCheck, CalendarX, ListChecks, Target } from "lucide-react";
import { useMyAttendance } from "@/api/student";
import { formatDate } from "@/lib/catalog";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  BatchAccessState, BatchStatusPill, EligibilityBadge, InfoList, ListSkeleton, pct, SectionError, SummaryCard, SummaryCardsSkeleton,
} from "@/components/learning/shared";

/**
 * ELAM-241 — the student's own attendance at /student/batches/:id/attendance (ELAM-237 API, ELAM-238 states).
 * The %, counts and eligibility are the server's.
 */
export function StudentAttendancePage() {
  const { id = "" } = useParams();
  const q = useMyAttendance(id);

  if (q.isError) {
    const access = BatchAccessState({ error: q.error, home: "/student" });
    if (access) return access;
  }

  const d = q.data;
  return (
    <div>
      <PageHeader title="My attendance" description="Your attendance in this batch and the minimum you need for a certificate." />
      {q.isLoading ? (
        <>
          <SummaryCardsSkeleton label="Loading your attendance…" />
          <Card className="mt-4"><ListSkeleton rows={4} label="Loading sessions…" /></Card>
        </>
      ) : q.isError || !d ? (
        <Card><SectionError title="Couldn't load your attendance" error={q.error} onRetry={() => q.refetch()} /></Card>
      ) : (
        <>
          <Card className="mb-4 space-y-4 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-medium">{d.batch.batch_code}</span>
              <BatchStatusPill status={d.batch.status} />
            </div>
            <InfoList items={[
              ["Program", d.batch.program_name],
              ["Course", d.batch.course_title],
              ["Dates", `${formatDate(d.batch.start_date)} – ${formatDate(d.batch.end_date)}`],
            ]} />
          </Card>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4" data-testid="my-attendance-banner">
            <div className="flex items-center gap-3">
              <Target className="size-5 shrink-0 text-primary" aria-hidden="true" />
              <p className="text-sm">
                Your attendance is <strong className="text-base" data-testid="my-pct">{pct(d.attendance_pct)}</strong>. The minimum is <strong data-testid="my-min">{pct(d.min_attendance_pct)}</strong>.
              </p>
            </div>
            <EligibilityBadge value={d.eligibility} />
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <SummaryCard label="Sessions recorded" value={d.total_recorded} icon={ListChecks} />
            <SummaryCard label="Present" value={d.present} icon={CalendarCheck} />
            <SummaryCard label="Absent" value={d.absent} icon={CalendarX} />
          </div>

          <Card className="mt-4 min-w-0">
            <h2 className="border-b px-4 py-3 text-sm font-semibold">Session by session</h2>
            {d.sessions === undefined ? (
              <EmptyState title="Session details aren't available yet" />
            ) : d.sessions.length === 0 ? (
              <EmptyState title="No sessions recorded yet" description="Your attendance appears here once your trainer records a session." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Date</TableHead><TableHead>Topic</TableHead><TableHead>Status</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {d.sessions.map((s, i) => (
                    <TableRow key={`${s.date}-${i}`} data-testid="my-session">
                      <TableCell className="whitespace-nowrap">{formatDate(s.date)}</TableCell>
                      <TableCell className="min-w-40">{s.topic}</TableCell>
                      <TableCell>
                        {s.status === "PRESENT" ? <Badge variant="success">Present</Badge> : s.status === "ABSENT" ? <Badge variant="destructive">Absent</Badge> : <Badge variant="muted">Not marked</Badge>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
