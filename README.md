# Edunet Unified LMS — Frontend

The web frontend of the Edunet Unified LMS, a learning management system for Edunet Foundation's skills programs. It serves three roles: **Super Admin** (runs programs, institutions, courses and batches), **Trainer** (teaches batches) and **Student** (learns and takes tests). This repository is the frontend only. The backend API is a separate project. Until it is ready, the app runs against an in-browser fake API (mock mode).

## Tech stack

| Area | Library | Version (`package.json`) |
|---|---|---|
| UI | React | ^19.3.1 |
| Language | TypeScript (strict) | ^5.9.3 |
| Build / dev server | Vite | ^6.4.6 |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`) | ^4.3.5 |
| Components | shadcn/ui-style components in `src/components/ui` (Radix Slot and Label, class-variance-authority, tailwind-merge) | — |
| Dialogs and phone menu | Radix Dialog (`@radix-ui/react-dialog`) | ^1.3.6 |
| Routing | React Router (`react-router-dom`) | ^7.18.7 |
| Server data | TanStack Query | ^5.108.7 |
| HTTP | Axios | ^1.22.0 |
| Forms and validation | react-hook-form + zod (`@hookform/resolvers`) | ^7.93.0 / ^3.25.76 |
| Toasts | sonner | ^2.0.8 |
| Icons | lucide-react | ^1.92.0 |
| Fake API | MSW (Mock Service Worker) | ^2.15.0 |

## Getting started

**Prerequisites:** Node.js and npm. `package.json` doesn't pin a Node version. Use Node 20 or newer, which Vite 6 supports.

```bash
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
npm run dev                 # http://localhost:5173
```

Other commands:

| Command | What it does |
|---|---|
| `npm run build` | Type-checks the project, then builds to `dist/` |
| `npm run preview` | Serves the built `dist/` locally |
| `npm run typecheck` | Type-checks every project (`tsc -b`) |
| `npx tsc -p tsconfig.app.json --noEmit` | Type-checks only the app code in `src/`. The root `tsconfig.json` has no files of its own, so a bare `npx tsc` checks nothing. |

## Environment variables

Copy `.env.example` to `.env`. Never commit `.env`.

| Variable | Example | Meaning |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:4000` | Backend address. The client adds `/api`, so calls go to `http://localhost:4000/api/...`. |
| `VITE_USE_MOCKS` | `true` | `true` runs the whole app against the in-browser fake API in `src/mocks/`, so no backend is needed. Any other value sends requests to `VITE_API_BASE_URL`. |

If the fake API fails to start, the app logs the error to the console and still renders.

## Mock mode and demo data

With `VITE_USE_MOCKS=true`, MSW answers every API call inside the browser. **All data lives in memory and resets when you reload the page.**

### Demo accounts

Choose the matching role in **Sign in as**. With the right password but the wrong role, the sign-in fails with "Wrong role selected".

| Role | Email | Password | Notes |
|---|---|---|---|
| Super Admin | `admin@edunet.org` | `Admin@123` | Opens `/admin`. Only this account can use the admin screens. |
| Trainer | `trainer@edunet.org` | `Temp@123` | First login: you must change the password at `/change-password` before anything else. |
| Student | `student@edunet.org` | `Student@123` | Opens `/student`. |

Five wrong passwords in a row lock an account until reload.

### Reset-link test tokens

Open `/reset-password?token=<token>`:

| Token | Result |
|---|---|
| `demo` | Works. The mock sets the new password on every demo account (until reload), so you can sign in with it as any role. |
| `expired` | "Link expired", with a "Request a new link" button |
| anything else, or no token | "Invalid link", with a "Request a new link" button |

### Seed data for the Super Admin lifecycle cases

Defined in `src/mocks/adminHandlers.ts`.

