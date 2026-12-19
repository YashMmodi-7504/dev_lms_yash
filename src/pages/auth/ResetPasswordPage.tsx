import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { authApi } from "@/api/auth";
import { ApiError } from "@/api/client";
import { newPasswordSchema, PASSWORD_HINT } from "@/lib/passwordPolicy";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

const schema = z
  .object({ new_password: newPasswordSchema, confirm_password: z.string() })
  .refine((v) => v.new_password === v.confirm_password, { path: ["confirm_password"], message: "Passwords don't match" });
type FormValues = z.infer<typeof schema>;

/** ELAM-38 · F1b — Reset password from the emailed link: /reset-password?token=… */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  if (!token) {
    return (
      <Card>
        <CardContent className="space-y-4 pt-6">
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>Invalid link</AlertTitle>
            <AlertDescription>This reset link is missing its token. Request a new one.</AlertDescription>
          </Alert>
          <Button asChild className="w-full"><Link to="/forgot-password">Request a new link</Link></Button>
        </CardContent>
      </Card>
    );
  }

  const onSubmit = async ({ new_password }: FormValues) => {
    setServerError(null);
    try {
      await authApi.resetPassword({ token, new_password });
      setDone(true);
    } catch (e) {
      setServerError((e as ApiError).message);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Set a new password</CardTitle>
        <CardDescription>Your account will be unlocked once the password is saved.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {done ? (
          <>
            <Alert variant="success">
              <CheckCircle2 />
              <AlertTitle>Password updated</AlertTitle>
              <AlertDescription>You can now sign in with your new password.</AlertDescription>
            </Alert>
            <Button asChild className="w-full"><Link to="/login">Go to sign in</Link></Button>
          </>
        ) : (
          <>
            {serverError && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>
                  {serverError} <Link to="/forgot-password" className="font-medium underline">Request a new link</Link>
                </AlertDescription>
              </Alert>
            )}
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <FormField id="new_password" label="New password" error={errors.new_password?.message} hint={PASSWORD_HINT}>
                <Input id="new_password" type="password" autoComplete="new-password" autoFocus aria-invalid={!!errors.new_password} {...register("new_password")} />
              </FormField>
              <FormField id="confirm_password" label="Confirm new password" error={errors.confirm_password?.message}>
                <Input id="confirm_password" type="password" autoComplete="new-password" aria-invalid={!!errors.confirm_password} {...register("confirm_password")} />
              </FormField>
              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? "Saving…" : "Save password"}
              </Button>
            </form>
          </>
        )}
      </CardContent>
    </Card>
  );
}
