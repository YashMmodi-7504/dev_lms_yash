import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { useSaveProgram } from "@/api/admin";
import type { ApiError } from "@/api/client";
import type { Program, ProgramInput } from "@/types/admin";
import { BRANCHES, CERT_TEMPLATES, YEARS } from "@/lib/catalog";
import { FormDialog } from "@/components/admin/FormDialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { MultiCheck } from "@/components/ui/multi-check";
import { NativeSelect } from "@/components/ui/native-select";
import { Segmented } from "@/components/ui/segmented";

const pct = (what: string) =>
  z.number({ invalid_type_error: `Enter the ${what} (0–100)` }).min(0, "Must be 0 to 100").max(100, "Must be 0 to 100");

const schema = z
  .object({
    name: z.string().trim().min(1, "Enter the program name").max(150, "Keep it under 150 characters"),
    sponsor: z.string().trim().min(1, "Enter the sponsor").max(150, "Keep it under 150 characters"),
    eligibility_years: z.array(z.number()).min(1, "Pick at least one year"),
    eligibility_branches: z.array(z.string()).min(1, "Pick at least one branch"),
    eligibility_gender: z.enum(["ANY", "FEMALE", "MALE"]),
    min_attendance_pct: pct("minimum attendance"),
    pass_pct: pct("pass mark"),
    max_retakes: z.number({ invalid_type_error: "Enter 0 to 5" }).int("Use a whole number").min(0, "Must be 0 to 5").max(5, "Must be 0 to 5"),
    project_mode: z.enum(["SOLO", "TEAM", "BOTH"]),
    max_team_size: z.number().int().nullable(),
    project_required: z.boolean(),
    cert_template_id: z.string().min(1, "Pick a certificate template"),
  })
  .superRefine((v, ctx) => {
    if (v.project_mode !== "SOLO" && (v.max_team_size === null || Number.isNaN(v.max_team_size) || v.max_team_size < 2 || v.max_team_size > 10)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["max_team_size"], message: "Team size must be 2 to 10" });
    }
  });
type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = {
  name: "", sponsor: "", eligibility_years: [], eligibility_branches: [], eligibility_gender: "ANY",
  min_attendance_pct: 75, pass_pct: 40, max_retakes: 1, project_mode: "SOLO", max_team_size: null,
  project_required: true, cert_template_id: "",
};

const toValues = (p: Program): FormValues => ({
  name: p.name, sponsor: p.sponsor, eligibility_years: p.eligibility_years, eligibility_branches: p.eligibility_branches,
  eligibility_gender: p.eligibility_gender, min_attendance_pct: p.min_attendance_pct, pass_pct: p.pass_pct,
  max_retakes: p.max_retakes, project_mode: p.project_mode, max_team_size: p.max_team_size,
  project_required: p.project_required, cert_template_id: p.cert_template_id,
});

/**
 * ELAM-91 · T7 — ProgramFormModal. Create (ELAM-110, POST /api/programs) and
 * edit (ELAM-111, PUT /api/programs/:id, ACTIVE programs only). Lifecycle fields are never sent.
 */