| Record | What to try | What happens |
|---|---|---|
| Program **Skills4Future — Foundation Course** | Delete or archive | Both blocked: it has active batches |
| Program **Skills4Future — Advanced Course** | Delete | Allowed (no batches) |
| Program **AICTE Green Skills 2025** | Delete | Refused: closed batches only, so the dialog offers **Archive instead** |
| Program **Digital Literacy Drive 2025** | Delete | Refused: the dialog shows the server's message about 2 linked announcements and 1 pending admin request |
| Program **Faculty Development Program 2024** | Edit / Reactivate | Archived: Edit is disabled with a reason; Reactivate is offered |
| Institution **GECN-MH-014** | Delete or archive | Both blocked: active batch |
| Institution **PSG** | Delete / Archive | Delete refused (archive instead); archive allowed |
| Institution **ITI-PUSA** | Delete | Allowed |
| Institution **GPP-MH-031** (archived) | Add a new institution with code `GPP-MH-031` (any letter case) | Offers to reactivate the archived institution instead |
| Institution **KITK-MH-009** | Archive | Blocked: certificate PDFs are still being generated |
| Course **Skills4Future Foundation Course** | Delete the course; delete module "Green skills basics" | Course delete blocked (batches use it); that module can't be deleted (students have started it) |
| Course **AI Ethics Primer** | Publish | Disabled: it has no modules |
| Batch **S4F-2026-002** | Delete | Allowed (0 students) |
| Batches **S4F-2026-001**, **AICTE-2025-004**, **S4F-2025-007**, **FDP-2024-001** | Delete | Refused: they have students and records |
| Batch **FDP-2024-001** | Edit | Its current picks show as "(archived)" program and institution, "(unpublished)" course and "(inactive)" trainer, and it still saves |

Trainers: Ravi Trainer and Meera Iyer (active), Arjun Patel (inactive).

## Jira ticket status

All rows: frontend built against the mock API. They still need checking against the real backend.

| Ticket | Subtasks | What's built | Main files | Status |
|---|---|---|---|---|
| **Epic 1 (ELAM-1)** | | | | |
| ELAM-99 T2 Authentication UI | ELAM-100 Login (role selection) | "Sign in as" role picker; email and password with show/hide; error banners for wrong password, lockout, inactive account and wrong role; redirect by role | `src/pages/auth/LoginPage.tsx`, `src/components/ui/password-input.tsx` | Frontend done (mock API) |
| | ELAM-101 First-login password change | Forced change before any other screen; current password, new password, confirm; "Password changed" toast | `src/pages/auth/ForcePasswordChangeModal.tsx`, `src/lib/passwordPolicy.ts` | Frontend done (mock API) |
| | ELAM-102 Forgot password | Email form; the same confirmation is shown whether or not the account exists | `src/pages/auth/ForgotPasswordPage.tsx` | Frontend done (mock API) |
| | ELAM-103 Reset password | New password form; separate "Invalid link" and "Link expired" messages, each with "Request a new link" | `src/pages/auth/ResetPasswordPage.tsx` | Frontend done (mock API) |
| ELAM-104 Public home page | — | Public page at `/`: Login button, about link (opens edunetfoundation.org in a new tab), "What you can do here", who it's for, footer. Logged-in users see "Go to my dashboard". | `src/pages/public/HomePage.tsx` | Frontend done (mock API) |
| **Epic 2 (ELAM-2)** | | | | |
| ELAM-91 Programs | ELAM-109–112 | List with status filter, create and edit (eligibility, pass and attendance rules, project mode, certificate template), archive, reactivate, delete | `src/pages/admin/programs/` | Frontend done (mock API) |
| ELAM-10 Institutions | ELAM-41, 42, 116, 117 | List, create and edit, archive, reactivate, delete; reactivate offer for an archived code | `src/pages/admin/institutions/` | Frontend done (mock API) |
| ELAM-12 Courses | ELAM-45, 46, 127–130 | Course list, course builder, PDF or video-link modules, reorder, publish, delete with guards | `src/pages/admin/courses/` | Frontend done (mock API) |
| ELAM-14 Batches | ELAM-49, 50, 134, 135 | Batch list with search, status and program filters, create and edit (archived/unpublished/inactive picks excluded for new choices), detail page, delete with guards | `src/pages/admin/batches/` | Frontend done (mock API) |

**Renumbering note:** the Jira tickets were renumbered on 21 Dec 2026. Old ELAM-33 → ELAM-100, ELAM-36 → ELAM-101, ELAM-38 → ELAM-102 (forgot) and ELAM-103 (reset). Numbers ELAM-40 to ELAM-50 now belong to different (backend) subtasks, so don't read old references to them as these screens.

## Routes

From `src/routes/router.tsx`. Unbuilt screens show a friendly "Coming soon" card.

