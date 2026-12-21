import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { authApi } from "@/api/auth";
import { ApiError } from "@/api/client";
import { ErrorCode } from "@/api/errorCodes";
import { newPasswordSchema, PASSWORD_HINT } from "@/lib/passwordPolicy";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";

const schema = z
  .object({ new_password: newPasswordSchema, confirm_password: z.string() })
  .refine((v) => v.new_password === v.confirm_password, { path: ["confirm_password"], message: "Passwords don't match" });
type FormValues = z.infer<typeof schema>;

/** Bad links get their own screen; the form is no use with them. Codes are assumed — confirm (ELAM-103). */
const LINK_PROBLEMS: Record<string, { title: string; message: string }> = {
  [ErrorCode.RESET_TOKEN_INVALID]: { title: "Invalid link", message: "This reset link isn't valid. It may have been used already, or copied wrongly from the email." },
  [ErrorCode.RESET_TOKEN_EXPIRED]: { title: "Link expired", message: "Reset links only work for a limited time, and this one has expired." },
};

function LinkProblem({ title, message }: { title: string; message: string }) {
  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>{title}</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
        <Button asChild className="w-full"><Link to="/forgot-password">Request a new link</Link></Button>
      </CardContent>
    </Card>
  );
}

/**
 * ELAM-103 · F1b — Reset password from the emailed link: /reset-password?token=…
 * Invalid and expired links get separate messages; any other error shows the server's message.
 */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [linkProblem, setLinkProblem] = useState<{ title: string; message: string } | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  if (!token) return <LinkProblem title="Invalid link" message="This reset link is incomplete. It may have been copied wrongly from the email." />;
  if (linkProblem) return <LinkProblem {...linkProblem} />;

  const onSubmit = async ({ new_password }: FormValues) => {
    setServerError(null);
    try {
      await authApi.resetPassword({ token, new_password });
      setDone(true);
    } catch (e) {
      const err = e as ApiError;
      const problem = err.code ? LINK_PROBLEMS[err.code] : undefined;
      if (problem) setLinkProblem(problem);
      else setServerError(err.message);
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
                <PasswordInput id="new_password" autoComplete="new-password" autoFocus aria-invalid={!!errors.new_password} {...register("new_password")} />
              </FormField>
              <FormField id="confirm_password" label="Confirm new password" error={errors.confirm_password?.message}>
                <PasswordInput id="confirm_password" autoComplete="new-password" aria-invalid={!!errors.confirm_password} {...register("confirm_password")} />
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
