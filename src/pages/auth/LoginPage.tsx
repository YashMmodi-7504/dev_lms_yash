import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Lock, UserX } from "lucide-react";
import { useAuth } from "@/auth/useAuth";
import { ROLE_LABEL } from "@/auth/roles";
import { afterLoginPath } from "@/auth/returnTo";
import { ApiError } from "@/api/client";
import { ErrorCode } from "@/api/errorCodes";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { PasswordInput } from "@/components/ui/password-input";
import type { Role } from "@/types/auth";

const ROLE_OPTIONS: Role[] = ["STUDENT", "TRAINER", "SUPER_ADMIN"];
const isRole = (v: string): v is Role => (ROLE_OPTIONS as string[]).includes(v);

const schema = z.object({
  // Starts empty ("Select your role…"); anything but a real role fails with the same message.
  role: z.string().refine((v) => ROLE_OPTIONS.some((r) => r === v), "Select your role"),
  email: z.string().trim().min(1, "Enter your email").email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
});
type FormValues = z.infer<typeof schema>;

type Banner = { kind: "locked" } | { kind: "inactive" } | { kind: "role" } | { kind: "error"; message: string } | null;

/**
 * ELAM-100 · F1 — Login page and role-based redirect.
 * The user picks "Sign in as" (role), and { role, email, password } is sent to POST /api/auth/login.
 * A role that doesn't match the account gets AUTH_ROLE_MISMATCH (assumed code).
 * Stores the JWT and user via AuthContext, then sends each role to its home — using the role the
 * server returns, never the one picked:
 * SUPER_ADMIN → /admin, TRAINER → /trainer, STUDENT → /student (auth/roles.ts) — or back to the page the user
 * had opened, when it's an internal path in their own area (auth/returnTo.ts).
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
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { role: "", email: "", password: "" } });

  const onSubmit = async (values: FormValues) => {
    setBanner(null);
    const { role, email, password } = values;
    if (!isRole(role)) return; // the schema already rejected this
    try {
      const user = await login({ role, email, password });
      // Same target as GuestOnly (which usually gets there first): the opened page if it's in the user's area, else home.
      navigate(afterLoginPath(user, location), { replace: true });
    } catch (e) {
      const err = e as ApiError;
      if (err.code === ErrorCode.AUTH_ACCOUNT_LOCKED || err.status === 423) setBanner({ kind: "locked" });
      else if (err.code === ErrorCode.AUTH_ACCOUNT_INACTIVE) setBanner({ kind: "inactive" });
      else if (err.code === ErrorCode.AUTH_ROLE_MISMATCH) setBanner({ kind: "role" });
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
        {banner?.kind === "role" && (
          <Alert variant="destructive">
            <UserX />
            <AlertTitle>Wrong role selected</AlertTitle>
            <AlertDescription>This account isn't registered as the role you picked. Choose the right role and try again.</AlertDescription>
          </Alert>
        )}
        {banner?.kind === "error" && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription>{banner.message}</AlertDescription>
          </Alert>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <FormField id="role" label="Sign in as" error={errors.role?.message}>
            <NativeSelect id="role" autoFocus aria-invalid={!!errors.role} {...register("role")}>
              <option value="">Select your role…</option>
              {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </NativeSelect>
          </FormField>
          <FormField id="email" label="Email" error={errors.email?.message}>
            <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register("email")} />
          </FormField>
          <FormField id="password" label="Password" error={errors.password?.message}>
            <PasswordInput id="password" autoComplete="current-password" aria-invalid={!!errors.password} {...register("password")} />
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
