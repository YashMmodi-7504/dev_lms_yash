import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { explainProjectError, ProjectError, useSaveProjectConfig } from "@/api/projects";
import type { ApiError } from "@/api/client";
import type { LearningBatch } from "@/types/learning";
import { formatDate } from "@/lib/catalog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toLocalInput } from "./shared";

const TITLE_MAX = 150;
const BRIEF_MAX = 5000;

/** The batch's first and last moments (local time), matching the server's "within the batch dates" check. */
const batchStart = (b: LearningBatch) => new Date(`${b.start_date}T00:00:00`);
const batchEnd = (b: LearningBatch) => new Date(`${b.end_date}T23:59:59.999`);

const makeSchema = (b: LearningBatch) =>
  z
    .object({
      project_title: z.string().trim().min(1, "Enter a project title").max(TITLE_MAX, `Keep the title under ${TITLE_MAX} characters`),
      project_brief: z.string().trim().min(1, "Enter the project brief").max(BRIEF_MAX, "Keep the brief under 5,000 characters"),
      project_deadline: z.string().min(1, "Choose the submission deadline"),
    })
    .superRefine((v, ctx) => {
      const at = new Date(v.project_deadline).getTime();
      if (!v.project_deadline) return;
      if (!Number.isFinite(at)) { ctx.addIssue({ code: "custom", path: ["project_deadline"], message: "Choose a valid date and time" }); return; }
      if (at < batchStart(b).getTime() || at > batchEnd(b).getTime()) {
        ctx.addIssue({ code: "custom", path: ["project_deadline"], message: `The deadline must fall within the batch dates (${formatDate(b.start_date)} – ${formatDate(b.end_date)})` });
      }
    });
type Values = z.infer<ReturnType<typeof makeSchema>>;
type Field = keyof Values;

const valuesOf = (b: LearningBatch): Values => ({
  project_title: b.project_title ?? "",
  project_brief: b.project_brief ?? "",
  project_deadline: toLocalInput(b.project_deadline),
});

/**
 * ELAM-73 / ELAM-295 — the reusable project brief form. Sends exactly project_title, project_brief and project_deadline
 * (PATCH /api/batches/:id/project-config). Never shows or sends the program rules. Render it with `key={batch.id}`,
 * so switching batches never carries over the previous batch's values.
 */
export function ProjectBriefForm({ batch, readOnly }: { batch: LearningBatch; readOnly: boolean }) {
  const save = useSaveProjectConfig(batch.id);
  const inFlight = useRef(false);
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null);
  const { register, handleSubmit, reset, setError, control, formState: { errors, isDirty } } = useForm<Values>({
    resolver: zodResolver(makeSchema(batch)),
    defaultValues: valuesOf(batch),
  });
  const brief = useWatch({ control, name: "project_brief" }) ?? "";
  const configured = !!batch.project_title;

  const onSubmit = async (v: Values) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setProblem(null);
    try {
      const res = await save.mutateAsync({
        project_title: v.project_title.trim(),
        project_brief: v.project_brief.trim(),
        project_deadline: new Date(v.project_deadline).toISOString(),
      });
      // The form shows what the server saved.
      reset({
        project_title: res.project_title ?? v.project_title,
        project_brief: res.project_brief ?? v.project_brief,
        project_deadline: res.project_deadline ? toLocalInput(res.project_deadline) : v.project_deadline,
      });
      toast.success(configured ? "Project brief updated" : "Project brief saved");
    } catch (e) {
      // Typed values stay in the form.
      const err = e as ApiError;
      const fields = (err.details?.fields ?? null) as Record<string, string> | null;
      if (err.code === ProjectError.DEADLINE_OUT_OF_RANGE) {
        setError("project_deadline", { type: "server", message: explainProjectError(err).message });
      } else if (err.code === "VALIDATION_ERROR" && fields) {
        for (const [name, message] of Object.entries(fields)) if (name in valuesOf(batch)) setError(name as Field, { type: "server", message });
      } else {
        setProblem(explainProjectError(err));
      }
    } finally {
      inFlight.current = false;
    }
  };

  const min = toLocalInput(batchStart(batch).toISOString());
  const max = toLocalInput(new Date(`${batch.end_date}T23:59:00`).toISOString());

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4" data-testid="project-brief-form">
      {problem && (
        <Alert variant="destructive" data-testid="config-error">
          <AlertCircle />
          <AlertTitle>{problem.title}</AlertTitle>
          <AlertDescription>{problem.message}</AlertDescription>
        </Alert>
      )}
      <fieldset disabled={readOnly || save.isPending} className="space-y-4">
        <FormField id="p-title" label="Project title" error={errors.project_title?.message}>
          <Input id="p-title" maxLength={TITLE_MAX} aria-invalid={!!errors.project_title} {...register("project_title")} />
        </FormField>
        <FormField
          id="p-brief"
          label="Project brief"
          error={errors.project_brief?.message}
          hint={<span data-testid="brief-counter">{brief.length.toLocaleString("en-IN")} / 5,000 characters</span>}
        >
          <Textarea id="p-brief" rows={8} maxLength={BRIEF_MAX} aria-invalid={!!errors.project_brief} {...register("project_brief")} />
        </FormField>
        {errors.project_brief && <p className="-mt-3 text-xs text-muted-foreground" data-testid="brief-counter-error">{brief.length.toLocaleString("en-IN")} / 5,000 characters</p>}
        <FormField
          id="p-deadline"
          label="Submission deadline"
          error={errors.project_deadline?.message}
          hint={`Between ${formatDate(batch.start_date)} and ${formatDate(batch.end_date)} (the batch dates)`}
        >
          <Input id="p-deadline" type="datetime-local" min={min} max={max} aria-invalid={!!errors.project_deadline} {...register("project_deadline")} />
        </FormField>
      </fieldset>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
            {save.isPending ? "Saving…" : configured ? "Save changes" : "Save project brief"}
          </Button>
          {isDirty && !save.isPending && <span className="text-xs text-muted-foreground">Unsaved changes</span>}
        </div>
      )}
    </form>
  );
}
