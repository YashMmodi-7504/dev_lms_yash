import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Lock } from "lucide-react";
import { useAuth } from "@/auth/useAuth";
import { ROLE_HOME } from "@/auth/roles";
import { ApiError } from "@/api/client";
import { ErrorCode } from "@/api/errorCodes";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

const schema = z.object({
  email: z.string().trim().min(1, "Enter your email").email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
});
type FormValues = z.infer<typeof schema>;

type Banner = { kind: "locked" } | { kind: "inactive" } | { kind: "error"; message: string } | null;

/**
 * ELAM-33 · F1 — Login page and role-based redirect.
 * Stores the JWT and user (incl. role) via AuthContext, then sends each role to its home:
 * SUPER_ADMIN → /admin, TRAINER → /trainer, STUDENT → /student (auth/roles.ts).
 * Also shows the lockout banner for 423 AUTH_ACCOUNT_LOCKED (ELAM-6).
 */
export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [banner, setBanner] = useState<Banner>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: FormValues) => {
    setBanner(null);
    try {
      const user = await login(values);
      if (user.is_first_login) return navigate("/change-password", { replace: true });
      const from = (location.state as { from?: { pathname: string } } | null)?.from?.pathname;
      const home = ROLE_HOME[user.role];
      navigate(from && from.startsWith(home) ? from : home, { replace: true });
    } catch (e) {
      const err = e as ApiError;
      if (err.code === ErrorCode.AUTH_ACCOUNT_LOCKED || err.status === 423) setBanner({ kind: "locked" });
      else if (err.code === ErrorCode.AUTH_ACCOUNT_INACTIVE) setBanner({ kind: "inactive" });
      else setBanner({ kind: "error", message: err.message });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sign in</CardTitle>
        <CardDescription>Use the email and password sent to you by Edunet.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {banner?.kind === "locked" && (
          <Alert variant="destructive">
            <Lock />
            <AlertTitle>Account locked</AlertTitle>
            <AlertDescription>
              Too many wrong passwords (5 attempts). <Link to="/forgot-password" className="font-medium underline">Reset your password</Link> to unlock it.
            </AlertDescription>
          </Alert>
        )}
        {banner?.kind === "inactive" && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>Account deactivated</AlertTitle>
            <AlertDescription>Contact your Edunet administrator to get access back.</AlertDescription>
          </Alert>
        )}
        {banner?.kind === "error" && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription>{banner.message}</AlertDescription>
          </Alert>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <FormField id="email" label="Email" error={errors.email?.message}>
            <Input id="email" type="email" autoComplete="email" autoFocus aria-invalid={!!errors.email} {...register("email")} />
          </FormField>
          <FormField id="password" label="Password" error={errors.password?.message}>
            <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} {...register("password")} />
          </FormField>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Signing in…" : "Sign in"}
          </Button>
        </form>
        <div className="text-center text-sm">
          <Link to="/forgot-password" className="text-primary hover:underline">Forgot password?</Link>
        </div>
      </CardContent>
    </Card>
  );
}
