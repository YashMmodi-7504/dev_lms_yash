import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, Lock, RotateCw, SearchX, type LucideIcon } from "lucide-react";
import type { ApiError } from "@/api/client";
import type { BatchStatus } from "@/types/admin";
import { isEndedNotClosed } from "@/lib/catalog";
import type { Eligibility } from "@/types/learning";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Shared Epic 3 pieces used by the trainer and student screens. */

// ---------- ELAM-201: reusable summary card ----------
export function SummaryCard({ label, value, icon: Icon, hint, help, testId }: { label: string; value: number | string | null | undefined; icon?: LucideIcon; hint?: string; help?: string; testId?: string }) {
  return (
    <Card className="p-4" data-testid={testId ?? `summary-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden="true" />}
      </div>
      {/* A zero is shown as 0; only a missing value shows a dash. */}
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value ?? "—"}</p>
      {help && <p className="text-xs text-muted-foreground" data-testid="card-help">{help}</p>}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}

export function SummaryCardsSkeleton({ count = 4, label }: { count?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} className="space-y-2 p-4">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-12" />
        </Card>
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 3, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3 p-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-3 w-2/3" />
        </div>
      ))}
    </div>
  );
}

/** A section's own error with Retry, so one failed section never hides the rest of the page. */
export function SectionError({ title, error, onRetry }: { title: string; error?: unknown; onRetry: () => void }) {
  const message = (error as ApiError | null)?.message;
  return (
    <div role="alert" className="flex flex-col items-start gap-2 p-4 text-sm sm:flex-row sm:items-center">
      <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {message && <p className="text-muted-foreground">{message}</p>}
      </div>
      <Button variant="outline" size="sm" onClick={onRetry}><RotateCw aria-hidden="true" /> Retry</Button>
    </div>
  );
}

/** Section heading used inside dashboards. */
export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 mt-6 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold tracking-tight">{children}</h2>
      {action}
    </div>
  );
}

/**
 * The server's batch status. With `endDate`, an ACTIVE batch whose end date (IST) has passed also gets the display hint
 * "Ended — ready to close" (Bug 4) — the status itself is never changed in the browser. A server status ENDED (not sent
 * today) is shown with the same words instead of the date check.
 */
export function BatchStatusPill({ status, endDate }: { status: BatchStatus; endDate?: string }) {
  if (status === "CLOSED") return <Badge variant="muted">Closed</Badge>;
  if (status === "ENDED") return <Badge variant="warning" data-testid="ended-badge">Ended — ready to close</Badge>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant="success">Active</Badge>
      {endDate && isEndedNotClosed({ status, end_date: endDate }) && (
        <Badge variant="warning" title="The end date has passed. A Super Admin can close this batch." data-testid="ended-badge">Ended — ready to close</Badge>
      )}
    </span>
  );
}

// ---------- ELAM-235: eligibility badge (server value only) ----------
const ELIGIBILITY: Record<Eligibility, { label: string; variant: "success" | "destructive" | "muted" }> = {
  MEETS_REQUIREMENT: { label: "Meets requirement", variant: "success" },
  BELOW_REQUIREMENT: { label: "Below requirement", variant: "destructive" },
  NOT_EVALUATED: { label: "Not evaluated yet", variant: "muted" },
};
export function EligibilityBadge({ value }: { value: Eligibility | null | undefined }) {
  const e = value ? ELIGIBILITY[value] : ELIGIBILITY.NOT_EVALUATED;
  return <Badge variant={e.variant}>{e.label}</Badge>;
}

/** A server percentage, or "—" when it's null or missing. Never calculated here. */
export const pct = (v: number | null | undefined) => (typeof v === "number" ? `${Number.isInteger(v) ? v : v.toFixed(1)}%` : "—");

// ---------- No access / not found for a batch ----------
/**
 * Friendly screen for a batch the user can't open: 403 → "You don't have access to this batch",
 * 404 → "Batch not found". Anything else returns null so the caller shows its normal error with Retry.
 */
export function BatchAccessState({ error, home }: { error: unknown; home: string }) {
  const status = (error as ApiError | null)?.status;
  if (status !== 403 && status !== 404) return null;
  const denied = status === 403;
  const Icon = denied ? Lock : SearchX;
  return (
    <Card className="flex flex-col items-center gap-2 px-4 py-14 text-center" data-testid={denied ? "batch-no-access" : "batch-not-found"}>
      <Icon className="size-8 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-lg font-semibold">{denied ? "You don't have access to this batch" : "Batch not found"}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        {denied ? "It isn't one of your batches. If you think this is a mistake, contact your administrator." : "This batch doesn't exist, or it may have been removed."}
      </p>
      <Button asChild variant="outline" className="mt-2"><Link to={home}>Go to my dashboard</Link></Button>
    </Card>
  );
}

/** Small key–value list used in info cards. */
export function InfoList({ items, className }: { items: [string, ReactNode][]; className?: string }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{k}</dt>
          <dd className="mt-0.5 break-words text-sm">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
