import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, AlertTriangle, ArchiveRestore, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useLifecycleAction, useSaveInstitution } from "@/api/admin";
import { ApiError } from "@/api/client";
import { ErrorCode } from "@/api/errorCodes";
import type { EntityId, Institution, InstitutionInput } from "@/types/admin";
import { INDIAN_STATES } from "@/lib/catalog";
import { FormDialog } from "@/components/admin/FormDialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

const schema = z.object({
  name: z.string().trim().min(1, "Enter the institution name").max(200, "Keep it under 200 characters"),
  code: z.string().trim().min(1, "Enter a code").max(30, "Keep it under 30 characters")
    .regex(/^[A-Za-z0-9-]+$/, "Use letters, numbers and hyphens only")
    .transform((c) => c.toUpperCase()),
  state: z.string().min(1, "Pick a state"),
  district: z.string().trim().min(1, "Enter the district"),
  contact_person: z.string().trim().min(1, "Enter the contact person"),
  contact_phone: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a 10-digit mobile number starting with 6–9"),
  contact_email: z.string().trim().min(1, "Enter an email").email("Enter a valid email"),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

const EMPTY: FormIn = { name: "", code: "", state: "", district: "", contact_person: "", contact_phone: "", contact_email: "" };
const toValues = (i: Institution): FormIn => ({
  name: i.name, code: i.code, state: i.state, district: i.district,
  contact_person: i.contact_person, contact_phone: i.contact_phone, contact_email: i.contact_email,
});

/**
 * ELAM-10 · T9 — InstitutionFormModal. Create (ELAM-42, POST /api/institutions) and
 * edit (ELAM-116, PUT /api/institutions/:id, ACTIVE only; lifecycle fields aren't editable).
 * A code that belongs to an ARCHIVED institution offers to reactivate it instead of a new record.
 */
export function InstitutionFormModal({ open, onOpenChange, institution, archived }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  institution?: Institution;
  /** Archived rows already loaded — fallback when the server doesn't name the archived match. */
  archived: Institution[];
}) {
  const save = useSaveInstitution();
  const lifecycle = useLifecycleAction("institutions");
  const [serverError, setServerError] = useState<string | null>(null);
  const [archivedMatch, setArchivedMatch] = useState<{ id: EntityId; name: string; code: string } | null>(null);
  const { register, handleSubmit, reset, setError, formState: { errors, isDirty } } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  useEffect(() => {
    if (open) { reset(institution ? toValues(institution) : EMPTY); setServerError(null); setArchivedMatch(null); }
  }, [open, institution, reset]);

  const onSubmit = async (v: FormOut) => {
    setServerError(null);
    setArchivedMatch(null);
    const input: InstitutionInput = v;
    try {
      await save.mutateAsync({ id: institution?.id, input });
      toast.success(institution ? "Changes saved" : `"${input.name}" added`);
      onOpenChange(false);
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 409 && !institution) {
        const d = err.details ?? {};
        const fromServer = err.code === ErrorCode.INSTITUTION_CODE_ARCHIVED || d.institution_id !== undefined;
        const local = archived.find((a) => a.code.toUpperCase() === input.code);
        if (fromServer || local) {
          const id = (d.institution_id as EntityId | undefined) ?? local?.id;
          if (id !== undefined) {
            setArchivedMatch({ id, name: (typeof d.name === "string" ? d.name : local?.name) ?? input.code, code: input.code });
            return;
          }
        }
      }
      if (err.status === 409) setError("code", { message: "An institution with this code already exists. Use a different code." });
      else setServerError(err.message);
    }
  };

  const reactivate = async () => {
    if (!archivedMatch) return;
    try {
      await lifecycle.mutateAsync({ id: archivedMatch.id, action: "reactivate" });
      toast.success(`"${archivedMatch.name}" is active again`);
      onOpenChange(false);
    } catch (e) {
      setServerError((e as ApiError).message);
    }
  };

  const busy = save.isPending || lifecycle.isPending;
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={institution ? "Edit institution" : "New institution"}
      description={institution ? "Update the institution's details. Its status doesn't change here." : "Add a college or institute that hosts batches."}
      formId="institution-form"
      submitLabel={institution ? "Save changes" : "Add institution"}
      dirty={isDirty && !archivedMatch}
      saving={busy}
      wide
    >
      <form id="institution-form" onSubmit={handleSubmit(onSubmit)} noValidate>
        <fieldset disabled={busy} className="space-y-4 pb-2">
          {serverError && <Alert variant="destructive"><AlertCircle /><AlertDescription>{serverError}</AlertDescription></Alert>}
          {archivedMatch && (
            <Alert variant="warning">
              <AlertTriangle />
              <AlertTitle>This code belongs to an archived institution</AlertTitle>
              <AlertDescription className="space-y-2">
                <p><span className="font-medium">{archivedMatch.name}</span> ({archivedMatch.code}) was archived. Reactivate it instead of adding it again, so its history stays in one place.</p>
                <Button type="button" size="sm" onClick={reactivate} disabled={busy}>
                  {lifecycle.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ArchiveRestore aria-hidden="true" />}
                  Reactivate existing institution
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <FormField id="name" label="Institution name" error={errors.name?.message}>
                <Input id="name" aria-invalid={!!errors.name} {...register("name")} />
              </FormField>
            </div>
            <FormField id="code" label="Code" error={errors.code?.message} hint="Letters, numbers and hyphens. Saved in capitals.">
              <Input id="code" className="font-mono uppercase" autoCapitalize="characters" aria-invalid={!!errors.code} {...register("code")} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="state" label="State" error={errors.state?.message}>
              <NativeSelect id="state" aria-invalid={!!errors.state} {...register("state")}>
                <option value="">Choose a state…</option>
                {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </NativeSelect>
            </FormField>
            <FormField id="district" label="District" error={errors.district?.message}>
              <Input id="district" aria-invalid={!!errors.district} {...register("district")} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="contact_person" label="Contact person" error={errors.contact_person?.message}>
              <Input id="contact_person" autoComplete="name" aria-invalid={!!errors.contact_person} {...register("contact_person")} />
            </FormField>
            <FormField id="contact_phone" label="Mobile number" error={errors.contact_phone?.message}>
              <Input id="contact_phone" type="tel" inputMode="numeric" maxLength={10} autoComplete="tel-national" aria-invalid={!!errors.contact_phone} {...register("contact_phone")} />
            </FormField>
            <FormField id="contact_email" label="Email" error={errors.contact_email?.message}>
              <Input id="contact_email" type="email" autoComplete="email" aria-invalid={!!errors.contact_email} {...register("contact_email")} />
            </FormField>
          </div>
        </fieldset>
      </form>
    </FormDialog>
  );
}