export function ProgramFormModal({ open, onOpenChange, program }: { open: boolean; onOpenChange: (o: boolean) => void; program?: Program }) {
  const save = useSaveProgram();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, control, handleSubmit, reset, watch, setValue, formState: { errors, isDirty } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  useEffect(() => {
    if (open) { reset(program ? toValues(program) : EMPTY); setServerError(null); }
  }, [open, program, reset]);

  const mode = watch("project_mode");
  useEffect(() => { if (mode === "SOLO") setValue("max_team_size", null, { shouldValidate: false }); }, [mode, setValue]);

  const onSubmit = async (v: FormValues) => {
    setServerError(null);
    const input: ProgramInput = {
      ...v,
      name: v.name.trim(),
      sponsor: v.sponsor.trim(),
      max_team_size: v.project_mode === "SOLO" ? null : v.max_team_size,
      // Not in ELAM-6 — confirm with the backend. New programs default to on, as the blueprint form had it.
      trainer_messaging_enabled: program?.trainer_messaging_enabled ?? true,
    };
    try {
      await save.mutateAsync({ id: program?.id, input });
      toast.success(program ? "Changes saved" : `Program "${input.name}" created`);
      onOpenChange(false);
    } catch (e) {
      setServerError((e as ApiError).message);
    }
  };

  const num = { valueAsNumber: true } as const;
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={program ? "Edit program" : "New program"}
      description={program ? "Changes apply to new batches. Existing batches keep their rules." : "Set who can join and the rules every batch of this program follows."}
      formId="program-form"
      submitLabel={program ? "Save changes" : "Create program"}
      dirty={isDirty}
      saving={save.isPending}
      wide
    >
      <form id="program-form" onSubmit={handleSubmit(onSubmit)} noValidate>
        <fieldset disabled={save.isPending} className="space-y-5 pb-2">
          {serverError && <Alert variant="destructive"><AlertCircle /><AlertDescription>{serverError}</AlertDescription></Alert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="name" label="Program name" error={errors.name?.message}>
              <Input id="name" aria-invalid={!!errors.name} {...register("name")} />
            </FormField>
            <FormField id="sponsor" label="Sponsor" error={errors.sponsor?.message}>
              <Input id="sponsor" aria-invalid={!!errors.sponsor} {...register("sponsor")} />
            </FormField>
          </div>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Who can join</h3>
            <FormField id="eligibility_years" label="Years of study" error={errors.eligibility_years?.message}>
              <Controller control={control} name="eligibility_years" render={({ field }) => (
                <MultiCheck id="eligibility_years" ariaLabel="Years of study" options={YEARS} value={field.value} onChange={field.onChange} invalid={!!errors.eligibility_years} />
              )} />
            </FormField>
            <FormField id="eligibility_branches" label="Branches" error={errors.eligibility_branches?.message}>
              <Controller control={control} name="eligibility_branches" render={({ field }) => (
                <MultiCheck id="eligibility_branches" ariaLabel="Branches" options={BRANCHES} value={field.value} onChange={field.onChange} invalid={!!errors.eligibility_branches} />
              )} />
            </FormField>
            <FormField id="eligibility_gender" label="Gender">
              <Controller control={control} name="eligibility_gender" render={({ field }) => (
                <Segmented id="eligibility_gender" ariaLabel="Gender" value={field.value} onChange={field.onChange}
                  options={[{ value: "ANY", label: "Any" }, { value: "FEMALE", label: "Female" }, { value: "MALE", label: "Male" }]} />
              )} />
            </FormField>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Rules</h3>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField id="min_attendance_pct" label="Minimum attendance %" error={errors.min_attendance_pct?.message}>
                <Input id="min_attendance_pct" type="number" inputMode="numeric" min={0} max={100} aria-invalid={!!errors.min_attendance_pct} {...register("min_attendance_pct", num)} />
              </FormField>
              <FormField id="pass_pct" label="Pass mark %" error={errors.pass_pct?.message}>
                <Input id="pass_pct" type="number" inputMode="numeric" min={0} max={100} aria-invalid={!!errors.pass_pct} {...register("pass_pct", num)} />
              </FormField>
              <FormField id="max_retakes" label="Maximum retakes" error={errors.max_retakes?.message}>
                <Input id="max_retakes" type="number" inputMode="numeric" min={0} max={5} aria-invalid={!!errors.max_retakes} {...register("max_retakes", num)} />
              </FormField>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Capstone project</h3>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" {...register("project_required")} />
              Students must complete a project
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="project_mode" label="Project mode">
                <Controller control={control} name="project_mode" render={({ field }) => (
                  <Segmented id="project_mode" ariaLabel="Project mode" value={field.value} onChange={field.onChange} className="w-full"
                    options={[{ value: "SOLO", label: "Solo" }, { value: "TEAM", label: "Team" }, { value: "BOTH", label: "Both" }]} />
                )} />
              </FormField>
              <FormField id="max_team_size" label="Maximum team size" error={errors.max_team_size?.message} hint={mode === "SOLO" ? "Not used for solo projects." : "2 to 10 students."}>
                <Controller control={control} name="max_team_size" render={({ field }) => (
                  <Input id="max_team_size" type="number" inputMode="numeric" min={2} max={10} disabled={mode === "SOLO"} aria-invalid={!!errors.max_team_size}
                    value={field.value ?? ""} onBlur={field.onBlur} ref={field.ref}
                    onChange={(e) => field.onChange(e.target.value === "" ? null : Number(e.target.value))} />
                )} />
              </FormField>
            </div>
          </section>

          <FormField id="cert_template_id" label="Certificate template" error={errors.cert_template_id?.message}>
            <NativeSelect id="cert_template_id" aria-invalid={!!errors.cert_template_id} {...register("cert_template_id")}>
              <option value="">Choose a template…</option>
              {CERT_TEMPLATES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </NativeSelect>
          </FormField>
        </fieldset>
      </form>
    </FormDialog>
  );
}
