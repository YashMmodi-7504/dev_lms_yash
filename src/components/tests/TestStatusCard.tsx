import { CheckCircle2, Info, RotateCcw } from "lucide-react";
import { studentLabel } from "@/api/tests";
import type { AttemptStatusInfo } from "@/types/tests";
import { cn } from "@/lib/utils";
import { pct } from "@/components/learning/shared";
import { ResultBadge, StudentTestBadge } from "./shared";

/**
 * ELAM-286 / ELAM-287 — attempt and retake status for one test, all from the server:
 * "Attempt X of Y", the test status, attempts used and allowed, the previous best score and the retake
 * eligibility with its reason. Limits and pass marks are never hardcoded here.
 */
export function TestStatusCard({ info, compact = false, className }: { info: AttemptStatusInfo; compact?: boolean; className?: string }) {
  const used = typeof info.attempts_used === "number" ? info.attempts_used : null;
  const max = typeof info.max_attempts === "number" ? info.max_attempts : null;
  const attemptLine = used === null ? "Attempts not available" : used === 0 ? `No attempts yet · ${max ?? "—"} allowed` : `Attempt ${used} of ${max ?? "—"}`;
  const hasAttempt = (used ?? 0) > 0;

  return (
    <div className={cn("rounded-md border bg-muted/30 p-3 text-sm", className)} data-testid="test-status-card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium" data-testid="attempt-line">{attemptLine}</span>
        <StudentTestBadge status={studentLabel(info)} />
        {hasAttempt && <ResultBadge passed={info.passed} />}
      </div>
      {!compact && (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
          <div><dt className="text-xs text-muted-foreground">Attempts used</dt><dd className="tabular-nums" data-testid="attempts-used">{used ?? "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Allowed</dt><dd className="tabular-nums" data-testid="max-attempts">{max ?? "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Best score</dt><dd className="tabular-nums" data-testid="best-score">{pct(info.best_score_pct)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Pass mark</dt><dd className="tabular-nums">{pct(info.pass_pct)}</dd></div>
        </dl>
      )}
      {compact && hasAttempt && (
        <p className="mt-1 text-xs text-muted-foreground">Best score <span className="font-medium tabular-nums text-foreground">{pct(info.best_score_pct)}</span></p>
      )}
      {hasAttempt && info.retake_reason && (
        <p className="mt-2 flex items-start gap-1.5 text-xs" data-testid="retake-reason">
          {info.can_retake ? <RotateCcw className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            : info.passed ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
              : <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
          <span>{info.retake_reason}</span>
        </p>
      )}
    </div>
  );
}
