import { useMemo, useState } from "react";
import { CheckCircle2, Loader2, Search, Users, XCircle } from "lucide-react";
import type { ApiError } from "@/api/client";
import { useEligibility } from "@/api/certification";
import type { EntityId } from "@/types/admin";
import type { EligibilityStudent, IneligibilityReason, StudentEligibility } from "@/types/certification";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SectionTitle, SummaryCard } from "@/components/learning/shared";
import { cn } from "@/lib/utils";

type Filter = "ALL" | StudentEligibility;

/** A number exactly as the server sent it, as a percentage. */
const exactPct = (n: number) => `${n}%`;

export const EligibilityBadge = ({ status }: { status: StudentEligibility }) =>
  status === "ELIGIBLE" ? <Badge variant="success">Eligible</Badge> : <Badge variant="destructive">Not eligible</Badge>;

/** The server's message, plus a small "62% / 75%" chip when it sent both numbers. */
export function ReasonList({ reasons }: { reasons: IneligibilityReason[] }) {
  if (!reasons.length) return <span className="text-muted-foreground">—</span>;
  return (
    <ul className="space-y-1" aria-label="Reasons" data-testid="reasons">
      {reasons.map((r, i) => (
        <li key={`${r.code}-${i}`} className="flex flex-wrap items-center gap-1.5 text-sm" data-testid="reason">
          <span className="break-words">{r.message}</span>
          {typeof r.actual === "number" && typeof r.required === "number" && (
            <span className="rounded border bg-muted px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground" data-testid="reason-chip">
              {exactPct(r.actual)} / {exactPct(r.required)}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * ELAM-29 · subtasks 377–381 — eligibility results for a closed batch (Super Admin).
 * Counts come from the server's summary (never counted here). While the check is PENDING the panel says so and the
 * query refetches every 5 seconds; no rows are shown until it is COMPLETED.
 */
export function EligibilityPanel({ batchId }: { batchId: EntityId }) {
  const q = useEligibility(batchId, true);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [search, setSearch] = useState("");
  const data = q.data;

  const rows = useMemo(() => {
    const list = data?.status === "COMPLETED" ? data.students : [];
    const s = search.trim().toLowerCase();
    return list.filter((st) => (filter === "ALL" || st.status === filter) && (!s || `${st.name} ${st.email}`.toLowerCase().includes(s)));
  }, [data, filter, search]);

  let body;
  if (q.isLoading) {
    body = <PanelSkeleton label="Loading eligibility results…" />;
  } else if (q.isError) {
    const err = q.error as ApiError | null;
    body = err?.status === 403
      ? <EmptyState title="You don't have access to eligibility results" description="Only a Super Admin can see them." />
      : <ErrorState title="Couldn't load eligibility results" message={err?.message} onRetry={() => q.refetch()} />;
  } else if (!data || data.status === "PENDING") {
    body = (
      <div data-testid="eligibility-pending">
        <div role="status" aria-live="polite" className="flex items-center gap-2 border-b p-4 text-sm">
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
          <span><span className="font-medium">Eligibility check in progress.</span> This page updates by itself when it's done.</span>
        </div>
        <PanelSkeleton label="Waiting for eligibility results…" />
      </div>
    );
  } else if (data.summary.evaluated === 0 && data.students.length === 0) {
    body = <EmptyState title="No students in this batch" description="There was nobody to check for a certificate." />;
  } else {
    const chips: { value: Filter; label: string; count: number }[] = [
      { value: "ALL", label: "All", count: data.summary.evaluated },
      { value: "ELIGIBLE", label: "Eligible", count: data.summary.eligible },
      { value: "NOT_ELIGIBLE", label: "Not eligible", count: data.summary.notEligible },
    ];
    body = (
      <div data-testid="eligibility-results">
        <div className="grid grid-cols-3 gap-2 p-3 sm:gap-3 sm:p-4" data-testid="eligibility-summary">
          <SummaryCard label="Evaluated" value={data.summary.evaluated} icon={Users} />
          <SummaryCard label="Eligible" value={data.summary.eligible} icon={CheckCircle2} />
          <SummaryCard label="Not eligible" value={data.summary.notEligible} icon={XCircle} />
        </div>
        <div className="flex flex-col gap-2 border-y p-3 sm:flex-row sm:items-center sm:justify-between">
          <div role="group" aria-label="Filter by result" className="flex flex-wrap gap-1.5" data-testid="eligibility-filters">
            {chips.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-pressed={filter === c.value}
                onClick={() => setFilter(c.value)}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filter === c.value ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-accent",
                )}
              >
                {c.label} <span className="tabular-nums opacity-80">({c.count})</span>
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or email" aria-label="Search students" className="pl-8" />
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState
            title="No students match"
            description="Try another filter or search."
            action={<Button variant="outline" size="sm" onClick={() => { setFilter("ALL"); setSearch(""); }}>Show all</Button>}
          />
        ) : (
          <>
            {/* Phones: cards */}
            <ul className="divide-y md:hidden" aria-label="Eligibility results">
              {rows.map((s) => <StudentCard key={String(s.studentId)} s={s} />)}
            </ul>
            {/* Tablets and up: table */}
            <div className="hidden md:block">
              <Table data-testid="eligibility-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead>Reasons</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((s) => (
                    <TableRow key={String(s.studentId)} data-testid="eligibility-row">
                      <TableCell className="min-w-40 font-medium">{s.name}</TableCell>
                      <TableCell className="break-all text-muted-foreground">{s.email}</TableCell>
                      <TableCell><EligibilityBadge status={s.status} /></TableCell>
                      <TableCell className="min-w-64"><ReasonList reasons={s.reasons} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <section aria-labelledby="eligibility-heading" data-testid="eligibility-panel">
      <SectionTitle><span id="eligibility-heading">Certificate eligibility</span></SectionTitle>
      <Card className="overflow-hidden">{body}</Card>
    </section>
  );
}

function StudentCard({ s }: { s: EligibilityStudent }) {
  return (
    <li className="space-y-2 p-4" data-testid="eligibility-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-medium">{s.name}</p>
          <p className="break-all text-xs text-muted-foreground">{s.email}</p>
        </div>
        <EligibilityBadge status={s.status} />
      </div>
      {s.reasons.length > 0 && <ReasonList reasons={s.reasons} />}
    </li>
  );
}

function PanelSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3 p-4">
      <div className="grid grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}
      </div>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="h-4 w-1/4" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

