import { useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, BarChart3, ChevronLeft, ChevronRight, FileQuestion, Loader2, Lock, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import type { ApiError } from "@/api/client";
import { useQuestions } from "@/api/trainer";
import { TestError, useBatchTests, useCreateTest } from "@/api/tests";
import type { Question } from "@/types/learning";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BatchAccessState, ListSkeleton, SectionError } from "@/components/learning/shared";
import { marksText, minutes, TestStateBadge, when } from "@/components/tests/shared";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/catalog";
import { TrainerBatchPicker, useTrainerBatch } from "./TrainerBatchPicker";

/** "YYYY-MM-DDTHH:mm" in local time, for datetime-local inputs. */
const localInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const whole = (label: string, min: number, max?: number) => {
  let n = z.coerce.number({ invalid_type_error: `Enter ${label}` }).int(`Use a whole number for ${label}`).min(min, `${label[0].toUpperCase()}${label.slice(1)} must be at least ${min}`);
  if (max !== undefined) n = n.max(max, `${label[0].toUpperCase()}${label.slice(1)} can be at most ${max}`);
  return n;
};

/** The batch's dates as instants: from its start day 00:00 IST to its end day 23:59:59 IST. */
type BatchDates = { start_date: string; end_date: string };
const batchBounds = (b: BatchDates) => ({ from: Date.parse(`${b.start_date}T00:00:00+05:30`), to: Date.parse(`${b.end_date}T23:59:59+05:30`) });

const makeSchema = (batch?: BatchDates) => z
  .object({
    title: z.string().trim().min(1, "Enter a title").max(150, "Keep the title under 150 characters"),
    duration_minutes: whole("the duration", 5, 300),
    // Optional (assumed field): blank means "not set" and isn't sent.
    total_marks: z.union([z.literal(""), whole("the total marks", 1)]).optional(),
    open_at: z.string().min(1, "Choose when the test opens"),
    close_at: z.string().min(1, "Choose when the test closes"),
  })
  .superRefine((v, ctx) => {
    const opens = new Date(v.open_at).getTime();
    const closes = new Date(v.close_at).getTime();
    // A minute of slack, so a time picked "now" isn't refused while the form is being filled in.
    if (Number.isFinite(opens) && opens < Date.now() - 60_000) ctx.addIssue({ code: "custom", path: ["open_at"], message: "The opening time can't be in the past" });
    if (Number.isFinite(opens) && Number.isFinite(closes) && closes <= opens) ctx.addIssue({ code: "custom", path: ["close_at"], message: "The closing time must be after the opening time" });
    // The window must sit inside the batch's dates (the server checks this too — assumed rule, see API_CONTRACT).
    if (batch) {
      const { from, to } = batchBounds(batch);
      if (Number.isFinite(opens) && opens < from) ctx.addIssue({ code: "custom", path: ["open_at"], message: `The test can't open before the batch starts (${formatDate(batch.start_date)})` });
      if (Number.isFinite(closes) && closes > to) ctx.addIssue({ code: "custom", path: ["close_at"], message: `The test must close by the end of the batch (${formatDate(batch.end_date)})` });
    }
  });
type FormIn = z.input<ReturnType<typeof makeSchema>>;
type Values = z.output<ReturnType<typeof makeSchema>>;
type FieldName = keyof FormIn;

const EMPTY: FormIn = { title: "", duration_minutes: 30, total_marks: "", open_at: "", close_at: "" };
const STEPS = ["Settings", "Questions", "Schedule and review"] as const;
const STEP_FIELDS: FieldName[][] = [["title", "duration_minutes", "total_marks"], [], ["open_at", "close_at"]];
/** Which step a server field error belongs to. */
const FIELD_STEP: Record<string, number> = { title: 0, duration_minutes: 0, total_marks: 0, question_ids: 1, question_count: 1, open_at: 2, close_at: 2 };

/**
 * ELAM-192 · Test Creation & Scheduling at /trainer/batches/:id/tests (subtasks 311–317; API ELAM-191).
 * The list shows each test's status exactly as the server sends it (Scheduled / Open / Closed). There is no draft and no
 * publish step: "Create test" opens a 3-step dialog (settings → questions from the bank → schedule and review), and the
 * test goes live with whatever status the server returns.
 */
