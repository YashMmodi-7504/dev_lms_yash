import { useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, CheckCircle2, Loader2, Lock, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { useCreateQuestion, useQuestions } from "@/api/trainer";
import type { ApiError } from "@/api/client";
import type { OptionKey, Question } from "@/types/learning";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/ui/states";
import { BatchAccessState, ListSkeleton, SectionError } from "@/components/learning/shared";
import { TrainerBatchPicker, useTrainerBatch } from "./TrainerBatchPicker";

const OPTIONS: OptionKey[] = ["A", "B", "C", "D"];
const field = (label: string, max: number) => z.string().trim().min(1, `Enter ${label}`).max(max, `Keep it under ${max} characters`);

const schema = z.object({
  question_text: field("the question", 1000),
  option_a: field("option A", 300),
  option_b: field("option B", 300),
  option_c: field("option C", 300),
  option_d: field("option D", 300),
  correct_option: z.enum(["A", "B", "C", "D"], { errorMap: () => ({ message: "Choose the correct option" }) }),
});
type Values = z.infer<typeof schema>;

const optionKey = (k: OptionKey) => `option_${k.toLowerCase()}` as "option_a" | "option_b" | "option_c" | "option_d";
// No correct option is chosen at first, so the radio group starts empty.
const EMPTY: Partial<Values> = { question_text: "", option_a: "", option_b: "", option_c: "", option_d: "" };

/**
 * ELAM-190 · T31 — Question bank at /trainer/batches/:id/questions (ELAM-247 layout, ELAM-248/250 form and
 * validation, ELAM-249 list, ELAM-251 APIs, ELAM-252 states).
 * Note: the earlier design had admins create questions and trainers only publish tests; this ticket has the trainer create them.
 */
export function QuestionBankPage() {
  const { id = "" } = useParams();
  const { batch } = useTrainerBatch(id);
  const questions = useQuestions(id);
  const [query, setQuery] = useState("");
  const closed = batch?.status === "CLOSED";

  if (questions.isError) {
    const access = BatchAccessState({ error: questions.error, home: "/trainer" });
    if (access) return access;
  }

  const all = questions.data ?? [];
  const q = query.trim().toLowerCase();
  const shown = q
    ? all.filter((x) => [x.question_text, x.option_a, x.option_b, x.option_c, x.option_d].some((t) => t.toLowerCase().includes(q)))
    : all;

  return (
    <div>
      <PageHeader title="Question bank" description="Multiple-choice questions for this batch's tests." />
      <TrainerBatchPicker
        batchId={id}
        section="questions"
        extra={questions.data ? [["Questions", <span data-testid="question-count">{all.length}</span>]] : undefined}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <QuestionForm batchId={id} disabled={closed} />

        <Card className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
            <h2 className="text-sm font-semibold">
              Questions {questions.data && <span className="font-normal text-muted-foreground">({q ? `${shown.length} of ${all.length}` : all.length})</span>}
            </h2>
            {all.length > 0 && (
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search questions" aria-label="Search questions" className="pl-8" />
              </div>
            )}
          </div>
          {questions.isLoading ? (
            <ListSkeleton rows={4} label="Loading questions…" />
          ) : questions.isError ? (
            <SectionError title="Couldn't load questions" error={questions.error} onRetry={() => questions.refetch()} />
          ) : all.length === 0 ? (
            <EmptyState title="No questions yet — add the first one" description={closed ? "This batch is closed." : "Use the form to add a multiple-choice question."} />
          ) : shown.length === 0 ? (
            <EmptyState title="No questions match" action={<Button variant="outline" size="sm" onClick={() => setQuery("")}>Clear search</Button>} />
          ) : (
            <ol className="divide-y" aria-label="Questions">
              {shown.map((x) => <QuestionItem key={String(x.id)} q={x} />)}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}

function QuestionItem({ q }: { q: Question }) {
  return (
    <li className="space-y-2 p-4" data-testid="question-item">
      <p className="whitespace-pre-wrap break-words font-medium">{q.question_text}</p>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {OPTIONS.map((k) => {
          const correct = q.correct_option === k;
          return (
            <li
              key={k}
              data-correct={correct || undefined}
              className={cn("flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-sm", correct ? "border-success/50 bg-success/10" : "bg-background")}
            >
              <span className="font-semibold">{k}.</span>
              <span className="min-w-0 flex-1 break-words">{q[optionKey(k)]}</span>
              {correct && (
                <Badge variant="success" className="shrink-0"><CheckCircle2 aria-hidden="true" /> Correct</Badge>
              )}
            </li>
          );
        })}
      </ul>
    </li>
  );
}

function QuestionForm({ batchId, disabled }: { batchId: string; disabled: boolean }) {
  const create = useCreateQuestion(batchId);
  const [serverError, setServerError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  const onSubmit = async (v: Values) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setServerError(null);
    try {
      await create.mutateAsync(v); // zod has already trimmed every field
      toast.success("Question added");
      reset({ ...EMPTY, correct_option: undefined });
    } catch (e) {
      // Keep what the trainer typed so nothing is lost.
      setServerError((e as ApiError).message || "Couldn't add the question. Try again.");
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <Card className="h-fit">
      <h2 className="border-b px-4 py-3 text-sm font-semibold">Add a question</h2>
      <CardContent className="pt-4">
        {disabled && (
          <Alert variant="warning" className="mb-3">
            <Lock />
            <AlertTitle>This batch is closed</AlertTitle>
            <AlertDescription>Questions can be viewed but not added.</AlertDescription>
          </Alert>
        )}
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <fieldset disabled={disabled || create.isPending} className="space-y-3">
            {serverError && <Alert variant="destructive"><AlertCircle /><AlertDescription>{serverError}</AlertDescription></Alert>}
            <FormField id="q-text" label="Question" error={errors.question_text?.message}>
              <Textarea id="q-text" rows={3} aria-invalid={!!errors.question_text} {...register("question_text")} />
            </FormField>
            {OPTIONS.map((k) => {
              const name = optionKey(k);
              return (
                <FormField key={k} id={`q-${name}`} label={`Option ${k}`} error={errors[name]?.message}>
                  <Input id={`q-${name}`} aria-invalid={!!errors[name]} {...register(name)} />
                </FormField>
              );
            })}
            <fieldset aria-describedby={errors.correct_option ? "q-correct-error" : undefined}>
              <legend className="mb-1.5 text-sm font-medium">Correct option</legend>
              <div className="flex flex-wrap gap-2">
                {OPTIONS.map((k) => (
                  <label key={k} className="flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/10">
                    <input type="radio" value={k} className="accent-[var(--color-primary)]" {...register("correct_option")} />
                    {k}
                  </label>
                ))}
              </div>
              {errors.correct_option && <p id="q-correct-error" className="mt-1.5 text-xs text-destructive">{errors.correct_option.message}</p>}
            </fieldset>
            <Button type="submit" className="w-full">
              {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {create.isPending ? "Adding…" : "Add question"}
            </Button>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  );
}
