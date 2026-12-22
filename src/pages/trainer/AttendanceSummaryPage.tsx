import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarCheck, Flag, Target } from "lucide-react";
import { useBatchAttendanceSummary } from "@/api/trainer";
import type { StudentAttendanceRow } from "@/types/learning";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  BatchAccessState, EligibilityBadge, ListSkeleton, pct, SectionError, SummaryCard, SummaryCardsSkeleton,
} from "@/components/learning/shared";
import { TrainerBatchPicker } from "./TrainerBatchPicker";

type Sort = "none" | "asc" | "desc";

/** Order by the server's attendance %; a missing % always goes last. Sorting only — no recalculation. */
function sortRows(rows: StudentAttendanceRow[], sort: Sort) {
  if (sort === "none") return rows;
  return [...rows].sort((a, b) => {
    if (a.attendance_pct === null) return b.attendance_pct === null ? 0 : 1;
    if (b.attendance_pct === null) return -1;
    return sort === "asc" ? a.attendance_pct - b.attendance_pct : b.attendance_pct - a.attendance_pct;
  });
}

/**
 * ELAM-86 · T29 — Attendance summary at /trainer/batches/:id/attendance-summary
 * (ELAM-232 layout, ELAM-233 batch totals, ELAM-234 per-student table, ELAM-235 eligibility,
 * ELAM-236 flagged students, ELAM-238 states). Every number, badge and flag is the server's.
 */
export function AttendanceSummaryPage() {
  const { id = "" } = useParams();
  const [sp, setSp] = useSearchParams();
  // Local state for an instant checkbox; mirrored to ?flagged=1 so it survives a refresh.
  const [flaggedOnly, setFlaggedOnly] = useState(sp.get("flagged") === "1");
  const toggleFlagged = (on: boolean) => { setFlaggedOnly(on); setSp(on ? { flagged: "1" } : {}, { replace: true }); };
  const [sort, setSort] = useState<Sort>("none");
  const q = useBatchAttendanceSummary(id);

  if (q.isError) {
    const access = BatchAccessState({ error: q.error, home: "/trainer" });
    if (access) return access;
  }

  const data = q.data;
  const students = data?.students ?? [];
  const count = (e: StudentAttendanceRow["eligibility"]) => students.filter((s) => s.eligibility === e).length;
  const flaggedCount = students.filter((s) => s.is_flagged).length;
  const rows = sortRows(flaggedOnly ? students.filter((s) => s.is_flagged) : students, sort);
  const nextSort: Record<Sort, Sort> = { none: "asc", asc: "desc", desc: "none" };
  const SortIcon = sort === "asc" ? ArrowUp : sort === "desc" ? ArrowDown : ArrowUpDown;

  return (
    <div>
      <PageHeader title="Attendance summary" description="How each student's attendance compares with the program's minimum." />
      <TrainerBatchPicker
        batchId={id}
        section="attendance-summary"
        extra={data ? [["Minimum attendance", <span className="font-semibold" data-testid="min-pct">{pct(data.min_attendance_pct)}</span>]] : undefined}
      />

      {q.isLoading ? (
        <>
          <SummaryCardsSkeleton label="Loading attendance totals…" />
          <Card className="mt-4"><ListSkeleton rows={5} label="Loading students…" /></Card>
        </>
      ) : q.isError || !data ? (
        <Card><SectionError title="Couldn't load the attendance summary" error={q.error} onRetry={() => q.refetch()} /></Card>
      ) : (
        <>
          {/* ELAM-235: the minimum is shown prominently, above the totals. */}
          <div className="mb-4 flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4" data-testid="min-banner">
            <Target className="size-5 shrink-0 text-primary" aria-hidden="true" />
            <p className="text-sm">
              Students need at least <strong className="text-base">{pct(data.min_attendance_pct)}</strong> attendance to be eligible for a certificate.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <SummaryCard label="Sessions" value={data.total_sessions} icon={CalendarCheck} />
            {data.average_attendance_pct !== undefined && <SummaryCard label="Average attendance" value={pct(data.average_attendance_pct)} />}
            <SummaryCard label="Meets requirement" value={count("MEETS_REQUIREMENT")} />
            <SummaryCard label="Below requirement" value={count("BELOW_REQUIREMENT")} />
            <SummaryCard label="Not evaluated" value={count("NOT_EVALUATED")} />
          </div>

          <Card className="mt-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
              <h2 className="text-sm font-semibold">Students <span className="font-normal text-muted-foreground">({rows.length} of {students.length})</span></h2>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-primary)]"
                  checked={flaggedOnly}
                  onChange={(e) => toggleFlagged(e.target.checked)}
                />
                Show flagged only ({flaggedCount})
              </label>
            </div>

            {students.length === 0 ? (
              <EmptyState title="No students in this batch yet" />
            ) : data.total_sessions === 0 ? (
              <EmptyState
                title="No attendance recorded yet"
                description="Once you record sessions, each student's attendance appears here."
                action={<Button asChild variant="outline"><Link to={`/trainer/batches/${id}/attendance`}>Record attendance</Link></Button>}
              />
            ) : rows.length === 0 ? (
              <EmptyState title="No flagged students" description="Everyone with recorded attendance meets the minimum." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead className="text-right">Recorded</TableHead>
                    <TableHead className="text-right">Present</TableHead>
                    <TableHead className="text-right">Absent</TableHead>
                    <TableHead className="text-right" aria-sort={sort === "asc" ? "ascending" : sort === "desc" ? "descending" : "none"}>
                      <button type="button" onClick={() => setSort(nextSort[sort])} className="inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        Attendance <SortIcon className="size-3.5" aria-hidden="true" />
                        <span className="sr-only">{sort === "none" ? "(not sorted)" : sort === "asc" ? "(lowest first)" : "(highest first)"}</span>
                      </button>
                    </TableHead>
                    <TableHead>Eligibility</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((s) => (
                    <TableRow
                      key={String(s.student_id)}
                      data-testid="summary-row"
                      data-flagged={s.is_flagged || undefined}
                      className={cn(s.is_flagged && "bg-destructive/5 hover:bg-destructive/10")}
                    >
                      <TableCell className="min-w-44">
                        <div className="flex items-center gap-1.5 font-medium">
                          {s.is_flagged && <Flag className="size-3.5 shrink-0 text-destructive" aria-label="Flagged" />}
                          {s.full_name}
                        </div>
                        <div className="break-all text-xs text-muted-foreground">{s.email}</div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{s.total_recorded}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.present}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.absent}</TableCell>
                      <TableCell className={cn("text-right font-medium tabular-nums", s.is_flagged && "text-destructive")} data-testid="row-pct">{pct(s.attendance_pct)}</TableCell>
                      <TableCell><EligibilityBadge value={s.eligibility} /></TableCell>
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
