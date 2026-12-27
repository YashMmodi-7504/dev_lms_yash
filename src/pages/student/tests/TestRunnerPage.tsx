import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useBlocker, useNavigate, useParams } from "react-router-dom";
import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, CloudOff, Loader2, Lock, Send, Timer } from "lucide-react";
import { toast } from "sonner";
import type { ApiError } from "@/api/client";
import { autosaveAttempt, submitAttempt, TestError, useAttempt, useForgetTest } from "@/api/tests";
import type { OptionKey } from "@/types/learning";
import type { Attempt, SavedAnswer } from "@/types/tests";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListSkeleton, SectionError } from "@/components/learning/shared";
import { TestAccessState } from "@/components/tests/shared";
import { BATCH_CLOSED_MESSAGE } from "@/components/tests/StartAttemptButton";

const OPTIONS: OptionKey[] = ["A", "B", "C", "D"];
const AUTOSAVE_EVERY_MS = 30_000;
const AFTER_CHANGE_MS = 1_500;
const backoff = (failures: number) => Math.min(30_000, 1000 * 2 ** failures); // 2 s, 4 s, 8 s, 16 s, then 30 s

const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
};
const hms = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const isCode = (e: unknown, ...codes: string[]) => codes.includes((e as ApiError | null)?.code ?? "");

/**
 * ELAM-194 · Test runner at /student/tests/:id/attempt/:attemptId (backend lifecycle: ELAM-192).
 * Opening the page again (refresh, Resume) loads the same attempt with its saved answers (assumed GET /api/test-attempts/:id).
 */
export function TestRunnerPage() {
  const { id = "", attemptId = "" } = useParams();
  const attempt = useAttempt(attemptId);

  if (attempt.isLoading) return <Card><ListSkeleton rows={5} label="Loading your test…" /></Card>;
  if (attempt.isError || !attempt.data) {
    if (isCode(attempt.error, TestError.ATTEMPT_ALREADY_SUBMITTED, TestError.ATTEMPT_TIME_EXPIRED)) return <Navigate to={`/student/tests/${id}/results`} replace />;
    const access = TestAccessState({ error: attempt.error, home: "/student" });
    if (access) return access;
    return <Card><SectionError title="Couldn't load your test" error={attempt.error} onRetry={() => attempt.refetch()} /></Card>;
  }
  // A finished attempt never shows its questions again.
  if (attempt.data.status && attempt.data.status !== "IN_PROGRESS") return <FinishedRedirect testId={id} />;
  return <Runner key={attemptId} attempt={attempt.data} testId={id} />;
}

function FinishedRedirect({ testId }: { testId: string }) {
  useEffect(() => { toast.info("This attempt has already ended. Here are your results."); }, []);
  return <Navigate to={`/student/tests/${testId}/results`} replace />;
}

