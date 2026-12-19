# Edunet Unified LMS — Frontend

React 19 + TypeScript + Vite, Tailwind CSS v4 + shadcn/ui, React Router 7, TanStack Query, Axios, react-hook-form + Zod.

This is the **Day 1 deliverable** from the integration blueprint: app shell, role-based route guards, auth screens (Login, First-Login Reset, Forgot / Reset Password) and the API client.

## Jira tickets covered (frontend only)

| Ticket | What | Files |
|---|---|---|
| ELAM-33 | Login page at `/login`, JWT + role stored in auth context, redirect by role | `pages/auth/LoginPage.tsx`, `auth/AuthContext.tsx`, `auth/storage.ts`, `auth/roles.ts`, `routes/guards.tsx` |
| ELAM-36 | `ForcePasswordChangeModal` at `/change-password`; every other screen blocked until done | `pages/auth/ForcePasswordChangeModal.tsx`, `RequirePasswordChanged` in `routes/guards.tsx`, 403 handling in `api/client.ts` |
| ELAM-38 | `ForgotPasswordPage` at `/forgot-password`, `ResetPasswordPage` at `/reset-password` | `pages/auth/ForgotPasswordPage.tsx`, `pages/auth/ResetPasswordPage.tsx` |
| Navigation | Back control on every screen: "← Edunet website" on `/login`, "← Back to sign in" on forgot/reset, "← Back" on `/verify` and every logged-in screen (previous in-app screen, else the role's dashboard; Back always disabled on the role's dashboard). The password modal keeps "← Back to sign in (log out)" | `components/layout/BackButton.tsx`, `components/layout/AuthLayout.tsx`, `components/layout/AppShell.tsx`, `pages/auth/ForgotPasswordPage.tsx` |

This is frontend code only. `src/mocks/` is a fake API that runs inside the browser so the screens can be tested before the backend (ELAM-32, 35, 37) exists; it is switched off with `VITE_USE_MOCKS=false` and is not part of the backend.

## Run it

```bash
npm install
cp .env.example .env      # VITE_USE_MOCKS=true runs without a backend
npm run dev               # http://localhost:5173
```

With mocks on, these demo accounts work (state resets on reload):

| Email | Password | Role | Notes |
|---|---|---|---|
| admin@edunet.org | Admin@123 | Super Admin | |
| trainer@edunet.org | Temp@123 | Trainer | First login, so you're forced to change the password |
| student@edunet.org | Student@123 | Student | 5 wrong tries lock the account |

To unlock a locked account in mock mode, open `/reset-password?token=demo`.

When the backend is ready, set `VITE_USE_MOCKS=false` and point `VITE_API_BASE_URL` at it. All calls go to `${VITE_API_BASE_URL}/api/...`.

## Folder layout

```
src/
  api/          client.ts (axios + error envelope → ApiError), errorCodes.ts, auth.ts (endpoints)
  auth/         AuthContext (token, user, login/logout), storage, role → home mapping
  routes/       router.tsx (every blueprint route), guards.tsx
  components/
    ui/         shadcn components (button, input, label, card, alert, form-field)
    layout/     AppShell (sidebar + header), AuthLayout, navConfig per role
  pages/        auth/ screens; PlaceholderPage for routes not built yet
  mocks/        MSW handlers for the auth endpoints
  lib/          cn() helper, password policy
```

## How the pieces fit

- **Route guards** (`routes/guards.tsx`): `RequireAuth` → `RequirePasswordChanged` → `RequireRole`. A wrong role goes to `/403`; a temporary password always goes to `/change-password`.
- **Errors**: every failed call rejects with `ApiError { status, code, message, details }`. Screens switch on `code` (see `api/errorCodes.ts`), never on message text.
- **FORCE_PASSWORD_CHANGE / 401**: the axios interceptor raises an event. `AuthProvider` then sets `is_first_login` (the guard redirects) or logs the user out.
- **Adding a screen**: build the component under `pages/<role>/`, add its API calls under `api/`, and replace the matching `<P … />` placeholder in `routes/router.tsx`. Each placeholder shows its feature ID, component name and planned day.
- **More shadcn components**: `npx shadcn@latest add dialog table select …` (`components.json` is already set up).

## Things to confirm with the backend dev (Day 1 contract lock)

1. **Success envelope.** The blueprint defines only the error envelope. The client assumes `{ success: true, data: T }`, and also accepts a raw body.
2. **Login response.** The client assumes `{ token, user: { id, full_name, email, role, is_first_login } }`.
3. **Error code spelling.** §3 and §4 of the blueprint differ: `DUPLICATE_SESSION` vs `DUPLICATE_ATTENDANCE_DATE`, and `INSUFFICIENT_QUESTIONS` vs `INSUFFICIENT_BANK_QUESTIONS`. Both spellings are handled for now.
4. **Codes not named in the blueprint.** Wrong password and deactivated account have no code, so we assumed `AUTH_INVALID_CREDENTIALS` and `AUTH_ACCOUNT_INACTIVE`.
5. **Change-password body.** We send `{ current_password, new_password }`.
6. **Password policy.** Not in the spec. The frontend uses at least 8 characters with uppercase, lowercase and a number, and the backend must match.
7. **Session restore.** The user is cached in localStorage. A `GET /api/auth/me` endpoint would let the app refresh it on reload.
