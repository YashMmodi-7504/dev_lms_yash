import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Lock, SearchX } from "lucide-react";
import type { ApiError } from "@/api/client";
import type { StudentTestStatus, TestState } from "@/types/tests";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/** Shared pieces for the Epic 3 assessment screens (ELAM-192, 194, 195, 196). */

const dateTimeFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
/** "24 Dec 2026, 10:00 am", or "—" for a missing or bad date. */
export const when = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : dateTimeFmt.format(d);
};

export const minutes = (n: number | null | undefined) => (typeof n === "number" ? `${n} min` : "—");

const TRAINER_STATE: Record<TestState, { label: string; variant: "default" | "success" | "muted" }> = {
  SCHEDULED: { label: "Scheduled", variant: "default" },
  OPEN: { label: "Open", variant: "success" },
  CLOSED: { label: "Closed", variant: "muted" },
};
/** The server's test status as sent (Scheduled / Open / Closed). A missing or unknown value shows "—", never a guess. */
export const TestStateBadge = ({ state }: { state: TestState | null | undefined }) => {
  const s = state ? TRAINER_STATE[state] : undefined;
  return s
    ? <Badge variant={s.variant} data-testid="test-state">{s.label}</Badge>
    : <span className="text-sm text-muted-foreground" data-testid="test-state" title="The server didn't send a status">—</span>;
};

const STUDENT_STATUS: Record<StudentTestStatus, { label: string; variant: "default" | "success" | "muted" | "warning" }> = {
  UPCOMING: { label: "Upcoming", variant: "default" },
  AVAILABLE: { label: "Available", variant: "success" },
  ONGOING: { label: "Ongoing", variant: "warning" },
  COMPLETED: { label: "Completed", variant: "muted" },
  CLOSED: { label: "Closed", variant: "muted" },
};
/** ELAM-275 student label: Upcoming / Available / Ongoing / Completed / Closed. */
export const StudentTestBadge = ({ status }: { status: StudentTestStatus }) => {
  const s = STUDENT_STATUS[status];
  return <Badge variant={s.variant} data-testid="student-test-status">{s.label}</Badge>;
};

/** "50 marks", or null when the server didn't send total marks. */
export const marksText = (n: number | null | undefined) => (typeof n === "number" ? `${n} ${n === 1 ? "mark" : "marks"}` : null);

/** Pass / Fail / Not attempted, straight from the server's `passed` (null = no attempt yet). */
export const ResultBadge = ({ passed }: { passed: boolean | null | undefined }) =>
  passed === true ? <Badge variant="success">Passed</Badge>
    : passed === false ? <Badge variant="destructive">Failed</Badge>
      : <Badge variant="muted">Not attempted</Badge>;

/** Friendly screen for a test the user can't open (403) or that doesn't exist (404); null for any other error. */
export function TestAccessState({ error, home }: { error: unknown; home: string }) {
  const status = (error as ApiError | null)?.status;
  if (status !== 403 && status !== 404) return null;
  const denied = status === 403;
  const Icon = denied ? Lock : SearchX;
  return (
    <Card className="flex flex-col items-center gap-2 px-4 py-14 text-center" data-testid={denied ? "test-no-access" : "test-not-found"}>
      <Icon className="size-8 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-lg font-semibold">{denied ? "You don't have access to this test" : "Test not found"}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        {denied ? "It belongs to a batch you're not part of. If you think this is a mistake, contact your administrator." : "This test doesn't exist, or it may have been removed."}
      </p>
      <Button asChild variant="outline" className="mt-2"><Link to={home}>Go to my dashboard</Link></Button>
    </Card>
  );
}

/** Small label/value row used in the test info cards. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{children}</dd>
    </div>
  );
}
