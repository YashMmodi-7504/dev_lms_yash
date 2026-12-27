import { Link } from "react-router-dom";
import { Award, CalendarCheck, ClipboardList, GraduationCap, Layers, Users, type LucideIcon } from "lucide-react";
import type { Report } from "@/types/reports";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SummaryCard } from "@/components/learning/shared";
import { reportPct as pct } from "@/api/reports";

/**
 * ELAM-179 — the six report metrics, shared by the dashboard (/admin) and the reports page (/admin/reports).
 * Values are the server's, shown as sent: 0 stays 0 and a missing value shows "—".
 * With `linked`, the three totals open the matching list page.
 */
export const STUDENTS_HELP = "Each student counted once, even if enrolled in several batches";

export function ReportCards({ report, linked = false }: { report: Report | undefined; linked?: boolean }) {
  const cards: { label: string; value: number | string | null | undefined; icon: LucideIcon; to?: string; linkLabel?: string; help?: string; testId?: string }[] = [
    { label: "Total programs", value: report?.total_programs, icon: Layers, to: "/admin/programs", linkLabel: "View programs" },
    { label: "Total batches", value: report?.total_batches, icon: ClipboardList, to: "/admin/batches", linkLabel: "View batches" },
    // total_students counts each student once across the batches in scope; the by-batch "Enrolled" numbers count
    // enrolments, so they can add up to more (API_CONTRACT question on the definition).
    { label: "Students (unique)", value: report?.total_students, icon: Users, to: "/admin/users?role=STUDENT", linkLabel: "View students", help: STUDENTS_HELP, testId: "summary-total-students" },
    { label: "Average attendance", value: pct(report?.avg_attendance_pct), icon: CalendarCheck },
    { label: "Course completion", value: pct(report?.completion_pct), icon: GraduationCap },
    { label: "Certification rate", value: pct(report?.certification_rate_pct), icon: Award },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" data-testid="report-cards">
      {cards.map((c) =>
        linked && c.to ? (
          <Link
            key={c.label}
            to={c.to}
            aria-label={`${c.label}: ${c.value ?? "not available"}. ${c.linkLabel}`}
            className="block rounded-lg transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SummaryCard label={c.label} value={c.value} icon={c.icon} hint={`${c.linkLabel} →`} help={c.help} testId={c.testId} />
          </Link>
        ) : (
          <SummaryCard key={c.label} label={c.label} value={c.value} icon={c.icon} help={c.help} testId={c.testId} />
        ),
      )}
    </div>
  );
}

export function ReportCardsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {Array.from({ length: 6 }, (_, i) => (
        <Card key={i} className="space-y-2 p-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-14" />
        </Card>
      ))}
    </div>
  );
}
