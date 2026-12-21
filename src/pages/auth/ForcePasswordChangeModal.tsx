import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { authApi } from "@/api/auth";
import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/useAuth";
import { ROLE_HOME } from "@/auth/roles";
import { newPasswordSchema, PASSWORD_HINT } from "@/lib/passwordPolicy";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";

const schema = z
  .object({
    current_password: z.string().min(1, "Enter your current password"),
    new_password: newPasswordSchema,
    confirm_password: z.string(),
  })
  .refine((v) => v.new_password === v.confirm_password, { path: ["confirm_password"], message: "Passwords don't match" })
  .refine((v) => v.new_password !== v.current_password, { path: ["new_password"], message: "Choose a password different from the current one" });
type FormValues = z.infer<typeof schema>;

/**
 * ELAM-101 · F8 — Forced first-login password change.
 * The temporary/current password field is kept on purpose: it's safer (a stolen session alone can't
 * change the password) and the backend contract is still open (ELAM-94).
 * Rendered as a modal over a blocked screen at /change-password.
 * RequirePasswordChanged (routes/guards.tsx) sends every other route here while
 * user.is_first_login is true, and the API client does the same on 403 FORCE_PASSWORD_CHANGE.
 * There is no close button: the only ways out are saving a new password or logging out.
 */
export function ForcePasswordChangeModal() {
  const { user, markPasswordChanged, logout } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const forced = !!user?.is_first_login;
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = async ({ current_password, new_password }: FormValues) => {
    setServerError(null);
    try {
      const res = await authApi.changePassword({ current_password, new_password });
      markPasswordChanged(res?.user);
      toast.success("Password changed");
      navigate(user ? ROLE_HOME[user.role] : "/", { replace: true });
    } catch (e) {
      setServerError((e as ApiError).message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="force-pw-title" className="w-full max-w-md">
        <Card className="shadow-xl">
          <CardHeader>
            <CardTitle id="force-pw-title" className="flex items-center gap-2"><KeyRound className="size-5" /> {forced ? "Set your password" : "Change password"}</CardTitle>
            <CardDescription>
              {forced
                ? "You're signing in with a temporary password. Choose a new one to continue."
                : "Enter your current password and a new one."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {serverError && (
              <Alert variant="destructive"><AlertCircle /><AlertDescription>{serverError}</AlertDescription></Alert>
            )}
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <FormField id="current_password" label={forced ? "Temporary password" : "Current password"} error={errors.current_password?.message}>
                <PasswordInput id="current_password" autoComplete="current-password" autoFocus aria-invalid={!!errors.current_password} {...register("current_password")} />
              </FormField>
              <FormField id="new_password" label="New password" error={errors.new_password?.message} hint={PASSWORD_HINT}>
                <PasswordInput id="new_password" autoComplete="new-password" aria-invalid={!!errors.new_password} {...register("new_password")} />
              </FormField>
              <FormField id="confirm_password" label="Confirm new password" error={errors.confirm_password?.message}>
                <PasswordInput id="confirm_password" autoComplete="new-password" aria-invalid={!!errors.confirm_password} {...register("confirm_password")} />
              </FormField>
              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? "Saving…" : "Save and continue"}
              </Button>
            </form>
            {forced && (
              <div className="text-center">
                <Button variant="link" size="sm" onClick={logout}>← Back to sign in (log out)</Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