export function TestsPage() {
  const { id = "" } = useParams();
  const { batch } = useTrainerBatch(id);
  const tests = useBatchTests(id);
  const bank = useQuestions(id);
  const bankSize = bank.data?.length;
  const closed = batch?.status === "CLOSED";
  const [creating, setCreating] = useState(false);

  if (tests.isError) {
    const access = BatchAccessState({ error: tests.error, home: "/trainer" });
    if (access) return access;
  }

  const list = tests.data ?? [];
  const createButton = (
    <Button onClick={() => setCreating(true)} disabled={closed || !batch}><Plus aria-hidden="true" /> Create test</Button>
  );
  return (
    <div>
      <PageHeader
        title="Tests"
        description="Create tests from this batch's question bank and schedule them. Students see a test from its opening time."
        actions={createButton}
      />
      <TrainerBatchPicker
        batchId={id}
        section="tests"
        extra={[[
          "Question bank",
          bank.isLoading ? "…" : (
            <Link to={`/trainer/batches/${id}/questions`} className="text-primary underline-offset-4 hover:underline" data-testid="bank-size">
              {typeof bankSize === "number" ? `${bankSize} ${bankSize === 1 ? "question" : "questions"}` : "Open question bank"}
            </Link>
          ),
        ]]}
      />

      {closed && (
        <Alert variant="warning" className="mb-3">
          <Lock />
          <AlertTitle>This batch is closed</AlertTitle>
          <AlertDescription>Its tests and results can be viewed, but new tests can't be created.</AlertDescription>
        </Alert>
      )}

      <Card className="min-w-0">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">
          Tests {tests.data && <span className="font-normal text-muted-foreground">({list.length})</span>}
        </h2>
        {tests.isLoading ? (
          <ListSkeleton rows={4} label="Loading tests…" />
        ) : tests.isError ? (
          <SectionError title="Couldn't load tests" error={tests.error} onRetry={() => tests.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            title="No tests yet — create the first one"
            description={closed ? "This batch is closed." : "Pick questions from the bank and set when the test opens and closes."}
            action={closed ? undefined : createButton}
          />
        ) : (
          <Table data-testid="tests-table">
            <TableHeader>
              <TableRow>
                <TableHead>Test</TableHead>
                <TableHead>Length</TableHead>
                <TableHead>Window</TableHead>
                <TableHead className="sr-only">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((t) => (
                <TableRow key={String(t.id)} data-testid="test-row">
                  <TableCell className="min-w-40">
                    <div className="break-words font-medium">{t.title}</div>
                    <div className="mt-1"><TestStateBadge state={t.status} /></div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    <div data-testid="test-questions"><span className="tabular-nums">{t.question_count}</span> questions</div>
                    {marksText(t.total_marks) && <div className="text-muted-foreground" data-testid="test-marks">{marksText(t.total_marks)}</div>}
                    <div className="text-muted-foreground">{minutes(t.duration_minutes)}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    <div><span className="text-muted-foreground">Opens</span> {when(t.open_at)}</div>
                    <div><span className="text-muted-foreground">Closes</span> {when(t.close_at)}</div>
                  </TableCell>
                  <TableCell>
                    <Button asChild size="sm" variant="outline">
                      <Link to={`/trainer/tests/${t.id}/results`} aria-label={`View results for ${t.title}`}><BarChart3 aria-hidden="true" /> Results</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <CreateTestDialog batchId={id} batch={batch} open={creating} onClose={() => setCreating(false)} bank={bank.data} bankLoading={bank.isLoading} bankError={bank.isError ? bank.error : null} onRetryBank={() => bank.refetch()} />
    </div>
  );
}

/** Problem shown on one step, in plain words. */
type StepProblem = { step: number; title: string; message: string; addQuestions?: boolean };

/** ELAM-312–316: settings → question selection → schedule and review, then POST /api/batches/:id/tests. */
function CreateTestDialog({
  batchId, batch, open, onClose, bank, bankLoading, bankError, onRetryBank,
}: {
  batchId: string; batch?: BatchDates; open: boolean; onClose: () => void; bank: Question[] | undefined; bankLoading: boolean; bankError: unknown; onRetryBank: () => void;
}) {
  const create = useCreateTest(batchId);
  const inFlight = useRef(false);
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [problem, setProblem] = useState<StepProblem | null>(null);
  const schema = useMemo(() => makeSchema(batch), [batch]);
  const { register, handleSubmit, reset, trigger, control, setError, formState: { errors } } = useForm<FormIn, unknown, Values>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  const questions = useMemo(() => bank ?? [], [bank]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? questions.filter((x) => [x.question_text, x.option_a, x.option_b, x.option_c, x.option_d].some((s) => s.toLowerCase().includes(q))) : questions;
  }, [questions, search]);
  // Ids the server no longer has are dropped from the count, so it always matches what will be sent.
  const chosen = questions.filter((q) => selected.has(String(q.id)));
  const nowMin = localInput(new Date());

  const close = () => {
    if (create.isPending) return;
    reset(EMPTY);
    setStep(0); setSelected(new Set()); setSearch(""); setSelectionError(null); setProblem(null);
    onClose();
  };

  const toggle = (qid: string) => {
    setSelectionError(null);
    setSelected((s) => { const n = new Set(s); if (n.has(qid)) n.delete(qid); else n.add(qid); return n; });
  };

  const next = async () => {
    if (step === 0 && !(await trigger(STEP_FIELDS[0]))) return;
    if (step === 1 && chosen.length === 0) { setSelectionError("Choose at least 1 question"); return; }
    if (problem?.step === step) setProblem(null);
    setStep((s) => Math.min(2, s + 1));
  };

  const onSubmit = async (v: Values) => {
    if (inFlight.current) return;
    if (chosen.length === 0) { setStep(1); setSelectionError("Choose at least 1 question"); return; }
    inFlight.current = true;
    setProblem(null);
    try {
      const saved = await create.mutateAsync({
        title: v.title,
        duration_minutes: v.duration_minutes,
        open_at: new Date(v.open_at).toISOString(),
        close_at: new Date(v.close_at).toISOString(),
        // Both are sent until the backend confirms which it uses (docs/API_CONTRACT.md §2.13).
        question_count: chosen.length,
        question_ids: chosen.map((q) => q.id),
        ...(typeof v.total_marks === "number" ? { total_marks: v.total_marks } : {}),
      });
      toast.success(`"${saved.title ?? v.title}" created`);
      close();
    } catch (e) {
      const err = e as ApiError;
      const d = (err.details ?? {}) as Record<string, unknown>;
      if (err.code === TestError.INSUFFICIENT_BANK_QUESTIONS) {
        const required = typeof d.required === "number" ? d.required : undefined;
        const sel = typeof d.selected === "number" ? d.selected : chosen.length;
        const available = typeof d.available === "number" ? d.available : undefined;
        const bankTooSmall = required !== undefined && available !== undefined && required > available;
        setProblem({
          step: 1,
          title: bankTooSmall ? "Not enough questions in the bank" : "Choose more questions",
          message: bankTooSmall
            ? `This test needs ${required} questions but the bank has ${available}. Add more questions to the bank, then try again.`
            : required !== undefined
              ? `A test needs at least ${required} questions. You've chosen ${sel} — choose ${Math.max(1, required - sel)} more.`
              : err.message || "Choose more questions for this test.",
          addQuestions: bankTooSmall,
        });
        setStep(1);
      } else if (err.code === "VALIDATION_ERROR" && d.fields && typeof d.fields === "object") {
        const fields = d.fields as Record<string, string>;
        let first = 2;
        for (const [name, message] of Object.entries(fields)) {
          const s = FIELD_STEP[name] ?? 2;
          first = Math.min(first, s);
          if (name in EMPTY) setError(name as FieldName, { type: "server", message });
          else setProblem({ step: s, title: "Check the questions", message });
        }
        setStep(first);
      } else if (err.code === TestError.BATCH_CLOSED) {
        setProblem({ step, title: "This batch is closed", message: "Tests can't be created in a closed batch." });
      } else {
        setProblem({ step, title: "Couldn't create the test", message: err.status === 0 ? "Can't reach the server. Check your connection and try again." : "Something went wrong. Please try again." });
      }
    } finally {
      inFlight.current = false;
    }
  };

  const v = { ...EMPTY, ...useWatch({ control }) } as FormIn;
  const stepProblem = problem && problem.step === step ? problem : null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="sm:max-w-2xl" hideClose={create.isPending} onEscapeKeyDown={(e) => { if (create.isPending) e.preventDefault(); }} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Create a test</DialogTitle>
          <DialogDescription>The test is published when you create it. Students see it from its opening time.</DialogDescription>
          <ol className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Steps" data-testid="create-steps">
            {STEPS.map((label, i) => (
              <li key={label} aria-current={i === step ? "step" : undefined} className={cn("flex items-center gap-1", i === step ? "font-semibold text-foreground" : "text-muted-foreground")}>
                <span className={cn("grid size-5 place-items-center rounded-full border text-[11px]", i === step && "border-primary bg-primary text-primary-foreground")}>{i + 1}</span>
                {label}
              </li>
            ))}
          </ol>
        </DialogHeader>

        <form id="create-test-form" onSubmit={handleSubmit(onSubmit)} noValidate className="contents">
          <DialogBody>
            <p className="sr-only" aria-live="polite" data-testid="create-step">Step {step + 1} of 3: {STEPS[step]}</p>
            {stepProblem && (
              <Alert variant="destructive" className="mb-3" data-testid="step-error">
                <AlertCircle />
                <AlertTitle>{stepProblem.title}</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>{stepProblem.message}</p>
                  {stepProblem.addQuestions && (
                    <Button asChild size="sm" variant="outline"><Link to={`/trainer/batches/${batchId}/questions`}><FileQuestion aria-hidden="true" /> Add questions</Link></Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            {/* Step 1 — ELAM-312 configuration */}
            <fieldset disabled={create.isPending} className={cn("space-y-3 pb-2", step !== 0 && "hidden")}>
              <FormField id="t-title" label="Title" error={errors.title?.message}>
                <Input id="t-title" maxLength={150} aria-invalid={!!errors.title} {...register("title")} />
              </FormField>
              <div className="grid grid-cols-2 gap-3">
                <FormField id="t-duration" label="Duration (minutes)" error={errors.duration_minutes?.message} hint="5 to 300">
                  <Input id="t-duration" type="number" inputMode="numeric" min={5} max={300} step={1} aria-invalid={!!errors.duration_minutes} {...register("duration_minutes")} />
                </FormField>
                <FormField id="t-marks" label="Total marks (optional)" error={errors.total_marks?.message}>
                  <Input id="t-marks" type="number" inputMode="numeric" min={1} step={1} aria-invalid={!!errors.total_marks} {...register("total_marks")} />
                </FormField>
              </div>
            </fieldset>

            {/* Step 2 — ELAM-313 question bank selection */}
            <div className={cn("space-y-3 pb-2", step !== 1 && "hidden")}>
              {bankLoading ? (
                <ListSkeleton rows={4} label="Loading the question bank…" />
              ) : bankError ? (
                <SectionError title="Couldn't load the question bank" error={bankError} onRetry={onRetryBank} />
              ) : questions.length === 0 ? (
                <EmptyState
                  title="Add questions first"
                  description="This batch's question bank is empty. Add questions, then come back to create the test."
                  action={<Button asChild variant="outline"><Link to={`/trainer/batches/${batchId}/questions`}><FileQuestion aria-hidden="true" /> Go to the question bank</Link></Button>}
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-0 flex-1 basis-48">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                      <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search questions" aria-label="Search questions" className="pl-8" />
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => { setSelectionError(null); setSelected(new Set(questions.map((q) => String(q.id)))); }}>Select all</Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())} disabled={chosen.length === 0}>Clear</Button>
                  </div>
                  <p className={cn("text-sm font-medium", selectionError && "text-destructive")} aria-live="polite" data-testid="selected-count">
                    {chosen.length} {chosen.length === 1 ? "question" : "questions"} selected <span className="font-normal text-muted-foreground">of {questions.length} in the bank</span>
                  </p>
                  {selectionError && <p className="text-sm text-destructive" role="alert">{selectionError}</p>}
                  {shown.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">No questions match your search.</p>
                  ) : (
                    <ul className="divide-y rounded-md border" aria-label="Question bank" data-testid="bank-questions">
                      {shown.map((q) => {
                        const qid = String(q.id);
                        const on = selected.has(qid);
                        return (
                          <li key={qid}>
                            <label className={cn("flex cursor-pointer gap-3 p-3 text-sm hover:bg-muted/50", on && "bg-primary/5")} data-testid="bank-question">
                              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--color-primary)]" checked={on} onChange={() => toggle(qid)} aria-label={`Choose: ${q.question_text}`} />
                              <span className="min-w-0">
                                <span className="line-clamp-2 break-words font-medium">{q.question_text}</span>
                                <span className="mt-1 grid gap-x-4 text-xs text-muted-foreground sm:grid-cols-2">
                                  <span className="break-words">A. {q.option_a}</span>
                                  <span className="break-words">B. {q.option_b}</span>
                                  <span className="break-words">C. {q.option_c}</span>
                                  <span className="break-words">D. {q.option_d}</span>
                                </span>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              )}
            </div>

            {/* Step 3 — ELAM-314 scheduling and review (no publish control) */}
            <fieldset disabled={create.isPending} className={cn("space-y-3 pb-2", step !== 2 && "hidden")}>
              {batch && (
                <p className="text-sm text-muted-foreground" data-testid="batch-window">
                  The test must open and close within the batch: {formatDate(batch.start_date)} – {formatDate(batch.end_date)}.
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField id="t-open" label="Open at" error={errors.open_at?.message}>
                  <Input id="t-open" type="datetime-local" min={nowMin} aria-invalid={!!errors.open_at} {...register("open_at")} />
                </FormField>
                <FormField id="t-close" label="Close at" error={errors.close_at?.message}>
                  <Input id="t-close" type="datetime-local" min={nowMin} aria-invalid={!!errors.close_at} {...register("close_at")} />
                </FormField>
              </div>
              {step === 2 && <Review values={v} count={chosen.length} />}
            </fieldset>
          </DialogBody>

          <DialogFooter className="sm:justify-between">
            <Button type="button" variant="outline" onClick={close} disabled={create.isPending}>Cancel</Button>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              {step > 0 && <Button type="button" variant="outline" onClick={() => setStep((s) => s - 1)} disabled={create.isPending}><ChevronLeft aria-hidden="true" /> Back</Button>}
              {/* Separate keys, so React never turns the clicked Next button into the submit button mid-click
                  (that would submit the form as soon as step 3 opens). */}
              {step < 2 ? (
                <Button key="next" type="button" onClick={next} disabled={step === 1 && (bankLoading || questions.length === 0)}>Next <ChevronRight aria-hidden="true" /></Button>
              ) : (
                <Button key="submit" type="submit" form="create-test-form" disabled={create.isPending}>
                  {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
                  {create.isPending ? "Creating…" : "Create test"}
                </Button>
              )}
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** ELAM-314 review summary: what will be created, before the trainer confirms. */
function Review({ values: v, count }: { values: FormIn; count: number }) {
  const at = (s: string) => (s ? when(new Date(s).toISOString()) : "Not set yet");
  const items: [string, string][] = [
    ["Title", v.title?.trim() || "—"],
    ["Duration", `${v.duration_minutes} min`],
    ["Total marks", v.total_marks === "" || v.total_marks === undefined ? "Not set" : String(v.total_marks)],
    ["Questions", `${count} selected`],
    ["Opens", at(v.open_at)],
    ["Closes", at(v.close_at)],
  ];
  return (
    <div className="rounded-md border bg-muted/30 p-3">
      <h3 className="mb-2 text-sm font-semibold">Review</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm" data-testid="review-summary">
        {items.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="break-words font-medium" data-testid={`review-${label.toLowerCase().replace(/\s+/g, "-")}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
