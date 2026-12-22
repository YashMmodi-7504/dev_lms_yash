import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Lock } from "lucide-react";
import { toast } from "sonner";
import { useSaveUser, useUser } from "@/api/users";
import type { ApiError } from "@/api/client";
import { ErrorCode } from "@/api/errorCodes";
import { useAuth } from "@/auth/useAuth";
import type { Role } from "@/types/auth";
import type { EntityId } from "@/types/admin";
import type { Gender, User, UserInput } from "@/types/users";
import { BRANCHES, YEARS } from "@/lib/catalog";
import { FormDialog } from "@/components/admin/FormDialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { GENDERS, InviteBadge, ROLES, UserStatusBadges } from "./UserBadges";

const ROLE_VALUES: string[] = ROLES.map((r) => r.value);

const schema = z
  .object({
    full_name: z.string().trim().min(1, "Enter the full name").max(150, "Keep it under 150 characters"),
    email: z.string().trim().min(1, "Enter an email").max(254, "That email is too long").email("Enter a valid email"),
    phone: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a 10-digit mobile number starting with 6–9"),
    role: z.string().refine((r) => ROLE_VALUES.includes(r), "Pick a role"),
    year: z.string(),
    branch: z.string(),
    gender: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.role !== "STUDENT") return;
    if (!v.year) ctx.addIssue({ code: "custom", path: ["year"], message: "Pick a year" });
    if (!v.branch) ctx.addIssue({ code: "custom", path: ["branch"], message: "Pick a branch" });
    if (!v.gender) ctx.addIssue({ code: "custom", path: ["gender"], message: "Pick a gender" });
  });
type FormValues = z.infer<typeof schema>;
type FieldName = keyof FormValues;

const EMPTY: FormValues = { full_name: "", email: "", phone: "", role: "", year: "", branch: "", gender: "" };
const toValues = (u: User): FormValues => ({
  full_name: u.full_name, email: u.email, phone: u.phone ?? "", role: u.role,
  year: u.year ? String(u.year) : "", branch: u.branch ?? "", gender: u.gender ?? "",
});

/** Student fields are sent only for students; for other roles they're left out. */
function toInput(v: FormValues): UserInput {
  const base: UserInput = { full_name: v.full_name, email: v.email, phone: v.phone, role: v.role as Role };
  return v.role === "STUDENT" ? { ...base, year: Number(v.year), branch: v.branch, gender: v.gender as Gender } : base;
}

const FIELDS: FieldName[] = ["full_name", "email", "phone", "role", "year", "branch", "gender"];

/**
 * ELAM-168 (create, POST /api/users) and ELAM-169 (edit, PUT /api/users/:id, pre-filled from GET /api/users/:id).
 * Protected fields (password, lock, first login, invite status, active status, failed attempts) are never
 * part of the form. Year, branch and gender appear and are required only for students.
 */