function Runner({ attempt, testId }: { attempt: Attempt; testId: string }) {
  const navigate = useNavigate();
  const forget = useForgetTest();
  const attemptId = attempt.attempt_id;
  const questions = attempt.questions;
  const total = questions.length;

  // ---------- answers ----------
  const [answers, setAnswers] = useState<Record<string, OptionKey>>(() =>
    Object.fromEntries((attempt.saved_answers ?? []).map((a) => [String(a.question_id), a.selected_option])));
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const [index, setIndex] = useState(() => {
    const first = questions.findIndex((q) => !(String(q.id) in answers));
    return first === -1 ? 0 : first;
  });
  const [marked, setMarked] = useState<Set<string>>(() => new Set());
  const [locked, setLocked] = useState(false);
  const lockedRef = useRef(false);
  const toList = (a: Record<string, OptionKey>): SavedAnswer[] => Object.entries(a).map(([question_id, selected_option]) => ({ question_id, selected_option }));

  // ---------- server clock and deadline ----------
  const [offset] = useState(() => {
    const server = Date.parse(attempt.server_time);
    return Number.isFinite(server) ? server - Date.now() : 0; // server clock minus device clock
  });
  const deadline = useMemo(() => {
    const d = attempt.deadline_at ? Date.parse(attempt.deadline_at) : NaN;
    return Number.isFinite(d) ? d : Date.parse(attempt.started_at) + attempt.duration_minutes * 60_000;
  }, [attempt]);
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now() + offset), 250);
    return () => window.clearInterval(t);
  }, [offset]);
  const remaining = Math.max(0, deadline - now);

  // ---------- finishing (submit, auto-submit, time expired) ----------
  const finish = useCallback((message: string, kind: "success" | "info" = "success") => {
    lockedRef.current = true;
    setLocked(true);
    window.clearTimeout(saveTimer.current);
    (kind === "success" ? toast.success : toast.info)(message);
    navigate(`/student/tests/${testId}/results`, { replace: true });
    void forget(testId, attemptId);
  }, [attemptId, testId]);

  // The batch was closed while the test was open (409 BATCH_CLOSED): stop, explain, and go back to the test page,
  // which shows the closed-batch note.
  const batchClosed = useCallback(() => {
    lockedRef.current = true;
    setLocked(true);
    window.clearTimeout(saveTimer.current);
    toast.error(BATCH_CLOSED_MESSAGE);
    navigate(`/student/tests/${testId}`, { replace: true });
    void forget(testId, attemptId);
  }, [attemptId, testId]);

  // ---------- autosave: every 30 s, soon after each change, never two at once, backoff on failure ----------
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "offline">("idle");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const version = useRef(0);
  const savedVersion = useRef(0);
  const inFlight = useRef(false);
  const again = useRef(false);
  const failures = useRef(0);
  const saveTimer = useRef<number | undefined>(undefined);

  const save = useCallback(async () => {
    if (lockedRef.current) return;
    if (inFlight.current) { again.current = true; return; }
    inFlight.current = true;
    window.clearTimeout(saveTimer.current);
    setSaveState("saving");
    const v = version.current;
    let failed = false;
    try {
      await autosaveAttempt(attemptId, toList(answersRef.current));
      savedVersion.current = Math.max(savedVersion.current, v);
      failures.current = 0;
      setSavedAt(new Date());
      setSaveState("saved");
    } catch (e) {
      if (isCode(e, TestError.ATTEMPT_TIME_EXPIRED, TestError.ATTEMPT_ALREADY_SUBMITTED)) {
        inFlight.current = false;
        finish("Time is up — your last saved answers were submitted", "info");
        return;
      }
      if (isCode(e, TestError.BATCH_CLOSED)) { inFlight.current = false; batchClosed(); return; }
      failed = true;
      failures.current += 1;
      setSaveState("offline");
      saveTimer.current = window.setTimeout(() => void save(), backoff(failures.current));
    } finally {
      inFlight.current = false;
    }
    if (!failed && !lockedRef.current && (again.current || version.current !== savedVersion.current)) {
      again.current = false;
      saveTimer.current = window.setTimeout(() => void save(), 300);
    }
  }, [attemptId, finish, batchClosed]);

  useEffect(() => {
    const t = window.setInterval(() => void save(), AUTOSAVE_EVERY_MS);
    return () => { window.clearInterval(t); window.clearTimeout(saveTimer.current); };
  }, [save]);

  const choose = (qid: string, option: OptionKey) => {
    if (lockedRef.current) return;
    setAnswers((a) => (a[qid] === option ? a : { ...a, [qid]: option }));
    version.current += 1;
    // While retrying after a failure, keep the backoff timer instead of hammering the server.
    if (failures.current === 0 && !inFlight.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => void save(), AFTER_CHANGE_MS);
    } else if (inFlight.current) {
      again.current = true;
    }
  };

  // ---------- submit ----------
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitBusy = useRef(false);

  const submit = useCallback(async (auto: boolean) => {
    if (submitBusy.current) return;
    submitBusy.current = true;
    lockedRef.current = true; // answers are locked while the submit runs
    setLocked(true);
    setSubmitting(true);
    window.clearTimeout(saveTimer.current);
    const final = toList(answersRef.current);
    for (let tryNo = 0; ; tryNo++) {
      try {
        await submitAttempt(attemptId, final);
        setSubmitting(false);
        finish(auto ? "Time is up — your answers were submitted" : "Test submitted");
        return;
      } catch (e) {
        if (isCode(e, TestError.ATTEMPT_TIME_EXPIRED)) { setSubmitting(false); finish("Time is up — your last saved answers were submitted", "info"); return; }
        if (isCode(e, TestError.ATTEMPT_ALREADY_SUBMITTED)) { setSubmitting(false); finish("This attempt was already submitted", "info"); return; }
        if (isCode(e, TestError.BATCH_CLOSED)) { setSubmitting(false); batchClosed(); return; }
        if (auto && tryNo < 3) { await new Promise((r) => setTimeout(r, 2000)); continue; }
        setSubmitting(false);
        submitBusy.current = false;
        if (auto) {
          // The server grades a timed-out attempt from its last saved answers, so the results page is still right.
          finish("Time is up — your last saved answers will be submitted", "info");
          return;
        }
        lockedRef.current = false;
        setLocked(false);
        toast.error("Couldn't submit your test", {
          description: (e as ApiError)?.status === 0 ? "Can't reach the server. Your answers are kept on this page — try again." : "Something went wrong. Your answers are kept — try again.",
          action: { label: "Retry", onClick: () => void submit(false) },
        });
        return;
      }
    }
  }, [attemptId, finish, batchClosed]);

  // Auto-submit at zero (once).
  useEffect(() => {
    if (remaining <= 0 && !submitBusy.current && !lockedRef.current) {
      setConfirmOpen(false);
      void submit(true);
    }
  }, [remaining, submit]);

  // ---------- time warnings: 5 minutes and 1 minute ----------
  const warned5 = useRef(false);
  const warned1 = useRef(false);
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    if (remaining <= 0 || lockedRef.current) return;
    if (remaining <= 60_000 && !warned1.current) {
      warned1.current = true;
      warned5.current = true;
      setAnnounce("1 minute left");
      toast.warning("1 minute left", { description: "Your test will be submitted automatically when the timer reaches zero." });
    } else if (remaining <= 300_000 && !warned5.current) {
      warned5.current = true;
      setAnnounce("5 minutes left");
      toast.warning("5 minutes left", { description: "Check your answers. The test is submitted automatically at zero." });
    }
  }, [remaining]);

  // ---------- leaving: in-app links (blocker) and closing the tab ----------
  const blocker = useBlocker(({ currentLocation, nextLocation }) => !lockedRef.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (locked) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [locked]);

  // ---------- view ----------
  const q = questions[index];
  const qid = q ? String(q.id) : "";
  const answeredCount = questions.filter((x) => String(x.id) in answers).length;
  const unanswered = total - answeredCount;
  const markedCount = marked.size;
  const low = remaining <= 300_000;
  const critical = remaining <= 60_000;

  if (!q) return <Card><SectionError title="This test has no questions" onRetry={() => navigate(`/student/tests/${testId}`)} /></Card>;

  return (
    <div>
      {/* Sticky bar: title, timer and save status stay visible while scrolling on a phone. */}
      <Card className="sticky top-0 z-10 mb-4 flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="min-w-0">
          <h1 className="break-words text-lg font-semibold leading-tight">{attempt.test_title ?? "Test"}</h1>
          <p className="text-xs text-muted-foreground">Attempt {attempt.attempt_number} · <span data-testid="answered-count">{answeredCount} of {total} answered</span></p>
        </div>
        <div className="flex items-center gap-3">
          <SaveStatus state={saveState} savedAt={savedAt} />
          <div
            role="timer"
            aria-label="Time left"
            data-testid="timer"
            className={cn("flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-lg font-semibold tabular-nums",
              critical ? "border-destructive/50 bg-destructive/10 text-destructive" : low ? "border-warning/60 bg-warning/15" : "bg-background")}
          >
            <Timer className="size-4" aria-hidden="true" /> {clock(remaining)}
          </div>
        </div>
        <p className="sr-only" aria-live="assertive">{announce}</p>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <Card className="min-w-0 p-4 sm:p-6">
          <p className="text-sm font-medium text-muted-foreground" data-testid="question-position">Question {index + 1} of {total}</p>
          <h2 id={`q-${qid}`} className="mt-1 whitespace-pre-wrap break-words text-lg font-medium" data-testid="question-text">{q.text}</h2>
          <div role="radiogroup" aria-labelledby={`q-${qid}`} className="mt-4 space-y-2">
            {OPTIONS.map((k) => {
              const selected = answers[qid] === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={locked}
                  onClick={() => choose(qid, k)}
                  data-testid={`option-${k}`}
                  className={cn(
                    "flex min-h-12 w-full items-start gap-3 rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-70",
                    selected ? "border-primary bg-primary/10" : "bg-background hover:bg-muted/50",
                  )}
                >
                  <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold", selected && "border-primary bg-primary text-primary-foreground")}>{k}</span>
                  <span className="min-w-0 flex-1 break-words pt-1">{q.options?.[k] ?? "—"}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>
              <ChevronLeft aria-hidden="true" /> Previous
            </Button>
            <Button
              variant="ghost"
              aria-pressed={marked.has(qid)}
              onClick={() => setMarked((m) => { const n = new Set(m); if (n.has(qid)) n.delete(qid); else n.add(qid); return n; })}
              disabled={locked}
            >
              {marked.has(qid) ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
              {marked.has(qid) ? "Marked for review" : "Mark for review"}
            </Button>
            {index < total - 1 ? (
              <Button onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}>Next <ChevronRight aria-hidden="true" /></Button>
            ) : (
              <Button onClick={() => setConfirmOpen(true)} disabled={locked}><Send aria-hidden="true" /> Submit test</Button>
            )}
          </div>
        </Card>

        <Card className="h-fit p-4">
          <h2 className="text-sm font-semibold">Questions</h2>
          <ol className="mt-3 grid grid-cols-5 gap-2" aria-label="Question palette" data-testid="palette">
            {questions.map((x, i) => {
              const id = String(x.id);
              const isAnswered = id in answers;
              const isMarked = marked.has(id);
              const current = i === index;
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => setIndex(i)}
                    aria-current={current ? "step" : undefined}
                    aria-label={`Question ${i + 1}: ${isAnswered ? "answered" : "not answered"}${isMarked ? ", marked for review" : ""}${current ? ", current" : ""}`}
                    data-state={isAnswered ? "answered" : "unanswered"}
                    className={cn(
                      "relative flex h-10 w-full items-center justify-center rounded-md border text-sm font-medium tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isAnswered ? "border-primary bg-primary text-primary-foreground" : "bg-background",
                      current && "ring-2 ring-ring ring-offset-2",
                    )}
                  >
                    {i + 1}
                    {isMarked && <span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-warning" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ol>
          <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-2"><span className="size-3 rounded-sm bg-primary" aria-hidden="true" /> Answered</li>
            <li className="flex items-center gap-2"><span className="size-3 rounded-sm border bg-background" aria-hidden="true" /> Not answered</li>
            <li className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-warning" aria-hidden="true" /> Marked for review</li>
          </ul>
          <Button className="mt-4 w-full" onClick={() => setConfirmOpen(true)} disabled={locked} data-testid="open-submit">
            <Send aria-hidden="true" /> Submit test
          </Button>
        </Card>
      </div>

      {/* Submit confirm */}
      <Dialog open={confirmOpen && !locked} onOpenChange={(o) => { if (!submitting) setConfirmOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit your test?</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-1">
                <p data-testid="submit-summary">
                  You've answered {answeredCount} of {total} questions.
                  {unanswered > 0 ? ` ${unanswered} ${unanswered === 1 ? "is" : "are"} still unanswered.` : " Every question has an answer."}
                </p>
                {markedCount > 0 && <p>{markedCount} {markedCount === 1 ? "question is" : "questions are"} marked for review.</p>}
                <p>After you submit, you can't change your answers.</p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Keep working</Button>
            <Button onClick={() => { setConfirmOpen(false); void submit(false); }}><Send aria-hidden="true" /> Submit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Leave warning (menu links, Back in the browser) */}
      <Dialog open={blocker.state === "blocked"} onOpenChange={(o) => { if (!o) blocker.reset?.(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave the test?</DialogTitle>
            <DialogDescription>Your answers are saved and the timer keeps running.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => blocker.reset?.()}>Stay on the test</Button>
            <Button onClick={() => { void save(); blocker.proceed?.(); }}>Leave test</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {submitting && (
        <div role="status" aria-live="polite" className="fixed inset-0 z-50 flex items-center justify-center bg-background/70">
          <Card className="flex items-center gap-2 p-4 text-sm"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Submitting your answers…</Card>
        </div>
      )}
      {locked && !submitting && (
        <p className="mt-3 flex items-center gap-1.5 text-sm text-muted-foreground"><Lock className="size-4" aria-hidden="true" /> Answers are locked.</p>
      )}
    </div>
  );
}

function SaveStatus({ state, savedAt }: { state: "idle" | "saving" | "saved" | "offline"; savedAt: Date | null }) {
  return (
    <p className="flex items-center gap-1.5 text-xs" aria-live="polite" data-testid="save-status">
      {state === "saving" ? <><Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Saving…</>
        : state === "offline" ? <span className="flex items-center gap-1.5 text-destructive"><CloudOff className="size-3.5" aria-hidden="true" /> Offline — will retry</span>
          : state === "saved" && savedAt ? <span className="text-muted-foreground">Saved {hms(savedAt)}</span>
            : <span className="text-muted-foreground">Autosave on</span>}
    </p>
  );
}
