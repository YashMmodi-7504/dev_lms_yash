import { http, HttpResponse } from "msw";
import type { AuthUser } from "@/types/auth";
import { deactivatedEmails } from "./sharedState";

/**
 * In-browser mock of the auth endpoints so the frontend can run before the
 * backend exists. Enable with VITE_USE_MOCKS=true. State resets on page reload.
 *
 * Demo accounts:
 *   admin@edunet.org    / Admin@123    (Super Admin)
 *   trainer@edunet.org  / Temp@123     (Trainer, first login → forced password change)
 *   student@edunet.org  / Student@123  (Student)
 * Pick the matching "Sign in as" role, or login returns 403 AUTH_ROLE_MISMATCH (assumed code).
 * Reset links: /reset-password?token=demo works (any account); token=expired → RESET_TOKEN_EXPIRED;
 * any other token → RESET_TOKEN_INVALID (both codes assumed).
 * Deactivating Ravi or Priya in the user directory (/admin/users) makes their login return AUTH_ACCOUNT_INACTIVE.
 * Otherwise login data and directory data are separate in mock mode.
 */
interface MockUser extends AuthUser { password: string; failed_attempts: number; is_locked: boolean; is_active: boolean; }

const users: MockUser[] = [
  { id: 1, full_name: "Asha Admin", email: "admin@edunet.org", role: "SUPER_ADMIN", is_first_login: false, password: "Admin@123", failed_attempts: 0, is_locked: false, is_active: true },
  { id: 2, full_name: "Ravi Trainer", email: "trainer@edunet.org", role: "TRAINER", is_first_login: true, password: "Temp@123", failed_attempts: 0, is_locked: false, is_active: true },
  { id: 3, full_name: "Priya Student", email: "student@edunet.org", role: "STUDENT", is_first_login: false, password: "Student@123", failed_attempts: 0, is_locked: false, is_active: true },
];

const publicUser = ({ password: _p, failed_attempts: _f, is_locked: _l, is_active: _a, ...u }: MockUser): AuthUser => u;
const fail = (status: number, error_code: string, message: string, details?: object) =>
  HttpResponse.json({ success: false, error_code, message, details }, { status });
const ok = <T,>(data: T) => HttpResponse.json({ success: true, data });
const userFromAuth = (req: Request) => {
  const id = req.headers.get("Authorization")?.replace("Bearer mock-token-", "");
  return users.find((u) => String(u.id) === id);
};

export const handlers = [
  http.post("*/api/auth/login", async ({ request }) => {
    const { role, email, password } = (await request.json()) as { role?: string; email: string; password: string };
    const user = users.find((u) => u.email.toLowerCase() === email.toLowerCase());
    if (!user) return fail(401, "AUTH_INVALID_CREDENTIALS", "Incorrect email or password.");
    // Also inactive when a Super Admin deactivated it in the user directory (see sharedState.ts).
    if (!user.is_active || deactivatedEmails.has(user.email.toLowerCase())) return fail(403, "AUTH_ACCOUNT_INACTIVE", "This account has been deactivated.");
    if (user.is_locked) return fail(423, "AUTH_ACCOUNT_LOCKED", "Account locked after 5 failed attempts.");
    if (user.password !== password) {
      user.failed_attempts += 1;
      if (user.failed_attempts >= 5) {
        user.is_locked = true;
        return fail(423, "AUTH_ACCOUNT_LOCKED", "Account locked after 5 failed attempts.");
      }
      const left = 5 - user.failed_attempts;
      return fail(401, "AUTH_INVALID_CREDENTIALS", `Incorrect email or password. ${left} attempt${left === 1 ? "" : "s"} left before your account is locked.`, { attempts_left: left });
    }
    user.failed_attempts = 0;
    if (role && role !== user.role) return fail(403, "AUTH_ROLE_MISMATCH", "This account isn't registered as the selected role.");
    return ok({ token: `mock-token-${user.id}`, user: publicUser(user) });
  }),

  http.post("*/api/auth/change-password", async ({ request }) => {
    const user = userFromAuth(request);
    if (!user) return fail(401, "UNAUTHORIZED", "Please sign in again.");
    const { current_password, new_password } = (await request.json()) as { current_password: string; new_password: string };
    if (user.password !== current_password) return fail(400, "INVALID_CURRENT_PASSWORD", "Current password is incorrect.");
    user.password = new_password;
    user.is_first_login = false;
    return ok({ user: publicUser(user) });
  }),

  http.post("*/api/auth/forgot-password", () => ok(null)),

  http.post("*/api/auth/reset-password", async ({ request }) => {
    const { token, new_password } = (await request.json()) as { token: string; new_password: string };
    if (token === "expired") return fail(400, "RESET_TOKEN_EXPIRED", "This reset link has expired.");
    if (token !== "demo") return fail(400, "RESET_TOKEN_INVALID", "This reset link is invalid.");
    // Demo: resets every account so any locked one can be recovered.
    users.forEach((u) => { u.password = new_password; u.is_locked = false; u.failed_attempts = 0; });
    return ok(null);
  }),
];
