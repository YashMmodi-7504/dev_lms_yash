import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, AlertTriangle, BarChart3, FileQuestion, Loader2, Lock, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import type { ApiError } from "@/api/client";
import { useQuestions } from "@/api/trainer";
import { TestError, testState, useBatchTests, useCreateTest, usePublishTest } from "@/api/tests";
import type { TrainerTest } from "@/types/tests";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BatchAccessState, ListSkeleton, SectionError } from "@/components/learning/shared";
import { minutes, TestStateBadge, when } from "@/components/tests/shared";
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

const schema = z
  .object({
    title: z.string().trim().min(1, "Enter a title").max(150, "Keep the title under 150 characters"),
    question_count: whole("the number of questions", 1),
    duration_minutes: whole("the duration", 5, 300),
    opens_at: z.string().min(1, "Choose when the test opens"),
    closes_at: z.string().min(1, "Choose when the test closes"),
  })
  .superRefine((v, ctx) => {
    const opens = new Date(v.opens_at).getTime();
    const closes = new Date(v.closes_at).getTime();
    // A minute of slack, so a time picked "now" isn't refused while the form is being filled in.
    if (Number.isFinite(opens) && opens < Date.now() - 60_000) ctx.addIssue({ code: "custom", path: ["opens_at"], message: "The opening time can't be in the past" });
    if (Number.isFinite(opens) && Number.isFinite(closes) && closes <= opens) ctx.addIssue({ code: "custom", path: ["closes_at"], message: "The closing time must be after the opening time" });
  });
type FormIn = z.input<typeof schema>;
type Values = z.output<typeof schema>;

const EMPTY: FormIn = { title: "", question_count: "" as unknown as number, duration_minutes: 30, opens_at: "", closes_at: "" };

/**
 * ELAM-192 · Test Creation & Scheduling UI at /trainer/batches/:id/tests (APIs: ELAM-191).
 * Note: the Jira ticket's description and subtasks (261–269) are the backend attempt lifecycle; this builds the UI its title describes.
 * Create saves a Draft; Publish has a confirm step and explains INSUFFICIENT_BANK_QUESTIONS with a link to the question bank.
 */