| Route | Who | State |
|---|---|---|
| `/` | Everyone | Built (public home page) |
| `/login`, `/forgot-password` | Logged out (logged-in users go to their dashboard) | Built |
| `/reset-password` | Everyone | Built |
| `/verify/:certificateUid` | Everyone | Coming soon |
| `/change-password` | Logged in | Built |
| `/admin` | Super Admin | Coming soon (overview) |
| `/admin/programs` | Super Admin | Built |
| `/admin/institutions` | Super Admin | Built |
| `/admin/courses`, `/admin/courses/:id` | Super Admin | Built |
| `/admin/batches`, `/admin/batches/:id` | Super Admin | Built (student CSV import not included) |
| `/admin/users`, `/admin/reports` | Super Admin | Coming soon |
| `/trainer` and `/trainer/batches/:id/attendance`, `/questions`, `/tests`, `/project`, `/projects`, plus `/trainer/tests/:id/results` | Trainer | Coming soon |
| `/student` and `/student/batches/:id/learn`, `/project`, plus `/student/tests/:id/take` | Student | Coming soon |
| `/403` | Everyone | Built (no access) |
| any other path | Everyone | Built (page not found) |

## Project structure

```
src/
├── api/          HTTP client, ApiError, error codes, auth and admin API hooks
├── auth/         Auth context, token storage, role → dashboard helpers
├── components/
│   ├── admin/    Shared admin pieces: confirm dialog, form dialog, row actions, status badge and filter
│   ├── layout/   App shell, auth layout, Back button, phone menu, page header, nav config
│   └── ui/       shadcn-style building blocks (button, input, password input, dialog, table, …)
├── lib/          Lifecycle error explanations, password policy, option lists, helpers
├── mocks/        MSW fake API: auth (handlers.ts) and Super Admin (adminHandlers.ts)
├── pages/
│   ├── admin/    Programs, institutions, courses, batches
│   ├── auth/     Login, change, forgot and reset password
│   ├── public/   Home page
│   └── …         403, 404, "Coming soon" placeholder, shared error-page actions
├── routes/       Router and route guards
└── types/        API, auth and admin types
```

## How things work

**Auth flow and route guards** (`src/routes/guards.tsx`)
- Login sends `{ role, email, password }`. The token and user are kept in `localStorage`.
- `RequireAuth` sends logged-out users to `/login`.
- `RequirePasswordChanged` sends users with a temporary password to `/change-password`.
- `RequireRole` sends the wrong role to `/403`.
- `GuestOnly` sends logged-in users away from login and forgot password, to their dashboard (or `/change-password` if they still need it).
- A 401 from the API logs the user out. A `FORCE_PASSWORD_CHANGE` error sends them to change the password.

**API client** (`src/api/client.ts`)
- One Axios instance with base URL `VITE_API_BASE_URL` + `/api` that adds `Authorization: Bearer <token>`.
- Successful responses are unwrapped from `{ success: true, data }`. A raw body is accepted too.
- Every failure becomes an `ApiError { status, code, message, details }`. Screens switch on `code` (from `src/api/errorCodes.ts`), never on the message text. No connection gives code `NETWORK_ERROR`.
- Server data uses TanStack Query (`src/api/admin.ts`). Saves refresh the affected lists.

**Back button** (`src/components/layout/BackButton.tsx`)
- Every screen has one Back control. It goes back one screen inside the app; when there's no earlier in-app screen (opened from a link or an email), it goes to a sensible fallback instead.
- It is always disabled on the role's own dashboard (`/admin`, `/trainer`, `/student`).
- On the login page it reads **Home** and goes to `/`.
- The 403 and 404 pages also have Back, plus a main button to your dashboard (logged in) or the home page.

**Phone menu** (`src/components/layout/MobileNav.tsx`)
- Below the `md` breakpoint the sidebar is replaced by a menu button (`aria-label="Open menu"`, `aria-expanded`). It opens a sheet from the left with the same links.
- The sheet closes when you pick a link, press Escape, tap outside, use its Close button, or the route changes.
- On narrow phones Log out is an icon with `aria-label="Log out"`.
- Layouts are built for 375px wide screens first.

