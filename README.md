# Edunet Unified LMS — Frontend

The web frontend of the Edunet Unified LMS, a learning management system for Edunet Foundation's skills programs. It serves three roles: **Super Admin** (runs programs, institutions, courses and batches), **Trainer** (teaches batches) and **Student** (learns and takes tests). This repository is the frontend only. The backend API is a separate project. Until it is ready, the app runs against an in-browser fake API (mock mode).

> **For the backend developer**
> - Start with **[`docs/API_CONTRACT.md`](docs/API_CONTRACT.md)**: every endpoint, request body, response shape and error code the frontend expects, plus open questions.
> - Run the app with `VITE_USE_MOCKS=true` (set it in your `.env`; `.env.example` ships with `false`) to see every expected behaviour; see [Mock mode and demo data](#mock-mode-and-demo-data).
> - The mock handlers in `src/mocks/` (`handlers.ts` for auth, `adminHandlers.ts` for Super Admin, `certificatesHandlers.ts` for certification, …) are a working reference for each endpoint's rules.
> - To point the app at the real backend, set `VITE_USE_MOCKS=false` and `VITE_API_BASE_URL` (e.g. `http://localhost:4000`, without `/api`) in `.env.local`, then restart `npm run dev`. For a backend that doesn't allow `localhost` (CORS), use the dev proxy instead: see [Local development](docs/DEPLOYMENT.md#8-local-development-three-ways-to-run).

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

**Prerequisites:** Node.js 20–24 and npm (`package.json` → `"engines": { "node": ">=20 <25" }`; development uses Node 24).

```bash
npm ci                      # installs exactly what package-lock.json lists
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
# for demo data without a backend, set VITE_USE_MOCKS=true in .env
npm run dev                 # http://localhost:5173
```

Other commands:

| Command | What it does |
|---|---|
| `npm run build` | Checks import letter case (`npm run check:case`), type-checks, then builds to `dist/`. Any error fails the build (also on Vercel) |
| `npm run check:case` | Fails if an import's letter case doesn't match the file on disk (Windows ignores case; Vercel's Linux build doesn't) |
| `npm run preview` | Serves the built `dist/` locally |
| `npm run typecheck` | Type-checks every project (`tsc -b`) |
| `npx tsc -p tsconfig.app.json --noEmit` | Type-checks only the app code in `src/`. The root `tsconfig.json` has no files of its own, so a bare `npx tsc` checks nothing. |

## Browser tests

Playwright scripts that drive the app against the mock API live in [`tests/e2e/`](tests/e2e/README.md). Start the dev server in mock mode (the exact command is in that README), then run `npm run test:e2e`.

## Environment variables

Copy `.env.example` to `.env`. Never commit `.env`.

| Variable | Example | Meaning |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:4000` or `https://api.example.com` | Backend address **without `/api`**: the client adds it, so calls go to `…/api/...` (a value ending in `/api` still works). Required when mocks are off — otherwise the app shows "API URL not configured" (except in the dev server with `VITE_DEV_PROXY_TARGET`). |
| `VITE_USE_MOCKS` | `true` | `true` runs the whole app against the in-browser fake API in `src/mocks/` (no backend needed) and shows a small "Demo mode — sample data" badge (not on `/verify`). Any other value sends requests to `VITE_API_BASE_URL`. |
| `VITE_PUBLIC_APP_URL` | `https://your-app.vercel.app` | Optional. This frontend's public address, for certificate QR codes / verify links. Defaults to the address the app is opened on. |
| `VITE_DEV_PROXY_TARGET` | `https://dev-lms-edunet-rishi-2.onrender.com` | **Local dev server only.** `npm run dev` forwards `/api` to this backend (no CORS needed); leave `VITE_API_BASE_URL` empty. Ignored by builds and Vercel. Three local modes (mock / proxy / direct): [`docs/DEPLOYMENT.md` §8](docs/DEPLOYMENT.md#8-local-development-three-ways-to-run). |

The first three are read only in `src/config/env.ts` (`VITE_DEV_PROXY_TARGET` only in `vite.config.ts`). Vite bakes them in at build time: restart `npm run dev` or rebuild after a change. If the fake API fails to start, the app logs the error to the console and still renders.

## Deploy (Vercel)

The repo is ready for Vercel: connect it in the Vercel dashboard (**Import → Framework Vite → Root `.`**), set the
environment variables for Production and Preview, and deploy. `vercel.json` holds the build settings, the catch-all
rewrite (deep links such as `/verify/<id>` and page refreshes work), cache headers and security headers.

- **Demo mode:** `VITE_USE_MOCKS=true`, no API URL needed.
- **Real backend:** `VITE_USE_MOCKS=false` + `VITE_API_BASE_URL=https://api.<backend-domain>` (no `/api`; + `VITE_PUBLIC_APP_URL`), then **redeploy** — env vars are baked in at build time.
- The backend must allow CORS from the Vercel domains and expose `Content-Disposition`.

Full steps, the env var table, backend requirements, the optional `/api` proxy and a post-deploy checklist:
**[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)**.

## Mock mode and demo data

With `VITE_USE_MOCKS=true`, MSW answers every API call inside the browser. **Most data lives in memory and resets when you reload the page.** Tests and attempts, projects, and batch closures are kept in `sessionStorage` for the tab (see the sections below), so a reload keeps them.

A small **"Demo mode — sample data"** label shows in demo mode. On phones it sits below the page content; on wider screens it is a small pill at the bottom left. Its × hides it for the rest of the tab session (`sessionStorage` `edunet.demoBadgeDismissed`). It isn't shown on `/verify`.

### Demo testing fixes (`v0.8.2-demo-fixes`)

| Change | What to try |
|---|---|
| **S4F-2026-001 is a current batch**: 12 Oct 2026 – 30 Apr 2027 (was 12 Jan – 30 Apr 2026). Its sessions, tests and project deadline moved with it | Batches page; trainer attendance (8 weekly sessions, 13 Oct – 1 Dec 2026) |
| **Closing a batch reaches everyone.** The close is kept in one shared place and in `sessionStorage` (`edunet.mock.batches.v1`), so the admin, the trainer and the student all see Closed, also after a reload. Clear it with `sessionStorage.removeItem("edunet.mock.batches.v1")` | Close S4F-2026-001 as admin → sign in as Priya: the card says Closed and her result appears; "Quick check" shows "This batch is closed" (the API answers 409 `BATCH_CLOSED`) |
| **Reports follow a close**: certification updates once the eligibility check completes | Close S4F-2026-001: overall certification 26.4% → 19.6% on the reports page, the CSV and the dashboard |
| **Closed batches can't be edited or deleted**: Edit is disabled ("Closed batches can't be changed"), Delete is hidden, and the API answers 409 `BATCH_CLOSED` | FDP-2024-001 on the Batches page |
| **"Ended — ready to close"**: an active batch past its end date (IST) gets this hint, and the status filter has "Ended (not closed)" | S4F-2026-002 (ended 30 Jun 2026) |
| **Student numbers**: the report card is "Students (unique)" (each student once, 49); per-batch counts are "Enrolled" (they add up to 198) | `/admin`, `/admin/reports`, Batches page |
| **Advanced course**: S4FA-2026-001 and S4FA-2026-002 use the new published course **Skills4Future Advanced Course** (4 modules) | Priya on S4FA-2026-001: 1 of 4 modules done |
| **Test windows sit inside the batch**: the create-test form and the API refuse a window that opens before the batch starts or closes after it ends | Create a test on S4F-2026-003 closing after 29 Jan 2027 |
| **Final attendance for closed batches**: S4F-2025-007, FDP-2024-001, S4F-2025-008 and S4F-2025-009 have 12 sessions each (Priya, in the last three, attended 11 of 12 = 91.7%) | Priya's attendance on FDP-2024-001, S4F-2025-008, S4F-2025-009 |
| **Dates**: timestamps such as "Closed on" and "issued" are shown in IST | Batch detail after a close |

### Demo accounts

Choose the matching role in **Sign in as**. With the right password but the wrong role, the sign-in fails with "Wrong role selected".

| Role | Email | Password | Notes |
|---|---|---|---|
| Super Admin | `admin@edunet.org` | `Admin@123` | Opens `/admin`. Only this account can use the admin screens. |
| Trainer | `trainer@edunet.org` | `Temp@123` | Ravi Trainer. First login: you must change the password at `/change-password` before anything else. Then opens `/trainer` (3 batches). |
| Student | `student@edunet.org` | `Student@123` | Priya Student. Opens `/student` (7 batches in 4 programs: 3 active, 4 closed — one closed batch per certificate status, see Certification below). |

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
| Program **Skills4Future — Advanced Course** | Delete or archive | Both blocked: active batches S4FA-2026-001 (added for Epic 4; delete was allowed before) and S4FA-2026-002 |
| Program **AICTE Green Skills 2025** | Delete | Refused: closed batches only, so the dialog offers **Archive instead** |
| Program **Digital Literacy Drive 2025** | Delete | Refused: the dialog shows the server's message about 2 linked announcements and 1 pending admin request |
| Program **Faculty Development Program 2024** | Edit / Reactivate | Archived: Edit is disabled with a reason; Reactivate is offered |
| Institution **GECN-MH-014** | Delete or archive | Both blocked: active batch |
| Institution **PSG** | Delete / Archive | Delete refused (archive instead); archive allowed |
| Institution **ITI-PUSA** | Delete | Allowed |
| Institution **GPP-MH-031** (archived) | Add a new institution with code `GPP-MH-031` (any letter case) | Offers to reactivate the archived institution instead |
| Institution **KITK-MH-009** | Archive | Blocked: certificate PDFs are still being generated |
| Course **Skills4Future Foundation Course** | Delete the course; delete module "Green skills basics" | Course delete blocked (batches use it); that module can't be deleted (students have started it) |
| Course **AI Ethics Primer** (draft, 0 modules) | Publish; delete | Publish is disabled with a hint; delete refused (batch FDP-2024-001 uses it) |
| Course **Workplace Communication Basics** (published) | Delete | Allowed (no batch uses it) |
| Course **Digital Safety Essentials** (draft) | Reorder modules (drag or arrows) | The save fails because "Safe browsing checklist" was already removed on the server; the list rolls back to the saved order and an error toast explains why |
| Course **Digital Skills Starter** (published, Epic 3) | Open it as Priya on S4F-2026-003 | Every material case: YouTube video, a working PDF, a broken PDF, a plain link, a module with two materials (PDF + Vimeo), a module with no material |
| Course **Course Under Review** (draft, Epic 3) | Open AICTE-2025-004 as Priya | Edge case "course unpublished after batch creation": the student sees "This course isn't published yet" |
| Batches **S4F-2026-002**, **FDP-2026-001** | Delete | Allowed (0 students) |
| Batches **S4F-2026-001**, **S4F-2026-003**, **S4FA-2026-001**, **S4FA-2026-002** | Delete | Refused: they have students and records (409 `BATCH_HAS_RECORDS`) |
| Batches **AICTE-2025-004**, **S4F-2025-007**, **S4F-2025-008**, **S4F-2025-009**, **FDP-2024-001** (closed) | Delete | Not offered; the API answers 409 `BATCH_CLOSED` |
| Batch **FDP-2024-001** | Edit | Disabled: the batch is closed ("Closed batches can't be changed") |
| Batch **FDP-2026-001** (active, 0 students; legacy data) | Edit | Its current picks show as "(archived)" program and institution, "(unpublished)" course and "(inactive)" trainer, and it still saves |

Trainers: Ravi Trainer and Meera Iyer (active), Arjun Patel (inactive), plus the trainers in the user directory below.

Every batch has a real list of enrolled students, and its student count is always the size of that list: S4F-2026-001 42, AICTE-2025-004 35, S4F-2025-007 30, FDP-2024-001 25, S4F-2026-002 0, S4F-2026-003 12, S4FA-2026-001 15, S4F-2025-008 15, S4F-2025-009 16, S4FA-2026-002 8, FDP-2026-001 0. For Epic 3, **AICTE-2025-004 now belongs to Ravi Trainer and uses "Course Under Review"**, and the new batch **S4F-2026-003** (Skills4Future Foundation, GECN Nagpur, "Digital Skills Starter", Ravi) was added. For Epic 4, **S4FA-2026-001** (Skills4Future Advanced, GECN Nagpur, Ravi, 2 Nov 2026 – 31 Mar 2027; Priya + 14 batchmates; course "Skills4Future Advanced Course" since the demo fixes) was added, and Skills4Future Foundation's **max team size changed from 4 to 3**. For Epic 5, two closed batches were added at KIT Kolhapur with Arjun Patel (Skills4Future Foundation): **S4F-2025-008** (1 Sep – 19 Dec 2025, certificate PDFs still generating) and **S4F-2025-009** (6 Oct 2025 – 30 Jan 2026, certificates issued), and **Priya was added to FDP-2024-001** in place of one seed student (so its count stays 25). Priya is in both new batches.

### User directory seed (`/admin/users`)

60 users: 3 Super Admins, 8 trainers and 49 students (students have year, branch and gender). Every invite status appears: Pending, Sent, Failed (7 users) and Not sent yet.

| User | What to try | What happens |
|---|---|---|
| **Asha Admin** (you) | Deactivate; change your own role | Deactivate is disabled ("You can't deactivate your own account"); the role field is locked |
| **Arjun Patel** (inactive trainer) | Deactivate or Resend invite | Both disabled for inactive users |
| **Vikram Rao**, **Deepa Nair** | — | Locked badge |
| **Kavita Joshi** (invite Failed) | Resend invite | Becomes Sent; the "invites failed" count drops by one |
| **Rohit Verma** (invite Failed, `invalid` in the email) | Resend invite | Stays Failed; the dialog explains the email couldn't be delivered |
| **Sanjay Menon** (Pending), **Farhan Qureshi** (Not sent yet) | Deactivate | Stays in the list as Inactive |
| **Meera Iyer** | Create a user with `meera.iyer@edunet.org` | "A user with this email already exists" on the email field |
| **Ravi Trainer**, **Priya Student** (demo logins) | Deactivate, then log out and sign in as them | Login shows "This account has been deactivated" |

**Browse by Program** (`/admin/users?view=browse`, ELAM-139): Programs › Institutions › Batches › roster, each level in the URL (`&program=1&institution=1&batch=101`). Try: *Skills4Future — Foundation Course* → Government College of Engineering, Nagpur (3 batches) and KIT's College of Engineering, Kolhapur (3, two added for Epic 5); *Skills4Future — Advanced Course* has S4FA-2026-001 (Epic 4) and S4FA-2026-002 (Solo permission, Meera Iyer) and *Digital Literacy Drive 2025* has no batches ("No institutions in this program yet"); *Faculty Development Program 2024* is archived and marked. **Priya Student** is in S4F-2026-001, S4F-2026-003, AICTE-2025-004, S4FA-2026-001 and (Epic 5) FDP-2024-001, S4F-2025-008 and S4F-2025-009, so she appears in each roster; Super Admins never appear. A name in a roster opens the same User Details, and deactivate / resend from the roster refresh it at once.

New users start with invite **Pending** and switch to **Sent** about 4 seconds later (refresh the list to see it). An email containing `fail` or `invalid` gets **Failed**. Apart from the deactivation link above, **login data and directory data are separate in mock mode**: edits in the directory don't change the demo logins.

### Student CSV import test files

Use the uploader on any active batch page, e.g. **S4F-2026-002** (`/admin/batches/104`, 0 students) or **S4F-2026-001** (`/admin/batches/101`, which already has Priya and 41 seed students). Columns: `full_name,email,phone,year,branch,gender`. The **Download template** button gives a ready file.

| File | What happens |
|---|---|
| Valid rows | All imported; the batch's student count goes up; the students appear in the user directory |
| Rows with a missing field, bad email or phone, year outside 1–4, an unknown branch, or gender not Female/Male/Other | Rejected, with a reason per row |
| A year or branch the program doesn't allow; a Male or Other student in a female-only program (AICTE Green Skills) | Rejected as not eligible. Programs open to any gender accept Other |
| An email or phone already in the batch, already used by another user, or repeated in the same file | Counted as **Duplicate** |
| An email containing `fail` | Imported, but the invite shows Failed |
| Only a header row, or an empty file | Request error "The file has no students" (400 `CSV_EMPTY`) |
| Missing columns | Request error listing them (400 `CSV_MISSING_COLUMNS`) |
| Any file on a closed batch (e.g. **AICTE-2025-004**) | The uploader is disabled; the server would answer 409 `BATCH_CLOSED` |
| `server-error.csv` | 500, with Retry |
| `weird.csv` | A reply in an unexpected shape, shown as "We couldn't read the server's reply" |
| A name containing `legacy` | The older response shape (`errors` list, no `duplicates`) |
| A name containing `with-url` | The response includes `error_csv_url`; **Download rejected and duplicate rows** fetches it from the mock server with your login token |
| A name containing `broken-url` | `error_csv_url` returns 404, so the download shows an error toast |

### Epic 3 mock data (trainer and student screens)

Defined in `src/mocks/learningHandlers.ts`, using the same programs, courses, batches and users as the admin mock, so the dashboards come from that data.

| Who | Batches | What to try |
|---|---|---|
| **Ravi Trainer** | S4F-2026-001 (active, 8 attendance sessions, 8 questions), S4F-2026-003 (active, 4 attendance sessions, 6 questions), AICTE-2025-004 (closed, 5 sessions), S4FA-2026-001 (active, Epic 4 — no sessions or questions) | Dashboard cards 4 / 3 / 1 / 49 distinct students (S4FA-2026-001's 15 students are also in S4F-2026-001). Other trainers' batches (e.g. `/trainer/batches/103/attendance`) show "You don't have access to this batch"; `/trainer/batches/999/…` shows "Batch not found" |
| **Priya Student** | S4F-2026-001 and S4F-2026-003 (Skills4Future Foundation), AICTE-2025-004 (AICTE Green Skills, closed), S4FA-2026-001 (Skills4Future Advanced, Epic 4); Epic 5 added the closed FDP-2024-001, S4F-2025-008 and S4F-2025-009 — dashboard cards 4 programs / 7 batches / 3 active / 4 closed | Course progress: 1 of 3 (S4F-2026-001), 2 of 6 (S4F-2026-003) and 1 of 4 (S4FA-2026-001) modules done. Attendance: 87.5% vs 75% (meets) on S4F-2026-001, 40% vs 70% (below, flagged) on AICTE-2025-004, 25% vs 75% (below, flagged) on S4F-2026-003 — so her test start there is refused (see Assessments below). "Not evaluated" is now only seen with a batch that has no sessions. `/student/batches/103/…` → no access |

Attendance rules in the mock: a student with no records is **Not evaluated** (% shown as "—"); below the program's `min_attendance_pct` is **Below requirement** and `is_flagged`; otherwise **Meets requirement**. A second session on the same date returns 409 `DUPLICATE_SESSION` (try 10 Nov 2026 on S4F-2026-001). Closed batches are read-only (409 `BATCH_CLOSED`). Question POSTs with a missing field return 400 `VALIDATION_ERROR`. PDFs stored at `/files/…` are served as small real PDFs generated in the browser.

**Placeholder data:** the student dashboard's **certificate statuses** are made-up samples in the mock (marked `PLACEHOLDER` in `learningHandlers.ts`); certificates come in a later epic. Set `localStorage.mockPlaceholders = "off"` and reload to see the dashboard without them ("not available yet"). The dashboard's **upcoming tests are real**: they come from `GET /api/student/tests` (the tests with status Upcoming or Open).

**Test switches.** Set `localStorage.mockFail` to a comma-separated list, then reload; each named endpoint returns 500 on its own (after the client's two retries the section shows its error with Retry). Remove the key to stop.

| Value | Endpoint |
|---|---|
| `trainer-summary` / `trainer-batches` | `GET /trainer/dashboard/summary` / `GET /trainer/batches` |
| `sessions` / `session` | `GET /batches/:id/attendance` / `GET /attendance-sessions/:id` |
| `create-session` / `save-attendance` | `POST /batches/:id/attendance` / `PUT /attendance-sessions/:id` |
| `attendance-summary` | `GET /batches/:id/attendance-summary` |
| `questions` / `create-question` | `GET` / `POST /batches/:id/questions` |
| `student-summary` / `student-enrollments` | `GET /student/dashboard/summary` / `GET /student/enrollments` |
| `course` / `complete-module` | `GET /student/batches/:id/course` / `POST /student/modules/:id/complete` |
| `my-attendance` | `GET /student/batches/:id/attendance-summary` |
| `tests-list` | `GET /batches/:id/tests` and `GET /student/tests` |
| `test-start` | `POST /tests/:id/start` |
| `autosave` | `PATCH /test-attempts/:id/autosave` fails **twice, then succeeds** (shows "Offline — will retry", then "Saved") |
| `submit` | `POST /test-attempts/:id/submit` |

Example: `localStorage.mockFail = "trainer-summary,student-enrollments"`.

### Assessments mock data (ELAM-192, 194, 195, 196)

Defined in `src/mocks/testsHandlers.ts`, built on the same batches, question banks, students, attendance and program rules as the other screens. **There are no drafts and no publish step (ELAM-192 rework):** a test is live from creation, and its status (SCHEDULED / OPEN / CLOSED) is worked out by the mock from `open_at` / `close_at` on every request. Create takes `{ title, duration_minutes, open_at, close_at, question_count, question_ids, total_marks? }`, stores the chosen `question_ids` (students get exactly those), and refuses fewer than **3** questions (an assumed minimum) or more than the bank has with `INSUFFICIENT_BANK_QUESTIONS`. The student list sends `test_status` + `attempt_status`, mapped in the browser to Upcoming / Available / Ongoing / Completed / Closed (ELAM-275). The mock also works out: test status, time left (deadline = start + duration, submits accepted up to 15 s late), grading, best score, pass/fail (best ≥ the program's `pass_pct`) and retake eligibility (max attempts = 1 + the program's `max_retakes`; S4F programs → 2 attempts, pass mark 40%). A timed-out attempt is graded once, from its last autosave. Every test has at least its question count in the batch bank; open tests are only on active batches.

| Batch | Test | State | What to try |
|---|---|---|---|
| S4F-2026-001 (bank 8) | (new) | Create test | Pick 2 questions → "A test needs at least 3 questions… choose 1 more" on the Questions step; pick 3+ → created, badge from the server |
| | Energy basics quiz | Scheduled (opens in 3 days), 50 marks | Student sees "Upcoming" and "Not open yet" |
| | Quick check | Open, **2 minutes**, 4 questions | Timer warnings and auto-submit. `localStorage.mockQuickTestMinutes = "1"` makes it 1 minute |
| | Orientation check | Closed, with results | Trainer results: Passed 21 / Failed 10 / Not attempted 11; Priya 80% |
| | Green skills mid-term | Open, 60 marks | Priya passed (83.3%) → no retake |
| | Solar energy quiz | Open | Priya failed 1 of 2 (20%) → **Retake** |
| | Water conservation quiz | Open | Priya used 2 of 2 (0%, then 20%) → "You've used all 2 attempts." |
| S4F-2026-003 (bank 6) | Digital skills check | Open, 5 questions | Priya's attendance is 25% vs 75% → start refused (`ATTENDANCE_BELOW_REQUIREMENT`) |
| AICTE-2025-004 (closed) | — | — | "No tests yet", Create test disabled |

Unlike the other mocks, **tests and attempts are kept in `sessionStorage`** (`edunet.mock.tests.v3`), so refreshing the page resumes the same attempt with its saved answers and running timer, as a real server would. Closing the tab, or a new browser profile, starts again from the seed. To start over in the same tab, run `sessionStorage.removeItem("edunet.mock.tests.v3")` and reload.

### Admin dashboard and reports mock data (ELAM-179)

Defined in `src/mocks/reportsHandlers.ts`, built from the same seed as the other screens, so the numbers match:

| Number | Mock value | Where else you see it |
|---|---|---|
| Total programs | 5 (active and archived) | Programs page, status "All" |
| Total batches | 11 (S4FA-2026-001 added for Epic 4; S4F-2025-008 and S4F-2025-009 for Epic 5; S4FA-2026-002 for the Solo permission; FDP-2026-001 for the edit-form check) | Batches page |
| Students (unique) | 49 distinct students (each counted once) | Users page with role Student |
| Attendance per batch | the trainer attendance summary average (S4F-2026-001 → 77.9%); "—" when nobody has been marked | Trainer → Attendance summary |
| Enrolled per batch | the batch's student count (enrolments; they add up to 198) | Batches page |
| Failed invites | 7 | Users page, invite status Failed |

**Completion and certification (Epic 5)** now come from the certificates mock (`certificatesHandlers.ts`), so they agree with the eligibility panel and the student certificates: **course completion** = students whose course is complete ÷ enrolled; **certification rate** = issued certificates ÷ evaluated students in closed batches ("—" for active batches; revoked and still-generating certificates don't count). With no filter: 11 batches, 49 students, attendance 75.3%, completion 67.7%, certification 26.4% (19.6% after closing S4F-2026-001). The real definitions are open questions for the backend (contract question 92). Percentages are shown exactly as sent.

Try the filters: *Skills4Future — Foundation Course* → 6 batches; *Government College of Engineering, Nagpur* → 5; Foundation + *KIT's College of Engineering, Kolhapur* → 3; *Skills4Future — Advanced Course* + Kolhapur → "No data for this filter". **Export CSV** (Epic 5 check, ELAM-439) sends the applied filters and saves the file under the server's `Content-Disposition` name (mock: `edunet-report-<yyyy-mm-dd>[-<program>][-<institution code>].csv`); the CSV starts with the six metrics (same numbers as the cards), then the per-batch rows.

| `localStorage.mockFail` value | Effect |
|---|---|
| `admin-reports` | `GET /admin/reports` → 500 (dashboard key numbers and the reports page show their error with Retry) |
| `admin-export` | `GET /admin/reports/export.csv` → 500 (toast with Retry) |
| `admin-export-json` | The export answers 200 with a JSON body instead of a CSV (the page refuses it with a clear message) |
| `admin-export-no-filename` | The export has no `Content-Disposition`, so the page uses its fallback name |
| `admin-recent-batches` | `GET /batches` → 500 (dashboard Recent batches; the Batches page uses the same endpoint, so it fails too) |
| `browse-programs` | `GET /programs` → 500 (Users › Browse by Program shows "Couldn't load programs" with Retry; the Programs page fails too) |
| `batch-roster` | `GET /batches/:id/roster` → 500 (the roster shows its error with Retry) |

### Capstone project mock data (Epic 4: ELAM-25, 27, 333, 351)

Defined in `src/mocks/projectsHandlers.ts`, on the same batches, students and program rules as the other screens. **Program rules come from the program** (Programs page) and are read-only on every project screen: Skills4Future Foundation = **Team, max 3** (changed from 4 for Epic 4), Skills4Future Advanced = **Solo or Team, max 3**, AICTE Green Skills = **Solo**. Teams, solo registrations, submissions, reviews and the trainer's Solo setting are kept in **`sessionStorage`** (`edunet.mock.projects.v3`), so logging out and in as the other role in the same tab shows each other's changes. To start over: `sessionStorage.removeItem("edunet.mock.projects.v3")` and reload.

**Trainer Solo permission (Epic 4 change, contract §2.16).** Students can register Solo only after the batch's trainer allows it. On **Project setup** a **Participation** section shows the program's mode and max team size (read-only). In a **Solo or Team** program it has the switch **"Allow students to participate solo"** (default off; "When off, students must form teams."), saved with the same Save button. A Team-only or Solo-only program shows a locked badge ("Teams only" / "Solo only" · Set by program) instead. Turning Solo off while students are already Solo asks first ("N students already registered as Solo. They will stay Solo. New students won't be able to choose Solo."); Cancel keeps it on. The switch is disabled when the batch is closed or the deadline has passed. Students see the Solo option only when the API says `solo_allowed`; with Solo off in a Solo or Team program they see the team builder plus "Solo participation isn't enabled for this batch. Talk to your trainer if you need to work alone." Students who are already Solo keep their Solo view and can still submit. If Solo is turned off while a student's page is open, clicking Solo shows "Your trainer has turned off Solo participation for this batch" and the option disappears.

| Batch | Project | Priya (student) | Ravi (trainer) — Project reviews |
|---|---|---|---|
| S4F-2026-001 (Team, max 3) | Set up; **deadline passed** (20 Dec 2026) | Regular member of **S4F-T-0001** (leader Aarav): sees the team and the submission, no controls ("Only your Team Leader can submit") | S4F-T-0001 v1 Needs changes 55 (PDF); S4F-T-0002 Approved 82 (GitHub link) |
| S4F-2026-003 (Team, max 3) | **Not set up** | "Your trainer hasn't published the project yet" | No submissions. Set it up (Project setup), then Priya can create a team — the next code is **S4F-T-0003** |
| S4FA-2026-001 (Solo or Team, max 3) — new in Epic 4 | Set up; deadline 15 Mar 2027; **Solo allowed** (2 students already Solo) | **Not registered**: choose team or solo; 4 free batchmates; next team code S4FA-T-0004. Ravi can turn Solo off here to see the note | S4FA-T-0001 Submitted (GitHub link), solo Under review (.ipynb), S4FA-T-0002 Needs changes 48 (.ppt), solo Approved 91.5 (.py), S4FA-T-0003 **v2 "Resubmitted — needs review"** (v1 Needs changes 60) |
| AICTE-2025-004 (Solo, closed) | Set up; batch closed | Solo, **Approved 88** (PDF) — read-only | Read-only project setup |
| **S4FA-2026-002** (Solo or Team, max 3) — Meera Iyer, added for the Solo permission | Set up ("Smart irrigation planner", deadline 15 Apr 2027); **Solo not allowed** | Priya isn't in it (8 other students; nobody registered) | Meera has no demo login; the test script signs in with the mock token. Shows the default-off switch |

Uploads: .pdf, .ppt, .ipynb, .py, .zip up to 20 MB, or a `https://github.com/<owner>/<repo>` link. Files aren't stored: downloads return generated bytes. `localStorage.mockSlowUpload = "on"` delays each upload by 4 s, so the progress bar can be seen.

| `localStorage.mockFail` value | Endpoint |
|---|---|
| `project-config` | `PATCH /batches/:id/project-config` |
| `my-team` / `available-students` | `GET /batches/:id/my-team` / `GET /batches/:id/available-students` |
| `team-create` | `POST /batches/:id/teams` and `POST /batches/:id/solo` |
| `project-submit` | `POST /teams/:id/submit` and `POST /batches/:id/project/submit` |
| `project-submissions` | `GET /batches/:id/project-submissions` and `GET /project-submissions/:id` |
| `project-review` | `POST /project-submissions/:id/review` |

### Certification mock data (Epic 5: ELAM-29, 31, 402)

Defined in `src/mocks/certificatesHandlers.ts`. It stands in for the backend: eligibility is worked out **only in the mock**, from the same attendance, closed-test scores, course progress and project reviews as the other screens and the program's minimum attendance, pass mark and project rule. Batches that closed before Epic 5 use fixed per-student records where data is missing. A batch you close stays closed after a reload (kept in `sessionStorage` `edunet.mock.batches.v1`); a new tab starts from the seed.

**Super Admin — close a batch:** open **S4F-2026-003** (`/admin/batches/106`) → **Close batch** → confirm. The panel says "Eligibility check in progress" for about 3 seconds (the page checks every 5 s), then shows 12 evaluated · 3 eligible · 9 not eligible; Priya has two reasons (attendance 25% / 75% and course 33.3% / 100%). Every closed batch shows its eligibility panel (e.g. AICTE-2025-004 `/admin/batches/102`). A batch that hasn't started yet (create one with a future start date) shows **Close batch** disabled with the reason.

**Priya — Certificates on the dashboard** (one closed batch per status):

| Batch | Certificate | What you see |
|---|---|---|
| S4F-2026-001, S4F-2026-003, S4FA-2026-001 (active) | `null` | "Available after the batch is closed" |
| AICTE-2025-004 | NOT_ELIGIBLE | The two reasons from the server: "Attendance 40% — minimum 70%", "Course not completed" |
| S4F-2025-008 | ELIGIBLE | "You're eligible — your certificate is being generated" |
| S4F-2025-009 | ISSUED · ID **`q8Zt3VnK7LmP2xR9wBc4Hs6J`** | Details, Copy ID, **Preview** (the real PDF; on phones "Open in new tab") and **Download** (`Edunet-Certificate-S4F-2025-009-q8Zt3VnK7LmP2xR9wBc4Hs6J.pdf`) |
| FDP-2024-001 | REVOKED · ID `R3vK9mT2pX7bN4qL8sW1yZ6d` | "This certificate has been revoked", no buttons |

The PDF is generated in the browser by the mock with `pdf-lib` and `qrcode` (dev dependencies, loaded only by the mock, so they're not in the app's own code). Its QR code opens `<site>/verify/<certificate ID>`.

**Public verification** (`/verify/:certificateUid`, no sign-in; `/verify` lets you type an ID):

| ID | Result |
|---|---|
| `q8Zt3VnK7LmP2xR9wBc4Hs6J` | **Verified certificate**: Priya Student, Skills4Future — Foundation Course, issued 13 Feb 2026 |
| `R3vK9mT2pX7bN4qL8sW1yZ6d` (revoked) | "This certificate cannot be verified" (server answers `REVOKED`) |
| any other valid-looking ID, e.g. `nope-123` | "No certificate found for this ID" (404); `test-not-found-200` gives the same via `200 { status: "NOT_FOUND" }` |
| `test-server-error` | "We couldn't check this right now" with Retry (500) |
| `bad id!!`, more than 128 characters | "Invalid certificate link", no request |

| `localStorage.mockFail` value | Endpoint |
|---|---|
| `close-batch` | `POST /admin/batches/:id/close` |
| `eligibility` | `GET /admin/batches/:id/eligibility` |
| `certificate-pdf` | `GET /student/batches/:id/certificate` |
| `verify` | `GET /public/verify/:uid` (any ID) |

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
| ELAM-91 Programs | ELAM-109–112 | List with status filter and search (name, sponsor, branches, certificate template; 300 ms; "N of M"; `?q=&status=` in the URL), create and edit (eligibility, pass and attendance rules, project mode, certificate template), archive, reactivate, delete | `src/pages/admin/programs/` | Frontend done (mock API) |
| ELAM-10 Institutions | ELAM-41, 42, 116, 117 | List, create and edit, archive, reactivate, delete; reactivate offer for an archived code | `src/pages/admin/institutions/` | Frontend done (mock API) |
| ELAM-12 Courses | ELAM-45, 46, 127–130 | Course list, course builder, PDF or video-link modules, reorder, publish, delete with guards | `src/pages/admin/courses/` | Frontend done (mock API) |
| ELAM-14 Batches | ELAM-49, 50, 134, 135 | Batch list with search, status and program filters, create and edit (archived/unpublished/inactive picks excluded for new choices), detail page, delete with guards | `src/pages/admin/batches/` | Frontend done (mock API) |
| ELAM-137 T15 Student CSV Import UI | ELAM-148–155 | Uploader card on the batch page: drop zone, Choose / Replace / Remove, .csv up to 5 MB, template download; one multipart upload; summary cards and overall status; row results with All / Not imported / Imported tabs and Show more; a CSV of the rejected and duplicate rows (server link or built in the browser); request errors with Retry kept apart from row errors | `src/pages/admin/batches/StudentCsvUploader.tsx`, `src/api/users.ts` | Frontend done (mock API) |
| ELAM-179 T19 Admin Dashboard and CSV Export UI | (backend ELAM-178; older spec ELAM-31, 84, 85) | `/admin`: six KPI cards from the reports API (totals open Programs, Batches and Students), quick actions that open the list pages ("Programs → New program" …), latest 5 batches with View all, "N invites failed" link; each section loads and fails on its own. `/admin/reports`: program and institution filters (archived marked) kept in the URL, the same six metrics for the filtered scope, sortable and searchable breakdown by batch, Export CSV (same filters, "Preparing…", one request per click, toast with Retry, JSON bodies refused) | `src/pages/admin/dashboard/`, `src/pages/admin/reports/`, `src/components/admin/ReportCards.tsx`, `src/api/reports.ts` | Frontend done (mock API) |
| ELAM-139 T17 User Directory & Invitation UI | ELAM-164–171, 174, 175, 321–324 | `/admin/users` in two modes (All Users / Browse by Program, kept in the URL). **Browse by Program**: program cards (sponsor, Active/Archived, counts) › institutions in the program (code, district/state, batch count) › batches (code, course, dates, trainer, students, Active/Closed) › roster (batch details, Trainers, then Students with search; a name opens User Details; edit / deactivate / resend refresh it), breadcrumbs, "Back to All Users", empty / error / not-found states. **All Users**: server-side search (300 ms), role / status / lock / invite filters, paging with page size, all kept in the URL; details; create and edit (student fields only for students, protected fields not editable); deactivate; resend invite; invite badges and an "invites failed" chip | `src/pages/admin/users/`, `src/api/users.ts` | Frontend done (mock API) |

| **Epic 3 (ELAM-3)** | | | | |
| ELAM-16 T21 Trainer Dashboard | ELAM-53, 54, 201, 202, 203 | `/trainer`: cards Total assigned / Active / Closed / Enrolled students; batch list (cards on phones, table on desktop) with Attendance, Attendance summary, Question bank and Tests links; each part loads and fails on its own | `src/pages/trainer/TrainerDashboardPage.tsx`, `src/api/trainer.ts` | Frontend done (mock API) |
| ELAM-18 T23 Student Dashboard | ELAM-57, 58, 59, 208, 209, 210, 211 | `/student`: cards; batches grouped by program with progress bar, attendance vs minimum, eligibility, Continue learning and My attendance; upcoming tests from `GET /api/student/tests` with each test's status card, certificate status (placeholder data); separate errors with Retry | `src/pages/student/StudentDashboardPage.tsx`, `src/api/student.ts` | Frontend done (mock API) |
| ELAM-20 T25 Course Learning | ELAM-62, 63, 215, 216, 217, 218, 219 | `/student/batches/:id/learn`: module list (sidebar / collapsible on phones), `?module=`, Prev/Next, PDF / YouTube / Vimeo / link viewer with fallbacks, Mark as complete, server progress | `src/pages/student/CourseLearningPage.tsx`, `src/components/learning/MaterialViewer.tsx` | Frontend done (mock API) |
| ELAM-22 T27 Attendance | ELAM-66, 67, 224, 225, 226, 227 | `/trainer/batches/:id/attendance`: batch picker, sessions (newest first), new session form, student list with search and counts, Present/Absent and mark all, save, unsaved-changes warning, duplicate-date handling, closed batches read-only | `src/pages/trainer/AttendancePage.tsx` | Frontend done (mock API) |
| ELAM-86 T29 Attendance Tracking | ELAM-232–238, 241 | Trainer `/trainer/batches/:id/attendance-summary` (totals, per-student table sortable by %, minimum, badges, flagged rows and filter); student `/student/batches/:id/attendance` | `src/pages/trainer/AttendanceSummaryPage.tsx`, `src/pages/student/StudentAttendancePage.tsx` | Frontend done (mock API) |
| ELAM-190 T31 Question Bank | ELAM-247–252 | `/trainer/batches/:id/questions`: add form (A–D, correct option), list with the correct option marked, search | `src/pages/trainer/QuestionBankPage.tsx` | Frontend done (mock API) |
| ELAM-192 Test Creation and Scheduling UI | ELAM-311–317 (rework; the older Jira subtasks 261–269 are the backend attempt lifecycle — see the note below) | `/trainer/batches/:id/tests`: list with title, questions, total marks (when sent), duration, open / close and the server's Scheduled / Open / Closed badge (no drafts, no status worked out in the browser); **Create test** in 3 steps — settings (title, duration 5–300, optional total marks), questions picked from the bank (search, Select all / Clear, running count, kept between steps; empty bank → "Add questions first"), schedule and review (open / close, no Publish). Sends `question_count` and `question_ids`; server errors shown on the right step; one request per click. `PATCH /tests/:id/publish` removed everywhere | `src/pages/trainer/TestsPage.tsx`, `src/api/tests.ts`, `src/types/tests.ts` | Frontend done (mock API); ELAM-315 in progress (waiting for ELAM-191) |
| ELAM-194 Student Test Taking UI | (Jira subtasks 275–279 are the Epic 4 project-config API — see the note below) | `/student/tests` ("My tests"); start page with facts, rules and every refusal explained (attendance, not open, closed, no attempts left, in progress → Resume); runner `/student/tests/:id/attempt/:attemptId`: one question at a time, A–D, Prev/Next, palette, mark for review, server-corrected countdown with 5- and 1-minute warnings and auto-submit, autosave (30 s + after changes, never two at once, offline retry), submit with an unanswered count, resume after refresh, leave warning | `src/pages/student/tests/`, `src/components/tests/` | Frontend done (mock API) |
| ELAM-195 Results | ELAM-280, 281, 282, 283, 284, 285 | Student `/student/tests/:id/results`: latest score, best score with Pass/Fail against the pass mark, attempt history with the best highlighted. Trainer `/trainer/tests/:id/results`: Passed / Failed / Not attempted counts, table with search, sort by score and badges | `src/pages/student/tests/StudentTestResultsPage.tsx`, `src/pages/trainer/TrainerTestResultsPage.tsx` | Frontend done (mock API); ELAM-284 in progress (waiting for the real APIs) |
| ELAM-196 Retakes | ELAM-286, 287, 288, 289, 290 | `TestStatusCard` ("Attempt X of Y", status, attempts used and allowed, previous best, retake eligibility and reason — all from the server) on the list, start page, results and dashboard; Retake only when the server allows it (one request); not-eligible reasons with the button hidden | `src/components/tests/TestStatusCard.tsx`, `src/components/tests/StartAttemptButton.tsx` | Frontend done (mock API); ELAM-288 in progress (waiting for the real APIs) |

| **Epic 4 (ELAM-4)** | | | | |
| ELAM-25 T39 Batch Project Configuration | ELAM-72, 73, 295–298 | `/trainer/batches/:id/project` ("Project setup" in the menu and on the dashboard): batch picker and info, the reusable `ProjectBriefForm` (title ≤150, brief ≤5000 with a counter, deadline inside the batch dates), a read-only Program rules panel ("Set by the program — contact the Super Admin to change."); a Participation section with the trainer's "Allow students to participate solo" switch in Solo-or-Team programs (locked badge otherwise; contract §2.16); sends exactly `project_title`, `project_brief`, `project_deadline`; one request per click; the form refills from the response; typed values kept on errors; closed batches read-only; another trainer's batch → no access | `src/pages/trainer/ProjectConfigPage.tsx`, `src/components/projects/ProjectBriefForm.tsx` | Frontend done (mock API); ELAM-295 in progress (waiting for ELAM-24) |
| ELAM-27 T40 Team / Solo Participation | ELAM-76, 77, 303–308 | `/student/batches/:id/project` (Project button on each dashboard batch card): project header (title, brief, deadline, rules; optional note), Participation from the API's `solo_allowed` / `team_allowed` — Solo only "Participate solo" (confirm), Team only the team builder (plus a note when the trainer hasn't allowed Solo in a Both program), Both a choice; searchable batchmates, "X of N members (including you)", limit enforced; team code with Copy, "You are the Team Leader", leader-only Remove (never self) with a confirm; server errors in plain words | `src/pages/student/StudentProjectPage.tsx`, `src/components/projects/TeamBuilderPanel.tsx` | Frontend done (mock API); ELAM-307 in progress (waiting for ELAM-26) |
| ELAM-333 Project Submission | ELAM-334–341 | Submission section: not registered → "Choose solo or create a team first"; members see it without controls; `ProjectUploadBox` — file (.pdf/.ppt/.ipynb/.py/.zip ≤ 20 MB, drag and drop, name, size, progress, Remove / Replace) or a GitHub link; current submission (download with the login token, date, who, status, feedback and score), earlier versions; countdown; resubmit only on Needs changes before the deadline with a confirm; controls hidden with the server's reason | `src/components/projects/ProjectUploadBox.tsx`, `src/components/projects/shared.tsx`, `src/api/projects.ts` | Frontend done (mock API); ELAM-340 in progress (waiting for ELAM-87) |
| ELAM-351 Trainer Project Review | ELAM-352–360 | `/trainer/batches/:id/projects` ("Project reviews"): list of team and solo submissions with status chips and counts, search, empty / loading / error states; details (drawer on desktop, full screen on phones) with members, versions, file download / PDF in a new tab / GitHub link, latest review and earlier versions; review form (score 0–100 with decimals or the server's limits, outcome, feedback required for Needs changes) with a confirm ("Approving locks the project; the student can't resubmit"); list and details update at once; Approved read-only; "Resubmitted — needs review" | `src/pages/trainer/ProjectReviewPage.tsx` | Frontend done (mock API); ELAM-359 in progress (waiting for ELAM-342). ELAM-351 is unassigned in Jira; ELAM-361 (Faiz) not built |

| **Epic 5 (ELAM-5)** | | | | |
| ELAM-29 T48 Batch Closure & Eligibility | ELAM-80, 81, 377–382 | `/admin/batches/:id`: **Close batch** (Super Admin, active batches only; disabled with the server's reason when it can't be closed) with a confirm (batch, program, institution, students; "Closing this batch is permanent…"; Cancel sends nothing; one request); "Closed" only after the server confirms; eligibility panel on closed batches — counts from the server's summary, All / Eligible / Not eligible chips, search, table (cards on phones) with every reason and a "62% / 75%" chip; "Eligibility check in progress" while PENDING (checks every 5 s, no partial rows); loading, empty, error + Retry, no access | `src/components/certification/CloseBatchDialog.tsx`, `src/components/certification/EligibilityPanel.tsx`, `src/pages/admin/batches/BatchDetailPage.tsx` | Frontend done (mock API); ELAM-380 in progress (waiting for ELAM-28) |
| ELAM-31 T50 Student Certificates | ELAM-84, 85, 389–394 | Certificates section on the student dashboard, batch by batch, from each enrollment's `certificate`: not closed / not eligible (the server's reasons) / eligible / issued (details, Copy ID, Preview of the server's PDF, Download with the `Content-Disposition` name, reused after Preview) / revoked; phones get "Open in new tab"; loading, empty, error + Retry, plain download errors | `src/components/certification/StudentCertificates.tsx`, `src/pages/student/StudentDashboardPage.tsx` | Frontend done (mock API); ELAM-392 in progress (waiting for ELAM-30) |
| ELAM-402 T52 Public Verification | ELAM-403–410 | `/verify/:certificateUid` outside the sign-in guards, with its own client (no token, no sign-in redirect): ID shape check without a request, one request per ID, Verified (name, program, issue date, ID) / not found (404 or 200) / any other status "cannot be verified" / server error with Retry; `/verify` ID box; `noindex`; works signed in or out | `src/pages/public/PublicVerifyPage.tsx`, `src/api/publicClient.ts` | Frontend done (mock API); ELAM-408 in progress (waiting for ELAM-88) |
| ELAM-420 T54 Admin Analytics Dashboard | ELAM-421–430 | Checked the existing `/admin/reports` (ELAM-179): six metrics, filters alone / together / cleared, URL, states, 1280 / 375. Fixed: percentages are now shown exactly as sent | `src/pages/admin/reports/AdminReportsPage.tsx`, `src/components/admin/ReportCards.tsx` | Frontend done (mock API); ELAM-428 in progress (waiting for ELAM-411) |
| ELAM-439 T56 CSV Export | ELAM-440–445 | Export CSV uses the shared `getFile` + `saveBlob`: applied filters, the `Content-Disposition` name (fallback `edunet-report-<date>[-program][-institution].csv`), one request, spinner, success toast, error toast with Retry | `src/api/reports.ts`, `src/lib/download.ts` | Frontend done (mock API); ELAM-442 in progress (waiting for ELAM-431) |

**Jira mix-up (ELAM-192 / ELAM-194):** the ticket titled "Build Test Creation and Scheduling UI" (ELAM-192) has the backend attempt-lifecycle description and subtasks 261–269, and "Build Student Test Taking UI" (ELAM-194) has the Epic 4 capstone project-config API (275–279). The screens were built to the ticket titles, using the API specs from ELAM-191, 192 and 193.

**Renumbering note:** the Jira tickets were renumbered on 21 Dec 2026. Old ELAM-33 → ELAM-100, ELAM-36 → ELAM-101, ELAM-38 → ELAM-102 (forgot) and ELAM-103 (reset). Numbers ELAM-40 to ELAM-50 now belong to different (backend) subtasks, so don't read old references to them as these screens.

## Routes

From `src/routes/router.tsx`. Every route below is built; `PlaceholderPage` ("Coming soon") stays available for future screens. Role pages and the public verify page load on demand (`React.lazy`, see `src/lib/lazyPage.tsx`); any unknown path shows the in-app **Page not found**. After a logged-out deep link and sign-in you go back to that page when your role can open it, otherwise to your dashboard (`src/auth/returnTo.ts`).

| Route | Who | State |
|---|---|---|
| `/` | Everyone | Built (public home page) |
| `/login`, `/forgot-password` | Logged out (logged-in users go to their dashboard) | Built |
| `/reset-password` | Everyone | Built |
| `/verify/:certificateUid`, `/verify` | Everyone (signed in or out) | Built (public certificate verification; `/verify` asks for an ID) |
| `/change-password` | Logged in | Built |
| `/admin` | Super Admin | Built (dashboard) |
| `/admin/programs` | Super Admin | Built |
| `/admin/institutions` | Super Admin | Built |
| `/admin/courses`, `/admin/courses/:id` | Super Admin | Built |
| `/admin/batches`, `/admin/batches/:id` | Super Admin | Built (the detail page includes student CSV import, Close batch and, once closed, certificate eligibility) |
| `/admin/users` | Super Admin | Built (All Users: `?q=&role=&is_active=&is_locked=&email_status=&page=&limit=&user=`; Browse by Program: `?view=browse&program=&institution=&batch=&user=`) |
| `/admin/reports` | Super Admin | Built (`?program_id=&institution_id=`; Export CSV) |
| `/trainer` | Trainer | Built (dashboard) |
| `/trainer/batches/:id/attendance` (`?session=`) | Trainer | Built |
| `/trainer/batches/:id/attendance-summary` (`?flagged=1`) | Trainer | Built |
| `/trainer/batches/:id/questions` | Trainer | Built |
| `/trainer/batches/:id/tests` | Trainer | Built (3-step create, results links; no publish step) |
| `/trainer/tests/:id/results` | Trainer | Built |
| `/trainer/attendance`, `/trainer/attendance-summary`, `/trainer/questions`, `/trainer/tests` | Trainer | Menu entries: open that page for the first active batch |
| `/trainer/batches/:id/project` | Trainer | Built (Project setup) |
| `/trainer/batches/:id/projects` | Trainer | Built (Project reviews: list + details drawer) |
| `/trainer/project`, `/trainer/projects` | Trainer | Menu entries "Project setup" / "Project reviews": open the first active batch |
| `/student` | Student | Built (dashboard, including Certificates) |
| `/student/batches/:id/learn` (`?module=`) | Student | Built |
| `/student/batches/:id/attendance` | Student | Built |
| `/student/tests` | Student | Built ("My tests") |
| `/student/tests/:id` | Student | Built (start page) |
| `/student/tests/:id/attempt/:attemptId` | Student | Built (runner; header Back disabled, leave warning) |
| `/student/tests/:id/results` | Student | Built |
| `/student/tests/:id/take` | Student | Redirects to `/student/tests/:id` |
| `/student/batches/:id/project` | Student | Built (participation + submission; opened from the dashboard's Project button) |
| `/403` | Everyone | Built (no access) |
| any other path | Everyone | Built (page not found) |

## Project structure

```
src/
├── api/          HTTP client, ApiError, error codes, auth, admin, users, reports, trainer and student API hooks
├── auth/         Auth context, token storage, role → dashboard helpers
├── components/
│   ├── admin/    Shared admin pieces: confirm dialog, form dialog, row actions, status badge and filter, report cards
│   ├── layout/   App shell, auth layout, Back button, phone menu, page header, nav config
│   └── ui/       shadcn-style building blocks (button, input, password input, dialog, table, …)
├── lib/          Lifecycle error explanations, password policy, option lists, file download helpers
├── mocks/        MSW fake API: auth (handlers.ts), Super Admin (adminHandlers.ts), trainer and student (learningHandlers.ts), reports (reportsHandlers.ts), shared mock state
├── pages/
│   ├── admin/    Dashboard, programs, institutions, courses, batches (with CSV import), users, reports
│   ├── auth/     Login, change, forgot and reset password
│   ├── public/   Home page
│   └── …         403, 404, "Coming soon" placeholder, shared error-page actions
├── routes/       Router and route guards
└── types/        API, auth, admin, users, learning and reports types
```

## How things work

**Auth flow and route guards** (`src/routes/guards.tsx`)
- Login sends `{ role, email, password }`. The token and user are kept in `localStorage`.
- `RequireAuth` sends logged-out users to `/login`.
- `RequirePasswordChanged` sends users with a temporary password to `/change-password`.
- `RequireRole` sends the wrong role to `/403`.
- `GuestOnly` sends logged-in users away from login and forgot password: to the page they had opened (RequireAuth's `from`, or a `?next=` link) when it is an internal path inside their own area, otherwise to their dashboard (or `/change-password` first if they still need it). Only paths starting with a single `/` are accepted (no `//`, `\`, full URLs or control characters), so `/login?next=` can't redirect to another site. See `src/auth/returnTo.ts`.
- A 401 from the API logs the user out. A `FORCE_PASSWORD_CHANGE` error sends them to change the password.

**API client** (`src/api/client.ts`)
- One Axios instance with base URL from `src/config/env.ts` (`VITE_API_BASE_URL`, ending in `/api`) that adds `Authorization: Bearer <token>`.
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

This is a summary. **The full contract is in [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md)**: every endpoint with request and response shapes, error codes with HTTP status, data models, validation rules, business rules, examples and the full list of open questions.

**Envelopes:** success `{ success: true, data }`; error `{ success: false, error_code, message, details }`. Screens switch on `error_code` and show `message` to the user.

**Assumed by the frontend (not named in any ticket):**

| Area | Assumed |
|---|---|
| Auth | `role` in the login body and 403 `AUTH_ROLE_MISMATCH`; change-password body `{ current_password, new_password }` (pending ELAM-94); reset codes `RESET_TOKEN_INVALID` / `RESET_TOKEN_EXPIRED` |
| List endpoints | `GET /api/programs`, `/institutions`, `/courses`, `/batches` (full lists; filtering happens in the browser) |
| Courses | `PUT` and `DELETE /api/courses/:id` |
| Modules | `PUT` and `DELETE /api/courses/:id/modules/:moduleId`; reorder `PATCH /api/courses/:id/modules/order` with `{ module_ids }`, which returns 400 and is rolled back in the UI if a listed module no longer exists |
| Trainers (batch form) | `GET /api/users?role=TRAINER&is_active=true&limit=100`, paged `{ items, total, page, limit }` or a plain array. A batch's current inactive trainer is added back from the batch itself |
| Users | `GET /api/users` with `q, role, is_active, is_locked, email_status (PENDING / SENT / FAILED / NONE), page, limit`; `GET`, `PUT /api/users/:id`; `POST /api/users`; `PATCH /api/users/:id/deactivate`; `POST /api/users/:id/resend-invite`. Codes `USER_EMAIL_EXISTS`, `USER_PHONE_EXISTS`, `USER_INACTIVE`, `CANNOT_DEACTIVATE_SELF` |
| CSV import | `POST /api/batches/:id/import-students` (multipart `file`), **5 MB** limit, response `{ total_rows, imported, rejected, duplicates?, rows?, errors?, error_csv_url? }` (`rows` or the older `errors`). Codes `CSV_MISSING_COLUMNS`, `CSV_EMPTY`, `BATCH_CLOSED` |
| Limits and fields | PDF up to **25 MB**; video links must be a full `http://` or `https://` link; `trainer_messaging_enabled` on programs (new programs send `true`); certificate template ids `cert-standard`, `cert-merit`, `cert-cobranded` are placeholders |
| Password policy | at least 8 characters, with uppercase, lowercase and a number (`src/lib/passwordPolicy.ts`) |
| Error-code names | every code marked "assumed" in `src/api/errorCodes.ts`, plus `COURSE_HAS_NO_MODULES` (publish with 0 modules) and `DUPLICATE_INSTITUTION_CODE`, which the mock returns |

**Questions from the latest Courses and Batches work:**
1. Allow plain `http://` video links, or only `https://`?
2. What does reorder return when a listed module no longer exists?
3. Is the publish-with-no-modules code `COURSE_HAS_NO_MODULES`?
4. Can an edited batch keep a course that is now unpublished, or a trainer who is now inactive?
5. Are duplicate course titles refused, and with what code?

**Questions from the CSV import and user directory work** (full list in the contract, §8):
1. The exact import response shape: do `duplicates` and per-row `rows` exist, and are duplicates counted inside `rejected`?
2. The CSV size limit (the frontend assumes 5 MB).
3. Does `error_csv_url` need the login token, is it relative to `/api`, and does it expire?
4. The `/users` paging and filter parameter names and response shape.
5. The create and edit body, and whether a role can be changed after creation.
6. Can a Super Admin be created or deactivated from this screen?
7. Does creating a user send the invite automatically?
8. Is gender "Other" accepted, and how do gender-restricted programs treat it?

**Questions from Epic 3** (endpoints and shapes in the contract, §2.8–2.11; questions 36–46 in §8):
1. The attendance session list and detail paths, and whether saving is a partial update or a full replace.
2. `DUPLICATE_SESSION` vs `DUPLICATE_ATTENDANCE_DATE`, and whether `details.session_id` is sent.
3. The trainer and student dashboard summary field names; is `total_students` distinct students?
4. Can a module have several materials, and do PDF links need the login token?
5. What the course endpoint returns for an unpublished course, and the access codes (403 `BATCH_ACCESS_DENIED` / 404).
6. Do certificates exist yet? The mock sends **placeholder** samples. (Upcoming tests are now real — see the assessments questions.)
7. ELAM-190: does the trainer or the Super Admin create questions?

**Questions from the admin dashboard and reports work (ELAM-179 / ELAM-178)** (contract §2.12; questions 47–53 in §8):
1. The report and export paths and filter names; is the JSON wrapped in `{ success, data }`?
2. How are course completion and certification rate defined? (Placeholders in the mock until Epic 5.)
3. Is average attendance weighted by students or by batches, and are students with no records left out?
4. Is total students distinct students or enrolments, and do archived programs count in total programs?
5. Will per-batch `rows` be sent? CSV columns, BOM/encoding and number format?
6. Should reports and the export take a date range?

**Questions from the assessments work (ELAM-192, 194, 195, 196)** (contract §2.13; questions 54–63 in §8):
1. Assumed endpoints: `GET /api/student/tests`, `GET /api/student/tests/:id` and the resume endpoint `GET /api/test-attempts/:id`.
2. Will start/resume send `server_time` and `deadline_at`? What grace does the server allow after the deadline?
3. The refusal codes, their HTTP statuses and `details` names; is there an "already passed" code?
4. "Attempt X of Y": is Y = 1 + `max_retakes`, and does X count only finished attempts?
5. Should results ever include a per-question review?
6. Can a student with **no attendance records yet** (`NOT_EVALUATED`) start a test?
7. Will the server send the trainer `status` per test and the results `summary` counts?

**Questions from Browse by Program and the test creation rework (ELAM-139, ELAM-192, ELAM-275)** (contract §2.5, §2.6, §2.13; questions 64–70 in §8):
1. Does create accept `question_ids`, or only `question_count`? (The frontend sends both.)
2. Is `total_marks` supported, and is it entered by the trainer or computed by the server?
3. Will the trainer `status` and the student `test_status` / `attempt_status` always be sent?
4. `open_at` / `close_at` (trainer create and list) vs `opens_at` / `closes_at` (student shapes): which naming is right?
5. The minimum number of questions per test: the mock assumes **3**.
6. The roster: `GET /api/batches/:id/roster` → `{ batch, trainers, students }`, or `GET /api/users?batch_id=`?
7. Does `GET /api/batches` accept `program_id`, and will programs carry `institution_count`?

**Questions from Epic 4** (endpoints, shapes and error codes in the contract, §2.14; questions 71–84 in §8):

1. Is the saved project carried on `GET /trainer/batches` and `GET /student/enrollments` (assumed), or is there a GET for the project config? Deadline format and time zone?
2. The `my-team`, solo and team-create shapes (`member_ids`; does `max_team_size` include the leader?) and the team code format.
3. Can a team change after creation, and can a solo student switch to a team?
4. Submission field names (`file`, `repo_url`), the `my-submission` / history shape, and whether `file_url` needs the login token.
5. The review endpoints (all assumed), the score range and decimals, whether feedback is required, and the stale-review check (`version` → `NOT_LATEST_VERSION`).
6. Every Epic 4 error code name and status.

**Questions from the trainer Solo permission** (contract §2.16; questions 95–99 in §8):

1. Can `allow_solo` be stored per batch in the project config, default `false`?
2. Will the student endpoint return `solo_allowed` / `team_allowed`?
3. The error code when Solo isn't allowed (assumed `SOLO_NOT_ALLOWED`, 403) and for `allow_solo` in a SOLO/TEAM program (assumed 422 `SOLO_SETTING_LOCKED`).
4. When the trainer turns Solo off, do students already Solo stay Solo? (Assumed **yes**.)
5. This differs from ELAM-27 / ELAM-304 (program-level only), so Jira needs a ticket or an update.

**Questions from Epic 5** (endpoints and shapes in the contract, §2.15; questions 85–94 in §8):

1. The close-batch path and response; is eligibility checked asynchronously (`PENDING`) or at once? When can't a batch be closed, and will batches carry `can_close`?
2. The eligibility results path and shape, and the reason format (`code`, `message`, `required`, `actual`).
3. Where the student gets each batch's certificate status (a field on the enrollments, or a separate endpoint)?
4. The error codes for not issued / revoked on `GET /api/student/batches/:id/certificate`.
5. Verify not found: 404 or `200 { status: "NOT_FOUND" }`? What does a revoked ID return?
6. Query names for `/api/admin/reports` and `export.csv`, and how completion and certification rate are defined.
7. **CORS: please send `Access-Control-Expose-Headers: Content-Disposition`** on PDF and CSV responses.
8. The PDF and CSV file name formats.

## Not in scope right now

- **ELAM-351** (Epic 4) is unassigned in Jira; **ELAM-361** (Epic 4) is Faiz's and is not built here.
- **ELAM-198** (Epic 3): not built in this round.

## Team

| Role | Name |
|---|---|
| Frontend | Yash Modi |
| Backend | Rishivarun Nedunoori |
| TPM | Uruj Shaikh |