export function TestsPage() {
  const { id = "" } = useParams();
  const { batch } = useTrainerBatch(id);
  const tests = useBatchTests(id);
  const bank = useQuestions(id);
  const bankSize = bank.data?.length;
  const closed = batch?.status === "CLOSED";
  const [publishing, setPublishing] = useState<TrainerTest | null>(null);

  if (tests.isError) {
    const access = BatchAccessState({ error: tests.error, home: "/trainer" });
    if (access) return access;
  }

  const list = tests.data ?? [];
  return (
    <div>
      <PageHeader title="Tests" description="Create tests from this batch's question bank, schedule them and publish them to students." />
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

      <div className="grid gap-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <CreateTestForm batchId={id} bankSize={bankSize} disabled={closed} />

        <Card className="min-w-0">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">
            Tests {tests.data && <span className="font-normal text-muted-foreground">({list.length})</span>}
          </h2>
          {tests.isLoading ? (
            <ListSkeleton rows={4} label="Loading tests…" />
          ) : tests.isError ? (
            <SectionError title="Couldn't load tests" error={tests.error} onRetry={() => tests.refetch()} />
          ) : list.length === 0 ? (
            <EmptyState title="No tests yet — create the first one" description={closed ? "This batch is closed." : "Use the form to create a test. It starts as a draft."} />
          ) : (
            <Table data-testid="tests-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Test</TableHead>
                  <TableHead>Length</TableHead>
                  <TableHead>Window</TableHead>
                  <TableHead><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((t) => {
                  const state = testState(t);
                  return (
                    <TableRow key={String(t.id)} data-testid="test-row">
                      <TableCell className="min-w-40">
                        <div className="break-words font-medium">{t.title}</div>
                        <div className="mt-1"><TestStateBadge state={state} /></div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        <div data-testid="test-questions"><span className="tabular-nums">{t.question_count}</span> questions</div>
                        <div className="text-xs text-muted-foreground">{minutes(t.duration_minutes)}</div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        <div><span className="text-muted-foreground">Opens </span>{when(t.opens_at)}</div>
                        <div><span className="text-muted-foreground">Closes </span>{when(t.closes_at)}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap justify-end gap-2">
                          {!t.is_published && !closed && (
                            <Button size="sm" onClick={() => setPublishing(t)} aria-label={`Publish ${t.title}`}><Send aria-hidden="true" /> Publish</Button>
                          )}
                          {t.is_published && (
                            <Button asChild size="sm" variant="outline">
                              <Link to={`/trainer/tests/${t.id}/results`} aria-label={`View results for ${t.title}`}><BarChart3 aria-hidden="true" /> View results</Link>
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>
      </div>

      <PublishDialog batchId={id} test={publishing} onClose={() => setPublishing(null)} />
    </div>
  );
}

function CreateTestForm({ batchId, bankSize, disabled }: { batchId: string; bankSize: number | undefined; disabled: boolean }) {
  const create = useCreateTest(batchId);
  const [serverError, setServerError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const { register, handleSubmit, reset, control, formState: { errors } } = useForm<FormIn, unknown, Values>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const count = Number(useWatch({ control, name: "question_count" }));
  const tooMany = typeof bankSize === "number" && Number.isFinite(count) && count > bankSize;
  const nowMin = localInput(new Date());

  const onSubmit = async (v: Values) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setServerError(null);
    try {
      const saved = await create.mutateAsync({
        title: v.title,
        question_count: v.question_count,
        duration_minutes: v.duration_minutes,
        opens_at: new Date(v.opens_at).toISOString(),
        closes_at: new Date(v.closes_at).toISOString(),
      });
      toast.success(`"${saved.title ?? v.title}" saved as a draft`);
      reset(EMPTY);
    } catch (e) {
      const err = e as ApiError;
      setServerError(err.code === TestError.BATCH_CLOSED ? "This batch is closed, so tests can't be added." : err.message || "Couldn't create the test. Try again.");
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <Card className="h-fit">
      <h2 className="border-b px-4 py-3 text-sm font-semibold">Create a test</h2>
      <CardContent className="pt-4">
        {disabled && (
          <Alert variant="warning" className="mb-3">
            <Lock />
            <AlertTitle>This batch is closed</AlertTitle>
            <AlertDescription>Its tests can be viewed but not created or published.</AlertDescription>
          </Alert>
        )}
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <fieldset disabled={disabled || create.isPending} className="space-y-3">
            {serverError && <Alert variant="destructive"><AlertCircle /><AlertDescription>{serverError}</AlertDescription></Alert>}
            <FormField id="t-title" label="Title" error={errors.title?.message}>
              <Input id="t-title" maxLength={150} aria-invalid={!!errors.title} {...register("title")} />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField
                id="t-count"
                label="Number of questions"
                error={errors.question_count?.message}
                hint={typeof bankSize === "number" ? `The bank has ${bankSize}` : undefined}
              >
                <Input id="t-count" type="number" inputMode="numeric" min={1} step={1} aria-invalid={!!errors.question_count} {...register("question_count")} />
              </FormField>
              <FormField id="t-duration" label="Duration (minutes)" error={errors.duration_minutes?.message} hint="5 to 300">
                <Input id="t-duration" type="number" inputMode="numeric" min={5} max={300} step={1} aria-invalid={!!errors.duration_minutes} {...register("duration_minutes")} />
              </FormField>
            </div>
            {tooMany && (
              <Alert variant="warning" data-testid="bank-warning">
                <AlertTriangle />
                <AlertDescription>
                  This test needs {count} questions but the bank has {bankSize}. You can save it as a draft, but add more questions before you publish.
                </AlertDescription>
              </Alert>
            )}
            <FormField id="t-opens" label="Opens at" error={errors.opens_at?.message}>
              <Input id="t-opens" type="datetime-local" min={nowMin} aria-invalid={!!errors.opens_at} {...register("opens_at")} />
            </FormField>
            <FormField id="t-closes" label="Closes at" error={errors.closes_at?.message}>
              <Input id="t-closes" type="datetime-local" min={nowMin} aria-invalid={!!errors.closes_at} {...register("closes_at")} />
            </FormField>
            <Button type="submit" className="w-full">
              {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {create.isPending ? "Saving…" : "Save as draft"}
            </Button>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  );
}

/** Confirm, then PATCH /api/tests/:id/publish. A refusal keeps the dialog open and explains it (ELAM-192). */
function PublishDialog({ batchId, test, onClose }: { batchId: string; test: TrainerTest | null; onClose: () => void }) {
  const publish = usePublishTest(batchId);
  const [problem, setProblem] = useState<{ title: string; message: string; addQuestions?: boolean } | null>(null);
  const inFlight = useRef(false);
  const open = test !== null;

  const close = () => { if (!publish.isPending) { setProblem(null); onClose(); } };
  const run = async () => {
    if (!test || inFlight.current) return;
    inFlight.current = true;
    try {
      await publish.mutateAsync(test.id);
      toast.success(`"${test.title}" published`);
      setProblem(null);
      onClose();
    } catch (e) {
      const err = e as ApiError;
      const d = (err.details ?? {}) as Record<string, unknown>;
      if (err.code === TestError.INSUFFICIENT_BANK_QUESTIONS) {
        const need = typeof d.required === "number" ? d.required : test.question_count;
        const have = typeof d.available === "number" ? d.available : undefined;
        setProblem({
          title: "Not enough questions in the bank",
          message: have !== undefined
            ? `This test needs ${need} questions but the bank has ${have}. Add ${need - have} more, or lower the number of questions.`
            : `This test needs ${need} questions but the bank doesn't have that many yet. Add more questions, then publish.`,
          addQuestions: true,
        });
      } else if (err.code === TestError.TEST_ALREADY_PUBLISHED) {
        setProblem({ title: "Already published", message: "This test was published already. The list has been refreshed." });
      } else if (err.code === TestError.BATCH_CLOSED) {
        setProblem({ title: "This batch is closed", message: "Tests in a closed batch can't be published." });
      } else {
        setProblem({ title: "Couldn't publish the test", message: err.message || "Something went wrong. Please try again." });
      }
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent hideClose={publish.isPending} onEscapeKeyDown={(e) => { if (publish.isPending) e.preventDefault(); }} onInteractOutside={(e) => { if (publish.isPending) e.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>Publish this test?</DialogTitle>
          <DialogDescription>
            {test ? `"${test.title}" will be visible to students in this batch. It opens on ${when(test.opens_at)} and closes on ${when(test.closes_at)}.` : ""}
          </DialogDescription>
        </DialogHeader>
        {problem && (
          <DialogBody>
            <Alert variant="destructive" data-testid="publish-problem">
              <AlertTriangle />
              <AlertTitle>{problem.title}</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>{problem.message}</p>
                {problem.addQuestions && (
                  <Button asChild size="sm" variant="outline">
                    <Link to={`/trainer/batches/${batchId}/questions`}><FileQuestion aria-hidden="true" /> Add questions</Link>
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          </DialogBody>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={publish.isPending}>{problem ? "Close" : "Cancel"}</Button>
          {!problem && (
            <Button onClick={run} disabled={publish.isPending}>
              {publish.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
              {publish.isPending ? "Publishing…" : "Publish"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