**Lifecycle confirm dialogs** (`src/components/admin/ConfirmActionDialog.tsx`, `src/lib/lifecycle.ts`)
- Archive, reactivate and delete always ask for confirmation first.
- If the server refuses, the dialog explains why in plain words: active batches, certificates still generating, course in use, module started by students, batch has students, or linked records (where the server's message is shown).
- If the server says delete isn't possible but archiving is (`ENTITY_HAS_CLOSED_BATCHES_ARCHIVE_ONLY`), an **Archive instead** button appears.
- Archived records can't be edited until reactivated.

## Backend contract: assumptions to confirm

The tickets don't name everything below, so the frontend assumes it. **Assumed** means it isn't named in any ticket.

**Envelopes and auth**
1. Success envelope `{ success: true, data }` and error envelope `{ success: false, error_code, message, details }`.
2. `POST /api/auth/login` takes `{ role, email, password }` and returns `{ token, user: { id, full_name, email, role, is_first_login } }`. The `role` field is needed for ELAM-100.
   - Is `role` always required?
   - Should a wrong role count towards the 5-attempt lockout? The mock doesn't count it.
3. `POST /api/auth/change-password` takes `{ current_password, new_password }` and returns `{ user }`. The form still asks for the current password until ELAM-94 settles the contract.
4. `POST /api/auth/forgot-password` takes `{ email }`. `POST /api/auth/reset-password` takes `{ token, new_password }`.
5. **Password policy (assumed):** at least 8 characters, with uppercase, lowercase and a number (`src/lib/passwordPolicy.ts`). The backend must use the same rule.
6. Session restore: the user is cached in `localStorage`. A `GET /api/auth/me` would let the app refresh it.

**Endpoints (Super Admin only)**

| Area | Endpoints | Assumed parts |
|---|---|---|
| Programs | `GET/POST /api/programs`, `PUT/DELETE /api/programs/:id`, `PATCH /api/programs/:id/archive`, `PATCH /api/programs/:id/reactivate` | **List endpoint** |
| Institutions | Same shape under `/api/institutions` | **List endpoint** |
| Courses | `GET/POST /api/courses`, `GET /api/courses/:id`, `PATCH /api/courses/:id/publish` | **List**, **`PUT /api/courses/:id`**, **`DELETE /api/courses/:id`** |
| Modules | `POST /api/courses/:id/modules` (multipart: `title`, `material_type`, `file` or `material_url`) | **`PUT` and `DELETE /api/courses/:id/modules/:moduleId`**, **reorder `PATCH /api/courses/:id/modules/order` with `{ module_ids }`** |
| Batches | `GET/POST /api/batches`, `GET/PUT/DELETE /api/batches/:id` | **List endpoint** |
| Trainers | — | **`GET /api/users?role=TRAINER`** returning `{ id, full_name, email, is_active }` |

**Fields and limits**
- **PDF upload limit: 25 MB** (assumed, `src/pages/admin/courses/ModuleForm.tsx`). Video links must start with `https://`.
- **`trainer_messaging_enabled`** on programs (assumed field). New programs send `true` by default.
- **Certificate template IDs** `cert-standard`, `cert-merit` and `cert-cobranded` are placeholders (`src/lib/catalog.ts`).
- Lifecycle `details`: the UI reads `details.count` and `details.batches`, given as strings or as `{ code | batch_code, status }` objects.

**Error codes** (`src/api/errorCodes.ts`). Names marked "assumed" there need confirming:
- Auth: `AUTH_INVALID_CREDENTIALS`, `AUTH_ACCOUNT_INACTIVE`, `AUTH_ROLE_MISMATCH` (403), `RESET_TOKEN_INVALID` and `RESET_TOKEN_EXPIRED` (are they separate?). From the blueprint: `AUTH_ACCOUNT_LOCKED` (423) and `FORCE_PASSWORD_CHANGE` (403).
- Lifecycle: `CERTIFICATE_GENERATION_IN_PROGRESS`, `INSTITUTION_CODE_ARCHIVED` (with `details.institution_id`), `ENTITY_ARCHIVED`, `ENTITY_HAS_LINKED_RECORDS` (linked announcements or pending admin requests; does it also apply to institutions?). From the tickets: `ENTITY_HAS_ACTIVE_BATCHES`, `ENTITY_HAS_CLOSED_BATCHES_ARCHIVE_ONLY`, `ENTITY_ARCHIVED_FOR_NEW_BATCH`.
- Courses and batches: `COURSE_IN_USE`, `MODULE_HAS_PROGRESS`, `BATCH_HAS_RECORDS`.
- Spelling differences in the blueprint, both handled for now: `DUPLICATE_SESSION` vs `DUPLICATE_ATTENDANCE_DATE`, and `INSUFFICIENT_QUESTIONS` vs `INSUFFICIENT_BANK_QUESTIONS`.

For any other error code, the screen shows the server's `message`.

## Not in scope right now

- **Student CSV import** for batches: no ticket at the moment.
- **User directory and resend invite** (`/admin/users`): no ticket at the moment.
- **Trainer and Student screens**: later epics. Their routes exist and show "Coming soon".

## Team

| Role | Name |
|---|---|
| Frontend | Yash Modi |
| Backend | Rishivarun Nedunoori |
| TPM | Uruj Shaikh |
