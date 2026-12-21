import { useState } from "react";
import { Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, MailCheck } from "lucide-react";
import { authApi } from "@/api/auth";
import { ApiError } from "@/api/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

const schema = z.object({ email: z.string().trim().min(1, "Enter your email").email("Enter a valid email") });
type FormValues = z.infer<typeof schema>;

/** ELAM-102 · F1b — Forgot password: request a reset link. Same message whether or not the email exists. */
export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: FormValues) => {
    setServerError(null);
    try {
      await authApi.forgotPassword(values);
      setSent(true);
    } catch (e) {
      const err = e as ApiError;
      // Only surface network/server failures; never reveal whether an account exists.
      if (err.status === 0 || err.status >= 500) setServerError(err.message);
      else setSent(true);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Forgot password</CardTitle>
        <CardDescription>We'll email you a link to set a new password. This also unlocks a locked account.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {sent ? (
          <Alert variant="success">
            <MailCheck />
            <AlertTitle>Check your email</AlertTitle>
            <AlertDescription>If an account exists for that email, a reset link is on its way. The link expires after a short time.</AlertDescription>
          </Alert>
        ) : (
          <>
            {serverError && <Alert variant="destructive"><AlertCircle /><AlertDescription>{serverError}</AlertDescription></Alert>}
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <FormField id="email" label="Email" error={errors.email?.message}>
                <Input id="email" type="email" autoComplete="email" autoFocus aria-invalid={!!errors.email} {...register("email")} />
              </FormField>
              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? "Sending…" : "Send reset link"}
              </Button>
            </form>
          </>
        )}
        <div className="text-center text-sm">
          <Link to="/login" className="text-primary hover:underline">← Back to sign in</Link>
        </div>
      </CardContent>
    </Card>
  );
}