export function UserFormModal({ open, onOpenChange, userId }: { open: boolean; onOpenChange: (o: boolean) => void; userId?: EntityId }) {
  const editing = userId !== undefined;
  const { user: me } = useAuth();
  const existing = useUser(open && editing ? userId : undefined);
  const save = useSaveUser();
  const [serverError, setServerError] = useState<string | null>(null);
  const loadedFor = useRef<string | null>(null);

  const { register, handleSubmit, reset, setError, watch, formState: { errors, isDirty } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  // Fill the form once per opening, so a background refetch never wipes what's been typed.
  useEffect(() => {
    if (!open) { loadedFor.current = null; return; }
    const key = editing ? String(userId) : "new";
    if (loadedFor.current === key) return;
    if (editing && !existing.data) return;
    loadedFor.current = key;
    setServerError(null);
    reset(editing && existing.data ? toValues(existing.data) : EMPTY);
  }, [open, editing, userId, existing.data, reset]);

  const role = watch("role");
  const isMe = editing && !!me && String(me.id) === String(userId);

  // A ref, not state: a double click can submit twice before React re-renders the disabled button.
  const inFlight = useRef(false);
  const onSubmit = async (v: FormValues) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setServerError(null);
    try {
      await save.mutateAsync({ id: userId, input: toInput(v) });
      toast.success(editing ? "Changes saved" : "User created. An invitation email is being sent.");
      onOpenChange(false);
    } catch (e) {
      const err = e as ApiError;
      const field = typeof err.details?.field === "string" ? (err.details.field as FieldName) : undefined;
      const fieldErrors = err.details?.fields && typeof err.details.fields === "object" ? (err.details.fields as Record<string, unknown>) : null;
      if (err.code === ErrorCode.USER_EMAIL_EXISTS || (err.status === 409 && field === "email")) {
        setError("email", { message: "A user with this email already exists. Use a different email." }, { shouldFocus: true });
      } else if (err.code === ErrorCode.USER_PHONE_EXISTS || (err.status === 409 && field === "phone")) {
        setError("phone", { message: "A user with this mobile number already exists." }, { shouldFocus: true });
      } else if (fieldErrors && Object.keys(fieldErrors).some((k) => FIELDS.includes(k as FieldName))) {
        for (const [k, m] of Object.entries(fieldErrors)) if (FIELDS.includes(k as FieldName)) setError(k as FieldName, { message: String(m) });
      } else {
        setServerError(err.message);
      }
    } finally {
      inFlight.current = false;
    }
  };

  const busy = save.isPending;
  const loading = editing && existing.isLoading;
  const loadError = editing && existing.isError;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? "Edit user" : "New user"}
      description={editing ? "Update this user's details." : "They'll get an email with a temporary password and must change it when they first sign in."}
      formId="user-form"
      submitLabel={editing ? "Save changes" : "Create user"}
      dirty={isDirty}
      saving={busy}
      wide
    >
      {loading ? (
        <LoadingState label="Loading user…" />
      ) : loadError ? (
        <ErrorState
          title={(existing.error as ApiError | null)?.status === 404 ? "User not found" : "Couldn't load this user"}
          message={(existing.error as ApiError | null)?.status === 404 ? "This user may have been removed." : existing.error?.message}
          onRetry={(existing.error as ApiError | null)?.status === 404 ? undefined : () => existing.refetch()}
        />
      ) : (
        <form id="user-form" onSubmit={handleSubmit(onSubmit)} noValidate>
          <fieldset disabled={busy} className="space-y-4 pb-2">
            {serverError && <Alert variant="destructive"><AlertCircle /><AlertDescription>{serverError}</AlertDescription></Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="full_name" label="Full name" error={errors.full_name?.message}>
                <Input id="full_name" autoComplete="off" aria-invalid={!!errors.full_name} {...register("full_name")} />
              </FormField>
              <FormField id="user_email" label="Email" error={errors.email?.message}>
                <Input id="user_email" type="email" autoComplete="off" aria-invalid={!!errors.email} {...register("email")} />
              </FormField>
              <FormField id="user_phone" label="Mobile number" error={errors.phone?.message} hint="10 digits, starting with 6–9.">
                <Input id="user_phone" type="tel" inputMode="numeric" maxLength={10} autoComplete="off" aria-invalid={!!errors.phone} {...register("phone")} />
              </FormField>
              <FormField id="user_role" label="Role" error={errors.role?.message} hint={isMe ? "You can't change your own role." : undefined}>
                <NativeSelect id="user_role" aria-invalid={!!errors.role} disabled={isMe} {...register("role")}>
                  <option value="">Choose a role…</option>
                  {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </NativeSelect>
              </FormField>
            </div>

            {role === "STUDENT" && (
              <fieldset className="space-y-3 rounded-lg border p-3" data-testid="student-fields">
                <legend className="px-1 text-sm font-medium">Student details</legend>
                <div className="grid gap-4 sm:grid-cols-3">
                  <FormField id="user_year" label="Year" error={errors.year?.message}>
                    <NativeSelect id="user_year" aria-invalid={!!errors.year} {...register("year")}>
                      <option value="">Choose…</option>
                      {YEARS.map((y) => <option key={y.value} value={y.value}>{y.label}</option>)}
                    </NativeSelect>
                  </FormField>
                  <FormField id="user_branch" label="Branch" error={errors.branch?.message}>
                    <NativeSelect id="user_branch" aria-invalid={!!errors.branch} {...register("branch")}>
                      <option value="">Choose…</option>
                      {BRANCHES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                    </NativeSelect>
                  </FormField>
                  <FormField id="user_gender" label="Gender" error={errors.gender?.message}>
                    <NativeSelect id="user_gender" aria-invalid={!!errors.gender} {...register("gender")}>
                      <option value="">Choose…</option>
                      {GENDERS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                    </NativeSelect>
                  </FormField>
                </div>
              </fieldset>
            )}

            {editing && existing.data && (
              <Alert data-testid="protected-fields">
                <Lock />
                <AlertTitle>Managed by the system</AlertTitle>
                <AlertDescription className="space-y-2">
                  <div className="flex flex-wrap gap-1">
                    <UserStatusBadges user={existing.data} />
                    <InviteBadge status={existing.data.email_status} />
                  </div>
                  <p className="text-muted-foreground">
                    Password, lock status, first sign-in, invite status and failed sign-in attempts can't be changed here.
                    To turn off someone's access, use Deactivate in the list.
                  </p>
                </AlertDescription>
              </Alert>
            )}
          </fieldset>
        </form>
      )}
    </FormDialog>
  );
}
