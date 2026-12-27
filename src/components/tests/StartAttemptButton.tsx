import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, Loader2, PlayCircle, RotateCcw, RotateCw } from "lucide-react";
import { toast } from "sonner";
import type { ApiError } from "@/api/client";
import { TestError, useStartTest } from "@/api/tests";
import type { EntityId } from "@/types/admin";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { pct } from "@/components/learning/shared";
import { when } from "./shared";

type Refusal = { title: string; message: string; resumeId?: EntityId; retry?: boolean };

export const BATCH_CLOSED_MESSAGE = "This batch is closed. Tests can no longer be taken.";

const num = (v: unknown) => (typeof v === "number" ? v : undefined);

/** The server's refusal, in plain words. Codes are assumed (ELAM-192 backend); unknown ones show a general message with Retry. */
export function explainStartError(e: unknown): Refusal {
  const err = e as ApiError | null;
  const d = (err?.details ?? {}) as Record<string, unknown>;
  switch (err?.code) {
    case TestError.ATTENDANCE_BELOW_REQUIREMENT: {
      const have = num(d.attendance_pct);
      const need = num(d.min_attendance_pct);
      return {
        title: "Your attendance is below the requirement",
        message: have !== undefined && need !== undefined
          ? `Your attendance is ${pct(have)} and this program needs at least ${pct(need)} before you can take tests. Talk to your trainer if you think this is wrong.`
          : "Your attendance is below the minimum this program needs before you can take tests. Talk to your trainer if you think this is wrong.",
      };
    }
    case TestError.TEST_NOT_OPEN:
      return { title: "This test hasn't opened yet", message: typeof d.opens_at === "string" ? `It opens on ${when(d.opens_at)}. Come back then.` : "Come back when the test window opens." };
    case TestError.BATCH_CLOSED:
      return { title: "This batch is closed", message: BATCH_CLOSED_MESSAGE };
    case TestError.TEST_CLOSED:
      return { title: "This test has closed", message: "The test window has ended, so it can't be started any more." };
    case TestError.NO_ATTEMPTS_LEFT: {
      const max = num(d.max_attempts);
      return { title: "No attempts left", message: max !== undefined ? `You've used all ${max} attempts for this test.` : "You've used all your attempts for this test." };
    }
    case TestError.TEST_ALREADY_PASSED:
      return { title: "You've already passed this test", message: "A retake isn't needed once you've passed." };
    case TestError.ATTEMPT_IN_PROGRESS:
      return {
        title: "You already have this test open",
        message: "Your earlier attempt is still running. Resume it to carry on where you left off.",
        resumeId: (d.attempt_id as EntityId | undefined) ?? undefined,
      };
    default:
      return { title: "Couldn't start the test", message: err?.status === 0 ? "Can't reach the server. Check your connection and try again." : "Something went wrong. Please try again.", retry: true };
  }
}

/**
 * Start test / Retake test (ELAM-194, ELAM-288). One request per click (the button is locked while it runs);
 * on success opens the runner, otherwise shows the server's reason in plain words.
 */
export function StartAttemptButton({ testId, testTitle, retake = false }: { testId: EntityId; testTitle: string; retake?: boolean }) {
  const navigate = useNavigate();
  const start = useStartTest();
  const busy = useRef(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const run = async () => {
    if (busy.current) return;
    busy.current = true;
    setRefusal(null);
    try {
      const attempt = await start.mutateAsync(testId);
      navigate(`/student/tests/${testId}/attempt/${attempt.attempt_id}`);
    } catch (e) {
      // The batch was closed after this page loaded: say so clearly. useStartTest refetches the test, and the page
      // then shows the closed-batch note instead of this button.
      if ((e as ApiError | null)?.code === TestError.BATCH_CLOSED) toast.error(BATCH_CLOSED_MESSAGE);
      setRefusal(explainStartError(e));
    } finally {
      busy.current = false;
    }
  };

  const Icon = retake ? RotateCcw : PlayCircle;
  return (
    <div className="space-y-3">
      <Button onClick={run} disabled={start.isPending} aria-label={`${retake ? "Retake" : "Start"} ${testTitle}`} data-testid={retake ? "retake-test" : "start-test"}>
        {start.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Icon aria-hidden="true" />}
        {start.isPending ? "Starting…" : retake ? "Retake test" : "Start test"}
      </Button>
      {refusal && (
        <Alert variant={refusal.resumeId !== undefined ? "warning" : "destructive"} data-testid="start-refusal">
          <AlertCircle />
          <AlertTitle>{refusal.title}</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{refusal.message}</p>
            {refusal.resumeId !== undefined && (
              <Button asChild size="sm"><Link to={`/student/tests/${testId}/attempt/${refusal.resumeId}`}>Resume test</Link></Button>
            )}
            {refusal.retry && (
              <Button size="sm" variant="outline" onClick={run}><RotateCw aria-hidden="true" /> Retry</Button>
            )}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
