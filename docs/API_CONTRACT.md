# Edunet Unified LMS: API contract expected by the frontend

> Generated from the frontend code on 21 Dec 2026, updated 22 Dec 2026 with student CSV import (ELAM-137 / ELAM-136) and the user directory (ELAM-139 / ELAM-138), and again with Epic 3 trainer and student screens (§2.8–2.11). Updated 23 Dec 2026 with the admin dashboard and reports (ELAM-179 / ELAM-178, §2.12), and 24 Dec 2026 with the Epic 3 assessments: tests, test taking, results and retakes (ELAM-192, 194, 195, 196 against APIs ELAM-191, 192, 193, §2.13). Updated 25 Dec 2026 with the user directory's Browse by Program mode (ELAM-139: §2.5 `program_id` filter, §2.6 batch roster) and the test creation rework (ELAM-192: question selection, no publish step, SCHEDULED / OPEN / CLOSED; ELAM-275 student labels, §2.13). Updated 26 Dec 2026 with the Epic 4 capstone: project setup, team / solo participation, submission and trainer review (ELAM-25, 27, 333, 351 against APIs ELAM-24, 26, 87, 342, §2.14, models in §3, questions 71–84). Updated 27 Dec 2026 with Epic 5 certification: batch closure and eligibility, student certificates, public verification, and the reports / CSV export check (ELAM-29, 31, 402, 420, 439 against APIs ELAM-28, 30, 88, 411, 431, §2.15, models in §3, questions 85–94; changes to §2.5, §2.10 and §2.12 are listed in §2.15). Updated 28 Dec 2026 with the trainer Solo permission, an Epic 4 change (§2.16; changes to §2.14 listed there; questions 95–99). If the backend needs a different shape, tell Yash and the frontend will adapt.

This document lists every endpoint the frontend calls today, what it sends, what it expects back, and which error codes change what the user sees. It covers Epic 1 (auth), Epic 2 (Super Admin: programs, institutions, courses, batches, student CSV import, user directory) and Epic 3 (trainer dashboard, attendance, attendance summary, question bank; student dashboard, course learning, own attendance), plus the Super Admin dashboard and reports with CSV export (ELAM-179), the Epic 3 assessments (trainer tests and results; student tests, test taking, results and retakes) the Epic 4 capstone project (project setup, team or solo participation, submission, trainer review) and Epic 5 certification (batch closure and eligibility, student certificates, public verification).

**Sources (read these if anything here is unclear):**

| What | File |
|---|---|
| HTTP client, envelopes, auth headers | `src/api/client.ts`, `src/types/api.ts` |
| Auth calls | `src/api/auth.ts`, `src/types/auth.ts` |
| Super Admin calls | `src/api/admin.ts`, `src/types/admin.ts` |
| Users and CSV import calls | `src/api/users.ts`, `src/types/users.ts` |
| Trainer and student calls (Epic 3) | `src/api/trainer.ts`, `src/api/student.ts`, `src/types/learning.ts` |
| Admin reports and CSV export (ELAM-179) | `src/api/reports.ts`, `src/types/reports.ts` |
| Assessments: tests, attempts, results, retakes (Epic 3) | `src/api/tests.ts`, `src/types/tests.ts` |
| Capstone project: setup, teams, submissions, reviews (Epic 4) | `src/api/projects.ts`, `src/types/projects.ts` |
| Certification: close batch, eligibility, certificates, public verify (Epic 5) | `src/api/certification.ts`, `src/api/publicClient.ts`, `src/types/certification.ts`; file downloads in `src/lib/download.ts` (`getFile`, `filenameFromContentDisposition`, `readBlobError`, `saveBlob`) |
| Error code names | `src/api/errorCodes.ts` (Epic 4 codes: `ProjectError` in `src/api/projects.ts`) |
| How refused deletes/archives are explained | `src/lib/lifecycle.ts` |
| Working reference implementation (fake API) | `src/mocks/handlers.ts` (auth), `src/mocks/adminHandlers.ts` (Super Admin), `src/mocks/learningHandlers.ts` (trainer and student), `src/mocks/reportsHandlers.ts` (admin reports), `src/mocks/testsHandlers.ts` (assessments), `src/mocks/projectsHandlers.ts` (capstone project), `src/mocks/certificatesHandlers.ts` (certification) |

**Status labels used below:**
- **Named in Jira**: the ticket names this endpoint.
- **Assumed by frontend (please confirm)**: no ticket names it, so the frontend picked a path or shape.

---

## 1. Conventions

### Base URL and auth
- Base URL: `VITE_API_BASE_URL` + `/api`. Example: `VITE_API_BASE_URL=http://localhost:4000`, so calls go to `http://localhost:4000/api/...`.
- Every request after login sends `Authorization: Bearer <token>`. The token is the `token` returned by login and is stored in `localStorage`.
- Request bodies are JSON, except module create/edit, which are `multipart/form-data` (see §1.5).
- The client times out after 30 seconds.

### 1.1 Success envelope
```json
{ "success": true, "data": <payload> }
```
The client returns `data`. If a response has no `success` / `data` wrapper, the raw body is used as-is, but please use the envelope. For endpoints with nothing to return (delete, reorder, forgot/reset password), `data` can be `null`.

### 1.2 Error envelope
`client.ts` reads exactly these fields:
```json
{
  "success": false,
  "error_code": "MACHINE_READABLE_CODE",
  "message": "A sentence the user can read.",
  "details": { }
}
```
- `error_code`: screens switch on this. If missing, the client uses `HTTP_<status>`.
- `message`: shown to the user in many places, so write it for an end user (no stack traces or SQL).
- `details`: optional object. Only some codes need it (see §5).
- A network failure or timeout becomes code `NETWORK_ERROR` with status `0`.

### 1.3 How the frontend reacts to each status

| Status | Frontend behaviour |
|---|---|
| 400 / 422 validation | The `message` is shown in the form's error alert. Field-level errors are not mapped from `details` today, so one clear sentence is best. |
| 401 | Any 401 **except from `POST /auth/login`** logs the user out (token cleared, back to `/login`). Login's 401 is shown on the login form. |
| 403 `FORCE_PASSWORD_CHANGE` | Any endpoint may return this while the user still has a temporary password. The app marks the user `is_first_login = true` and sends them to `/change-password`. |
| 403 other codes | The `message` is shown where the action happened. The client does **not** redirect to `/403`; that page comes from the frontend's own role guard on routes. |
| 404 | Detail pages show "… not found" with a link back to the list; actions show the message. |
| 409 | Conflicts. Specific codes get specific explanations (see §2 and §5); unknown codes show the `message`. |
| 423 `AUTH_ACCOUNT_LOCKED` | The login page shows a "locked" banner. |
| 5xx | List and detail queries retry twice, then show an error state with a Retry button. Actions show the `message`, or "Something went wrong. Please try again." |

Query retries: 4xx is never retried; network errors and 5xx are retried up to 2 more times.

### 1.4 Dates and ids
- Calendar dates (`start_date`, `end_date`) are sent as `YYYY-MM-DD`. The frontend also accepts a full ISO datetime back and uses only the first 10 characters.
- Timestamps (`archived_at`) are ISO 8601 strings, e.g. `2025-03-31T10:00:00Z`.
- Ids may be numbers or strings; the frontend compares them as strings.

### 1.5 Multipart uploads (course modules)
`POST /api/courses/:id/modules` and `PUT /api/courses/:id/modules/:moduleId` send `FormData` with:

| Field | When | Value |
|---|---|---|
| `title` | always | text |
| `material_type` | always | `PDF` or `VIDEO_LINK` |
| `file` | `PDF` on create; on edit **only when replacing** the file | the PDF file |
| `material_url` | `VIDEO_LINK` | full `http://` or `https://` URL |

On edit of a PDF module with no new `file`, keep the existing file.

---

## 2. Endpoints

Every Super Admin endpoint below must refuse other roles. The mock returns `403 FORBIDDEN` "Only a Super Admin can do this."

### 2.1 Auth: Epic 1 (ELAM-99 Authentication UI)

| Method and path | Used by | Who | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|---|
| `POST /api/auth/login` | Login page, ELAM-100 | anyone | `{ role: "STUDENT"\|"TRAINER"\|"SUPER_ADMIN", email: string, password: string }`, all required | `{ token: string, user: User }` | 401 `AUTH_INVALID_CREDENTIALS` (wrong email or password; mock adds `details.attempts_left`). 403 `AUTH_ACCOUNT_INACTIVE` (deactivated). 423 `AUTH_ACCOUNT_LOCKED` (5 failed attempts). 403 `AUTH_ROLE_MISMATCH` (password right, role wrong). | Endpoint named in Jira; the `role` field and `AUTH_ROLE_MISMATCH` are **assumed (please confirm)** |
| `POST /api/auth/change-password` | First-login password change, ELAM-101 | logged in | `{ current_password: string, new_password: string }`, both required | `{ user: User }` (with `is_first_login: false`) | 400 `INVALID_CURRENT_PASSWORD` (mock); 401 if not signed in | Endpoint named in Jira; **body assumed (please confirm, see ELAM-94)** |
| `POST /api/auth/forgot-password` | Forgot password, ELAM-102 | anyone | `{ email: string }` | `null` | none expected. The UI shows the same "if an account exists…" message either way, so don't reveal whether the email exists. | Named in Jira |
| `POST /api/auth/reset-password` | Reset password, ELAM-103 | anyone (token from email link `/reset-password?token=…`) | `{ token: string, new_password: string }` | `null` | 400 `RESET_TOKEN_INVALID` (unknown or used token). 400 `RESET_TOKEN_EXPIRED` (expired token). Any other code shows the `message`. | Endpoint named in Jira; **codes assumed (please confirm)** |

After login the frontend routes by `user.role`: `SUPER_ADMIN` → `/admin`, `TRAINER` → `/trainer`, `STUDENT` → `/student`. If `user.is_first_login` is true it routes to `/change-password` first.

### 2.2 Programs: ELAM-91 (API ELAM-90)

| Method and path | Used by | Who | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|---|
| `GET /api/programs` | Programs list, ELAM-109 | Super Admin | none (all programs, active and archived). The ELAM-109 search (name, sponsor, branches, certificate template) and the Active/Archived filter run in the browser and are kept in the page URL (`?q=&status=`); the search can move to a server-side `?q=` later | `Program[]` | — | **Assumed (please confirm)** |
| `POST /api/programs` | Create program, ELAM-110 | Super Admin | `ProgramInput` (§3) | `Program` | 400 `VALIDATION_ERROR` | Named in Jira |
| `PUT /api/programs/:id` | Edit program, ELAM-111 | Super Admin | `ProgramInput` | `Program` | 409 `ENTITY_ARCHIVED` (archived programs can't be edited); 404 | Named in Jira |
| `DELETE /api/programs/:id` | Delete, ELAM-112 | Super Admin | none | `null` | 409 `ENTITY_HAS_ACTIVE_BATCHES`; 409 `ENTITY_HAS_LINKED_RECORDS`; 409 `ENTITY_HAS_CLOSED_BATCHES_ARCHIVE_ONLY`; 404 | Named in Jira |
| `PATCH /api/programs/:id/archive` | Archive, ELAM-112 | Super Admin | none | `Program` (now `ARCHIVED`) | 409 `ENTITY_ARCHIVED` (already archived); 409 `ENTITY_HAS_ACTIVE_BATCHES`; 409 `CERTIFICATE_GENERATION_IN_PROGRESS`; 404 | Named in Jira |
| `PATCH /api/programs/:id/reactivate` | Reactivate, ELAM-112 | Super Admin | none | `Program` (now `ACTIVE`) | 404 | Named in Jira |

### 2.3 Institutions: ELAM-10 (API ELAM-9)

| Method and path | Used by | Who | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|---|
| `GET /api/institutions` | Institutions list, ELAM-41 | Super Admin | none (all, active and archived) | `Institution[]` | — | **Assumed (please confirm)** |
| `POST /api/institutions` | Create, ELAM-42 | Super Admin | `InstitutionInput` (§3) | `Institution` | 409 `INSTITUTION_CODE_ARCHIVED` with `details: { institution_id, name }` (code belongs to an archived institution, so the UI offers Reactivate). 409 `DUPLICATE_INSTITUTION_CODE` (any other 409 on create shows "An institution with this code already exists"). | Endpoint named in Jira; **codes assumed (please confirm)** |
| `PUT /api/institutions/:id` | Edit, ELAM-116 | Super Admin | `InstitutionInput` | `Institution` | 409 `ENTITY_ARCHIVED`; 409 `DUPLICATE_INSTITUTION_CODE` (shown on the Code field); 404 | Named in Jira |
| `DELETE /api/institutions/:id` | Delete, ELAM-117 | Super Admin | none | `null` | 409 `ENTITY_HAS_ACTIVE_BATCHES`; 409 `ENTITY_HAS_CLOSED_BATCHES_ARCHIVE_ONLY`; 404 | Named in Jira |
| `PATCH /api/institutions/:id/archive` | Archive, ELAM-117 | Super Admin | none | `Institution` | 409 `ENTITY_ARCHIVED`; 409 `ENTITY_HAS_ACTIVE_BATCHES`; 409 `CERTIFICATE_GENERATION_IN_PROGRESS` | Named in Jira |
| `PATCH /api/institutions/:id/reactivate` | Reactivate (row action, and the archived-code offer), ELAM-117 | Super Admin | none | `Institution` | 404 | Named in Jira |

### 2.4 Courses and modules: ELAM-12 (API ELAM-11)

| Method and path | Used by | Who | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|---|
| `GET /api/courses` | Course list, ELAM-45; course dropdown in the batch form | Super Admin | none (published and unpublished) | `Course[]` | — | **Assumed (please confirm)** |
| `POST /api/courses` | Create course, ELAM-46 | Super Admin | `{ title: string, description: string }`; description may be `""` | `Course` (`is_published: false`, `module_count: 0`); the UI then opens `/admin/courses/<id>` | 400 `VALIDATION_ERROR` | Named in Jira |
| `GET /api/courses/:id` | Course Builder, ELAM-127 | Super Admin | none | `CourseDetail` (course plus `modules[]`) | 404 (shows "Course not found") | Named in Jira |
| `PUT /api/courses/:id` | Edit details, ELAM-129 | Super Admin | `{ title, description }` | `Course` | 400 `VALIDATION_ERROR`; 404. **Must not change `is_published`.** | **Assumed (please confirm)** |
| `DELETE /api/courses/:id` | Delete course, ELAM-130 | Super Admin | none | `null` | 409 `COURSE_IN_USE` (a batch uses it) with `details: { count, batches }`; 404 | **Assumed (please confirm)** |
| `PATCH /api/courses/:id/publish` | Publish, ELAM-130 | Super Admin | none | `Course` (`is_published: true`) | 400 `COURSE_HAS_NO_MODULES` (needs at least 1 module); 404 | Named in Jira |
| `POST /api/courses/:id/modules` | Add module, ELAM-127 / ELAM-128 | Super Admin | multipart (§1.5) | `CourseModule` (appended at the end) | 400 `VALIDATION_ERROR` (missing title or file, bad URL, bad type); 404 | Named in Jira |
| `PUT /api/courses/:id/modules/:moduleId` | Edit module, ELAM-129 | Super Admin | multipart (§1.5); `file` only when replacing | `CourseModule` | 400 `VALIDATION_ERROR`; 404 | **Assumed (please confirm)** |
| `DELETE /api/courses/:id/modules/:moduleId` | Delete module, ELAM-130 | Super Admin | none | `null`; the remaining modules are renumbered | 409 `MODULE_HAS_PROGRESS` (students have started it); 404 | **Assumed (please confirm)** |
| `PATCH /api/courses/:id/modules/order` | Reorder (drag or arrows), ELAM-127 | Super Admin | `{ module_ids: Id[] }`, every module of the course exactly once, in the new order | `null` | 400 `VALIDATION_ERROR` (list doesn't match the course's modules, or includes a module that no longer exists). The UI rolls the list back and shows the message. | **Path and body assumed (please confirm)** |

### 2.5 Batches: ELAM-14 (API ELAM-13)

| Method and path | Used by | Who | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|---|
| `GET /api/batches` | Batch list, ELAM-49 | Super Admin | none (search and filters run in the browser today) | `Batch[]` | — | **Assumed (please confirm)** |
| `GET /api/batches?program_id=:id` | Users › Browse by Program: institutions and batches of one program (ELAM-322, 323) | Super Admin | query `program_id` | `Batch[]` of that program. **The frontend also filters by `program_id` in the browser**, in case the server ignores the parameter. The institutions level is built from these batches (one card per `institution_id`, with the batch count within the program); code, district and state come from `GET /api/institutions` | — | **Assumed by frontend — please confirm** |
| `GET /api/batches/:id` | Batch detail page | Super Admin | none | `Batch`. **Epic 5 (assumed):** also `can_close?`, `close_blocked_reason?`, `closed_at?` (§2.15). **Demo fixes (assumed):** also `can_edit?` and `can_delete?` (false once closed; see §5.10) | 404 (shows "Batch not found") | Named in Jira |
| `POST /api/batches` | Create batch, ELAM-50 | Super Admin | `BatchInput` (§3) | `Batch` with a server-generated `batch_code`, `status: "ACTIVE"`, `student_count: 0` | 400 `VALIDATION_ERROR` (missing pick; end date not after start); 409 `ENTITY_ARCHIVED_FOR_NEW_BATCH` (archived program or institution) | Named in Jira |
| `PUT /api/batches/:id` | Edit batch, ELAM-134 | Super Admin | `BatchInput` (never `batch_code`) | `Batch` (same `batch_code`) | same as create, but keeping the batch's **existing** archived program/institution is allowed; **409 `BATCH_CLOSED`** (closed batch — the UI disables Edit; see §5.10); 404 | Named in Jira |
| `DELETE /api/batches/:id` | Delete batch, ELAM-135 | Super Admin | none | `null` | **409 `BATCH_CLOSED`** (closed batch, checked first — the UI hides Delete; see §5.10); 409 `BATCH_HAS_RECORDS` (has students, attendance or results); 404 | Named in Jira |

### 2.6 Users: ELAM-139 (API ELAM-138)

Every row here is **Assumed by frontend — please confirm**: the ticket names the screens, not the exact shapes.

| Method and path | Used by | Who | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|---|
| `GET /api/users` | User directory, ELAM-164–166 | Super Admin | query (all optional): `q` (name or email, contains, case-insensitive), `role` (`SUPER_ADMIN`/`TRAINER`/`STUDENT`), `is_active` (`true`/`false`), `is_locked` (`true`/`false`), `email_status` (`PENDING`/`SENT`/`FAILED`/`NONE` = not sent yet), `page` (from 1), `limit` (10, 20 or 50 from the directory; 100 for the trainer list) | `{ items: User[], total, page, limit }`. A plain `User[]` is also accepted and treated as one page | — | **Assumed by frontend — please confirm** |
| `GET /api/users?role=TRAINER&is_active=true&limit=100` | Trainer dropdown in the batch form, ELAM-50 / ELAM-134 | Super Admin | as above | same paged shape (or a plain array); only `id`, `full_name`, `email`, `is_active` are read. When editing a batch whose trainer is now inactive, the UI adds that trainer back from the batch's own `trainer_id` / `trainer_name` | — | **Assumed by frontend — please confirm** |
| `GET /api/users?email_status=FAILED&page=1&limit=1` | "N invites failed" chip | Super Admin | as above | only `total` is read | — | **Assumed by frontend — please confirm** |
| `GET /api/users/:id` | Details view (ELAM-167) and edit pre-fill (ELAM-169) | Super Admin | none | `User` | 404 (shows "User not found") | **Assumed by frontend — please confirm** |
| `POST /api/users` | Create user, ELAM-168 | Super Admin | `UserInput` (§3). `year`, `branch`, `gender` only when `role` is `STUDENT` | `User` (the new user; the UI expects `is_first_login: true` and an `email_status`) | 400 `VALIDATION_ERROR` with `details.fields: { <field>: message }` (shown on each field); 409 `USER_EMAIL_EXISTS` (shown on the email field, also when `details.field = "email"`); 409 `USER_PHONE_EXISTS` (phone field) | **Assumed by frontend — please confirm** |
| `PUT /api/users/:id` | Edit user, ELAM-169 | Super Admin | `UserInput`; never sends `is_active`, `is_locked`, `is_first_login`, `email_status`, password or attempt fields | `User` | same as create; 403 when changing your own role (the UI also locks the field); 404 | **Assumed by frontend — please confirm** |
| `PATCH /api/users/:id/deactivate` | Deactivate, ELAM-170 | Super Admin | none | `User` with `is_active: false` (the user stays in the list) | 403 `CANNOT_DEACTIVATE_SELF`; 409 `USER_INACTIVE` (already inactive); 403 `FORBIDDEN`; 404. The dialog shows `message` | **Assumed by frontend — please confirm** |
| `GET /api/batches/:id/roster` | Users › Browse by Program › batch roster (ELAM-324) | Super Admin | none | `BatchRoster` (§3): `{ batch: Batch, trainers: User[], students: User[] }`. **Super Admins never appear.** A student enrolled in several batches is listed in each batch's roster. Lists are shown as sent (the UI searches the students by name/email in the browser) | 404 → "Batch not found" with a link up one level (also when the batch isn't in the program/institution in the URL); 500 → error with Retry | **Assumed by frontend — please confirm** (alternative the mock also supports: `GET /api/users?batch_id=:id`, the same paged shape as the directory — not used by the UI) |
| `POST /api/users/:id/resend-invite` | Resend invite, ELAM-174 | Super Admin | none | `User` (or at least `{ email_status }`). If `email_status` comes back `FAILED`, the dialog says the email couldn't be delivered | 409 `USER_INACTIVE`; 404 | **Assumed by frontend — please confirm** |

### 2.7 Student CSV import: ELAM-137 (API ELAM-136)

| Method and path | Used by | Who | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|---|
| `POST /api/batches/:id/import-students` | Uploader on the batch page, ELAM-148–154 | Super Admin | `multipart/form-data`, one field `file` (a `.csv`, up to **5 MB, assumed**). Columns `full_name,email,phone,year,branch,gender` | `ImportResult` (§3). Counts are shown exactly as sent | 400 `CSV_MISSING_COLUMNS` (`details.missing: string[]` is listed to the user); 400 `CSV_EMPTY` (empty or header only); 409 `BATCH_CLOSED`; 404; 5xx. All of these show an error box with Retry, never row results | Path named in Jira; **response shape and codes assumed — please confirm** |
| `GET <error_csv_url>` | "Download rejected and duplicate rows", ELAM-153 | Super Admin | sent through the same client, so it carries `Authorization: Bearer <token>`. A URL starting with `/api/` is resolved against the API base; a full URL is used as is | **raw CSV body** (`text/csv`), not wrapped in `{ success, data }` | any failure shows a toast; the rest of the screen keeps working | **Assumed by frontend — please confirm** |

If `error_csv_url` is absent, the browser builds the error file itself from the non-imported rows: `row,email,full_name,reason`. The file is saved as `<batch_code>-import-errors-<YYYYMMDD-HHmm>.csv`.

### 2.8 Epic 3 conventions (trainer and student)

- **Numbers and statuses come from the server.** The frontend never recalculates `progress_pct`, `attendance_pct`, `eligibility`, `is_flagged` or any count; it only displays and sorts them. A `null` percentage is shown as "—".
- **Batch access.** A trainer may only use their own batches; a student only batches they're enrolled in. Another user's batch → **403 `BATCH_ACCESS_DENIED`** (assumed name; any 403 works). An id that doesn't exist → **404**. Both show a friendly "You don't have access to this batch" / "Batch not found" screen. A wrong role on these endpoints → 403 `FORBIDDEN` (the router already sends such users to `/403`).
- `Eligibility` = `"MEETS_REQUIREMENT" | "BELOW_REQUIREMENT" | "NOT_EVALUATED"`. `NOT_EVALUATED` when the student has no attendance records.
- `LearningBatch` = `{ id, batch_code, program_id?, program_name, institution_name, course_id?, course_title, trainer_name?, start_date, end_date, status: "ACTIVE"|"CLOSED", student_count? }` — the admin `Batch` also works.

### 2.9 Trainer: dashboard ELAM-16, attendance ELAM-22, summary ELAM-86, question bank ELAM-190

| Method and path | Used by | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|
| `GET /api/trainer/batches` | Dashboard list (ELAM-54), batch picker on every per-batch page | none | `LearningBatch[]` — the trainer's own batches only | — | Named in Jira (ELAM-202) |
| `GET /api/trainer/dashboard/summary` | Dashboard cards (ELAM-201) | none | `{ total_batches, active_batches, closed_batches, total_students }` | — | Path named in Jira; **field names assumed — please confirm** |
| `GET /api/batches/:id/attendance` | Session list (ELAM-67) | none | `AttendanceSession[]` = `[{ id, batch_id, date: "YYYY-MM-DD", topic }]` (the UI sorts newest first) | 403, 404 | **Assumed by frontend — please confirm** |
| `POST /api/batches/:id/attendance` | New session (ELAM-67) | `{ date: "YYYY-MM-DD", topic }` (topic 1–200, date not in the future) | `AttendanceSession` (201) | 409 **`DUPLICATE_SESSION`** with `details.session_id` → "A session already exists for this date" + **Open it** (`DUPLICATE_ATTENDANCE_DATE` is accepted too); 409 `BATCH_CLOSED`; 400 `VALIDATION_ERROR` (`details.fields`); 403; 404 | Named in Jira (ELAM-226) |
| `GET /api/attendance-sessions/:id` | Open a session (ELAM-224) | none | `{ id, batch_id, date, topic, students: [{ student_id, full_name, email, status: "PRESENT"|"ABSENT"|null }] }` — every enrolled student, `null` = not marked | 404 `SESSION_NOT_FOUND` (assumed); 403 | **Assumed by frontend — please confirm** |
| `PUT /api/attendance-sessions/:id` | Save attendance (ELAM-225) | `{ records: [{ student_id, status: "PRESENT"|"ABSENT" }] }` — only marked students; a full replace of those students' marks | the updated session detail (the UI refetches either way) | 409 `BATCH_CLOSED`; 400 `VALIDATION_ERROR`; 403; 404 | Named in Jira (ELAM-226) |
| `GET /api/batches/:id/attendance-summary` | Trainer summary (ELAM-233–236) | none | `{ batch, min_attendance_pct, total_sessions, average_attendance_pct?, students: [{ student_id, full_name, email, present, absent, total_recorded, attendance_pct: number|null, eligibility, is_flagged }] }`. `average_attendance_pct` is shown only when sent | 403, 404 | Named in Jira (ELAM-237); `average_attendance_pct` optional |
| `GET /api/batches/:id/questions` | Question list (ELAM-249) | none | `Question[]` = `[{ id, question_text, option_a, option_b, option_c, option_d, correct_option: "A"|"B"|"C"|"D", created_at? }]` (newest first) | 403, 404 | Named in Jira (ELAM-251) |
| `POST /api/batches/:id/questions` | Add question (ELAM-248/250) | `{ question_text, option_a, option_b, option_c, option_d, correct_option }`, all trimmed | `Question` (201); the UI puts it at the top at once, then refetches | 400 `VALIDATION_ERROR` with `details.fields` (e.g. missing option); 409 `BATCH_CLOSED` (the UI also disables the form on closed batches — assumed rule); 403; 404 | Named in Jira (ELAM-251) |

### 2.10 Student: dashboard ELAM-18, course learning ELAM-20, own attendance ELAM-86

| Method and path | Used by | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|
| `GET /api/student/enrollments` | Dashboard batches (ELAM-58, 208) and, since Epic 5, the Certificates section (ELAM-31) | none | `[{ batch: LearningBatch, program: { id?, name }, progress_pct?: number|null, attendance_pct?: number|null, min_attendance_pct?, eligibility?, certificate?: BatchCertificate|null }]`. Missing `progress_pct` / `eligibility` → "Not available yet". `certificate` (§2.15, §3) null or missing → "Available after the batch is closed" | — | Path named in Jira (ELAM-210); **per-batch fields assumed** |
| `GET /api/student/dashboard/summary` | Cards (ELAM-59) | none | `{ total_programs, total_batches, active_batches, closed_batches }`. **Epic 5: `certificates` is no longer read** (it was a placeholder list); certificates come from each enrollment's `certificate`. **`upcoming_tests` is no longer read** either: upcoming tests come from `GET /api/student/tests` (§2.13) | — | Path named in Jira |
| `GET /api/student/batches/:id/course` | Course learning (ELAM-62, 63, 217) | none | `{ batch, course: { id, title, description, is_published? }, modules: [{ id, title, sequence_order, material_type: "PDF"|"VIDEO_LINK"|null, material_url: string|null, materials?: [{ type, url, title? }], completed }], progress_pct, completed_count?, total_modules? }`. Modules in server order. `materials` (several per module) wins over the single `material_type`/`material_url` | 409 **`COURSE_NOT_PUBLISHED`** (assumed; `course.is_published: false` is handled the same) → "This course isn't published yet"; 403 (not enrolled); 404 | Named in Jira (ELAM-218); `materials`, counts and the not-published code assumed |
| `POST /api/student/modules/:id/complete` | Mark as complete (ELAM-216) | none | `{ module_id, completed: true, progress_pct, completed_count?, total_modules? }`. Must be idempotent: a second call returns the same | 403; 404; 409 `COURSE_NOT_PUBLISHED` | Named in Jira (ELAM-218) |
| `GET /api/student/batches/:id/attendance-summary` | My attendance (ELAM-241) and dashboard | none | `{ batch, min_attendance_pct, present, absent, total_recorded, attendance_pct: number|null, eligibility, sessions?: [{ date, topic, status: "PRESENT"|"ABSENT"|null }] }` | 403; 404 | Named in Jira (ELAM-237); `sessions` optional |

### 2.11 Material links the viewer understands (ELAM-215)

- `PDF`: shown inline in `<object type="application/pdf">` with **Open in new tab** and **Download**. The UI first checks the link can be reached; if not (or it's not a PDF), it shows a fallback with the same two buttons. Cross-site PDFs need CORS or are only checked for "reachable".
- `VIDEO_LINK`: `https://` YouTube (`watch?v=`, `youtu.be/`, `/embed/`, `/shorts/`) → `youtube-nocookie.com/embed/<id>`; Vimeo (`vimeo.com/<id>`) → `player.vimeo.com/video/<id>`. Any other link → an "Open resource" card (`target="_blank" rel="noopener noreferrer"`).
- No material → "This module has no learning material yet."

### 2.12 Admin dashboard and reports: ELAM-179 (API ELAM-178; older spec ELAM-31, ELAM-84, ELAM-85)

Everything in this section is **Assumed by frontend — please confirm.** Super Admin only; other roles → 403 `FORBIDDEN`.

| Method and path | Used by | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|
| `GET /api/admin/reports` | `/admin` KPI cards (no filters) and `/admin/reports` metric cards and breakdown | Query `program_id?`, `institution_id?` (left out = all) | `Report` (§3): `{ total_programs, total_batches, total_students, avg_attendance_pct, completion_pct, certification_rate_pct, rows?, generated_at? }` | 403; 500 → the section shows its error with Retry | **Assumed by frontend — please confirm** |
| `GET /api/admin/reports/export.csv` | **Export CSV** on `/admin/reports` | Same query as above | **Not wrapped**: the CSV file itself, `Content-Type: text/csv; charset=utf-8`, with `Content-Disposition: attachment; filename="…"` (and `Access-Control-Expose-Headers: Content-Disposition`). The mock sends UTF-8 with a BOM: first the six metrics (header `program, institution, total_programs, total_batches, total_students, avg_attendance_pct, completion_pct, certification_rate_pct` and one row, the same numbers as `GET /api/admin/reports` for the same filters), a blank line, then the per-batch columns `batch_code, program, institution, students, attendance_pct, completion_pct, certification_pct` (Epic 5 added the metrics block) | Any error → toast "Export didn't work" with **Retry**. A JSON body (even with status 200) is refused: "The server didn't send a CSV file" | **Assumed by frontend — please confirm** |
| `GET /api/batches` | `/admin` Recent batches (the UI sorts by `start_date`, newest first, and shows 5) | none | `Batch[]` (§2.5) | 500 → section error with Retry | Same endpoint as the Batches page |
| `GET /api/users?email_status=FAILED&page=1&limit=1` | `/admin` "N invites failed" | — | `{ items, total, page, limit }`; only `total` is read | 500 → section error with Retry | Same endpoint as the user directory (§2.6) |

- **Every number is shown as sent.** `0` is shown as 0; a missing or `null` value is shown as "—". Percentages are never recalculated or averaged in the browser; the breakdown table only sorts and searches the server's `rows`.
- **`rows` is optional.** Without it the page shows the cards and "A breakdown by batch isn't available for this report."
- **No data:** `total_batches: 0` and empty or missing `rows` → "No data for this filter".
- **Download (changed in Epic 5, ELAM-439):** the frontend calls the export through `getFile` (API client, so the `Authorization` header is sent; JSON error bodies read as normal errors) and saves it under the **`Content-Disposition` file name**. If that header is missing or can't be read, the fallback is `edunet-report-<yyyy-mm-dd>[-<program>][-<institution code>].csv` (slugified, local date; parts left out when not filtered). Before Epic 5 the name was always made in the browser (`edunet-report-<program|all>-<institution|all>-<YYYYMMDD-HHmm>.csv`).
- **Percentages** are shown exactly as sent (`58.25` → "58.25%"); before Epic 5 the cards rounded to one decimal in the browser.
- **Filters:** the program and institution lists come from `GET /api/programs` and `GET /api/institutions` and include archived records (marked "(archived)"), so past results can still be reported.

### 2.13 Assessments: tests (ELAM-192 UI / API ELAM-191), test taking (ELAM-194 UI / API ELAM-192), results (ELAM-195 UI / API ELAM-193), retakes (ELAM-196 UI)

> **Jira mix-up:** the ticket titled "Build Test Creation and Scheduling UI" (ELAM-192) carries the backend attempt-lifecycle description and subtasks 261–269, and "Build Student Test Taking UI" (ELAM-194) carries the Epic 4 capstone project-config API (275–279). The frontend was built to the ticket **titles**, using the API specs in ELAM-191, 192 and 193.

**Rules the frontend relies on.** The server decides scores, pass/fail, eligibility, retake eligibility, time left and grading; the browser never recalculates them and shows numbers as sent (`null` → "—"). The student side never receives correct answers, and no student response may contain `correct_option` (the attempt's questions carry only `id`, `text`, `options`). Batch access as in §2.8; a test or attempt that belongs to someone else → **403 `TEST_ACCESS_DENIED`** (assumed name; any 403 works), unknown id → 404.

**Trainer**

| Method and path | Used by | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|
| `GET /api/batches/:id/tests` | Tests list (ELAM-311) | none | `TrainerTest[]` (§3): `{ id, title, question_count, total_marks?, duration_minutes, open_at, close_at, status }`. **`status` is SCHEDULED / OPEN / CLOSED and is shown exactly as sent** — the browser never works it out (a missing status shows "—") | 403, 404 | Named in Jira (ELAM-191); `status` always being sent and `total_marks` assumed |
| `POST /api/batches/:id/tests` | Create in the 3-step dialog (ELAM-312–316) | `{ title (1–150), duration_minutes (5–300), open_at, close_at, question_count, question_ids, total_marks? }` — ISO date-times; close after open; open not in the past. **Both `question_count` and `question_ids` are sent** (`question_count` = number of ids); `total_marks` only when the trainer fills it in (positive whole number) | `TrainerTest` (201) with its server `status`. **There is no draft and no publish step: the test is live from creation** and students see it from `open_at` | 400 `VALIDATION_ERROR` with `details.fields` → each message on its step (title/duration/total_marks → step 1, question_ids/question_count → step 2, open_at/close_at → step 3; **the window must sit inside the batch dates**: `fields.open_at` "The test can't open before the batch starts (YYYY-MM-DD).", `fields.close_at` "The test must close by the end of the batch (YYYY-MM-DD)." — batch dates are IST calendar days, start 00:00 to end 23:59:59; the form checks the same rule first); 400 **`INSUFFICIENT_BANK_QUESTIONS`** → step 2: with `details { required: 3, selected, available }` "A test needs at least 3 questions. You've chosen 2 — choose 1 more.", or with `details { required, available }` and required > available "This test needs N questions but the bank has M" + **Add questions**; 409 `BATCH_CLOSED`; 403; 404; anything else → "Couldn't create the test" (no raw code) | Named in Jira (ELAM-191). **`question_ids`, `total_marks`, the `open_at`/`close_at` names and the minimum of 3 questions are assumed** |
| ~~`PATCH /api/tests/:id/publish`~~ | **Removed (ELAM-192 rework).** No screen, helper or mock calls it any more; tests are published on creation | — | — | — | Removed |
| `GET /api/trainer/tests/:id/results` | Trainer results (ELAM-282, 283) | none | `TrainerTestResults` (§3): `{ test, pass_pct, students: [{ student_id, full_name, email, attempts_used, best_score_pct, passed, last_attempt_at }], summary? }` | 403, 404 | Named in Jira (ELAM-193). **`summary { passed, failed, not_attempted }` assumed** — without it the badges are counted for display |
| `GET /api/batches/:id/questions` | Bank size link, and the question checklist in step 2 of the create dialog (text + options A–D; search in the browser). An empty bank → "Add questions first" with a link to the bank | — | §2.9 | — | Named in Jira (ELAM-251) |

**Student**

| Method and path | Used by | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|
| `GET /api/student/tests` | `/student/tests` and the dashboard's upcoming tests (labels Upcoming / Available / Ongoing only) | none | `StudentTest[]` (§3): test facts + `total_marks?` + **`test_status` (SCHEDULED / OPEN / CLOSED) + `attempt_status` (IN_PROGRESS / SUBMITTED / null)** + attempt status (`attempts_used`, `max_attempts`, `best_score_pct`, `passed`, `pass_pct`, `can_retake`, `retake_reason`, `in_progress_attempt_id`) | — | **Assumed by frontend — please confirm** |
| `GET /api/student/tests/:id` | Start page (ELAM-194) | none | one `StudentTest` | 403, 404 | **Assumed by frontend — please confirm** |
| `POST /api/tests/:id/start` | Start and Retake (ELAM-194, 288) | none | `Attempt` (§3), 201: `{ attempt_id, attempt_number, started_at, duration_minutes, deadline_at?, server_time, questions: [{ id, text, options: { A, B, C, D } }], saved_answers? }` | **409 `BATCH_CLOSED`** (batch closed — checked first; see §5.10); 409 `TEST_NOT_OPEN` (`details.opens_at`); 409 `TEST_CLOSED`; 409 `ATTEMPT_IN_PROGRESS` (`details.attempt_id` → **Resume**); 403 `ATTENDANCE_BELOW_REQUIREMENT` (`details.attendance_pct`, `min_attendance_pct`); 409 `TEST_ALREADY_PASSED` (assumed); 409 `NO_ATTEMPTS_LEFT` (`details.attempts_used`, `max_attempts`); 500 → Retry | Named in Jira (ELAM-192). **`server_time` and `deadline_at` assumed**; status codes and `details` names assumed |
| `GET /api/test-attempts/:id` | Runner: resume after refresh or Resume | none | `Attempt` + `status` (IN_PROGRESS / SUBMITTED / AUTO_SUBMITTED); after submit `questions` is empty | 403, 404 | **Assumed by frontend — please confirm** |
| `PATCH /api/test-attempts/:id/autosave` | Runner: every 30 s and ~1.5 s after a change, never two at once, backoff on failure | `{ answers: [{ question_id, selected_option: "A"|"B"|"C"|"D" }] }` — the full current set | `{ saved_at? }` | **409 `BATCH_CLOSED`** → the runner stops, toasts "This batch is closed. Tests can no longer be taken." and returns to the test page; 409 `ATTEMPT_TIME_EXPIRED` → "Time is up — your last saved answers were submitted" → results; network / 5xx → "Offline — will retry" | Named in Jira (ELAM-192) |
| `POST /api/test-attempts/:id/submit` | Submit after a confirm; auto-submit at 00:00 | `{ answers: [...] }` (same shape) | `{ attempt_id, status, submitted_at }` | **409 `BATCH_CLOSED`** (as autosave); 409 **`ATTEMPT_TIME_EXPIRED`** → same message → results; 409 `ATTEMPT_ALREADY_SUBMITTED` (assumed) → results; 500 → toast, answers kept, can try again | Named in Jira (ELAM-192) |
| `GET /api/student/tests/:id/results` | Student results (ELAM-280, 281) and retake status (ELAM-286–289) | none | `StudentTestResults` (§3): `{ test, best_score_pct, passed, pass_pct, attempts: [{ attempt_number, score_pct, correct, total, status, submitted_at }], can_retake?, retake_reason?, attempts_used?, max_attempts?, best_attempt_number? }` | 403, 404 | Named in Jira (ELAM-193). `retake_reason` and `best_attempt_number` assumed |

**Timer.** The countdown runs to `deadline_at`, or to `started_at + duration_minutes` when `deadline_at` is missing. It is corrected for the device clock with `server_time` (offset = `server_time` − local time when the response arrived). Warnings at 5 and 1 minutes left; at 00:00 the runner locks and submits once (the mock accepts a submit up to 15 s after the deadline). The server must grade a timed-out attempt from its last autosave, once.

**Student labels (ELAM-275).** Mapped in the browser from the two server fields, with no eligibility worked out: `attempt_status` IN_PROGRESS → **Ongoing**; SUBMITTED → **Completed**; otherwise `test_status` SCHEDULED → **Upcoming**, OPEN → **Available**, CLOSED → **Closed** (a closed test the student never attempted). The trainer side keeps Scheduled / Open / Closed. Total marks are shown on the list and the start page when sent.

**"Attempt X of Y".** `X` = `attempts_used` (finished attempts), `Y` = `max_attempts`, both as sent. The mock uses `max_attempts = 1 + program.max_retakes` and pass = best score ≥ `program.pass_pct`.

### 2.14 Capstone project: setup (ELAM-25 UI / API ELAM-24), participation (ELAM-27 UI / API ELAM-26), submission (ELAM-333 UI / API ELAM-87), trainer review (ELAM-351 UI / API ELAM-342)

**Rules the frontend relies on.** The program's project rules (`project_mode` SOLO / TEAM / BOTH, `max_team_size` including the leader, `project_required`) come from the server and are **read-only on every Epic 4 screen**; only the Super Admin changes them (Programs). The server is the authority for eligibility, permissions, deadlines and review status: the browser only shows feedback and hides actions (for example it hides the upload box when `can_submit` / `can_resubmit` are false and shows `reason`). Scores are shown exactly as sent. Batch access as in §2.8 (another trainer's batch / a batch the student isn't in → 403, unknown → 404). Dates are ISO 8601 date-times; the deadline is sent as UTC (`toISOString()`) and shown in the browser's time zone.

| Method and path | Used by | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|
| `PATCH /api/batches/:id/project-config` | Project setup (ELAM-295) | `{ project_title (1–150), project_brief (1–5000), project_deadline }`, plus `allow_solo` in a BOTH program (**changed — see §2.16**) — the rules are never sent | the batch's project fields: `{ project_title, project_brief, project_deadline, project_rules? }` (the form refills from them) | 400 `VALIDATION_ERROR` with `details.fields` (each under its field); 400 **`DEADLINE_OUT_OF_RANGE`** (deadline outside the batch start–end; shown under the deadline); 409 `BATCH_CLOSED`; 403; 404 | **Named in Jira** (ELAM-24; the API subtasks 275–279 sit under ELAM-194 — see the §2.13 note). Response shape and `DEADLINE_OUT_OF_RANGE` **assumed** |
| `GET /api/trainer/batches`, `GET /api/student/enrollments` | Load the saved project into the form and the student page header | none | each batch also carries `project_title?`, `project_brief?`, `project_deadline?`, `project_rules? { project_mode, max_team_size, project_required }` (null when not set up) | as §2.9 / §2.10 | **Assumed by frontend — please confirm** (or name a `GET /api/batches/:id/project-config`) |
| `GET /api/batches/:id/my-team` | Student participation (ELAM-307) | none | `MyTeam` (§3): `{ mode: "TEAM" \| "SOLO" \| null, team?: { id, team_code, leader_id, members: [{ student_id, full_name, email, role: "LEADER" \| "MEMBER" }] } }` — `mode: null` = not registered; plus `project_mode, allow_solo, solo_allowed, team_allowed` (**added — see §2.16**) | 403, 404 | **Named in Jira** (ELAM-26); shape **assumed** |
| `GET /api/batches/:id/available-students` | Team builder list (searched in the browser) | none | `[{ student_id, full_name, email, year?, branch? }]` — batchmates not yet in a team or solo, never the caller, never inactive students | 403, 404 | **Named in Jira** (ELAM-26); shape **assumed** |
| `POST /api/batches/:id/teams` | Create team (ELAM-306) | `{ member_ids: [...] }` — only the picked batchmates; the caller becomes the leader | `{ mode: "TEAM", team }` (201). Team code `<PROGRAM PREFIX>-T-<4 digits>`, e.g. `S4F-T-0003` | 400 `VALIDATION_ERROR` (no members); 400 **`TEAM_SIZE_EXCEEDED`** (members + leader > `max_team_size`); 400 **`STUDENT_NOT_IN_BATCH`**; 409 **`ALREADY_IN_TEAM`** (caller or a pick already registered); 409 **`TEAM_NOT_ALLOWED`** (SOLO program); 409 **`PROJECT_NOT_CONFIGURED`**; 409 `DEADLINE_PASSED`; 409 `BATCH_CLOSED` | **Named in Jira** (ELAM-26). Body field `member_ids`, status codes and the code format **assumed** |
| `POST /api/batches/:id/solo` | Participate solo, after a confirm (ELAM-304) | none | `{ mode: "SOLO", team: null }` (201) | 409 **`SOLO_NOT_ALLOWED`** (TEAM program); 403 **`SOLO_NOT_ALLOWED`** when `solo_allowed` is false in a BOTH program (**added — see §2.16**); 409 `ALREADY_IN_TEAM`; 409 `PROJECT_NOT_CONFIGURED`; 409 `DEADLINE_PASSED`; 409 `BATCH_CLOSED` | **Named in Jira** (ELAM-26); response **assumed** |
| `DELETE /api/teams/:id/members/:studentId` | Leader removes a member, after a confirm | none | the updated team (or `MyTeam`) | 403 **`NOT_TEAM_LEADER`**; 409 **`CANNOT_REMOVE_LEADER`**; 404 | **Named in Jira** (ELAM-26); codes **assumed** |
| `GET /api/batches/:id/my-submission` | Student submission section (ELAM-340) | none | `MySubmission` (§3): `{ mode, team_code?, submission: SubmissionVersion \| null, history?: SubmissionVersion[] (earlier versions), deadline, can_submit?, can_resubmit?, reason? }` | 403, 404 | **Named in Jira** (ELAM-87); shape incl. `history`, `can_submit`, `can_resubmit`, `reason` **assumed** |
| `POST /api/teams/:id/submit` | Team leader submits (ELAM-335–338) | multipart with one `file` (.pdf, .ppt, .ipynb, .py, .zip; ≤ 20 MB) **or** JSON `{ repo_url }` (`https://github.com/<owner>/<repo>`) | `MySubmission` (201) | 403 **`NOT_TEAM_LEADER`**; 409 **`DEADLINE_PASSED`**; 409 **`ALREADY_APPROVED`**; 409 `RESUBMIT_NOT_ALLOWED` (latest isn't NEEDS_CHANGES); 400 **`INVALID_FILE`** (type, size, empty; the message is shown under the file); 400 **`INVALID_REPO_URL`**; 409 `BATCH_CLOSED` | **Named in Jira** (ELAM-87 subtask 325); field names `file` / `repo_url` and the response **assumed** |
| `POST /api/batches/:id/project/submit` | Solo student submits | same as above | `MySubmission` (201) | as above; a team member gets 403 `NOT_TEAM_LEADER`; an unregistered student 409 `NOT_REGISTERED` (assumed) | **Named in Jira** (ELAM-87 subtask 331); body and response **assumed** |
| `GET <file_url>` (mock: `/api/project-files/:versionId`) | Download, and open a PDF in a new tab | none; sent through the API client **with** the `Authorization` header, as a blob | the file bytes | 403, 404 | **Assumed by frontend — please confirm** (signed URL instead?) |
| `GET /api/batches/:id/project-submissions?status=` | Trainer list (ELAM-352) | optional `status` (the UI loads all and filters in the browser so the chips can show counts) | `[{ id, kind: "TEAM" \| "SOLO", team_code?, leader_name?, student_name?, version, submitted_at, status, score? }]` — the latest version per team / solo student | 403, 404 | **Assumed by frontend — please confirm** |
| `GET /api/project-submissions/:id` | Trainer details panel (ELAM-353–355) | none | `SubmissionDetail` (§3): the latest version + `kind`, `team_code`, `leader`, `members[]` or `student`, `history[]` (earlier versions with their reviews), `score_min?`, `score_max?` | 403, 404 | **Assumed by frontend — please confirm** |
| `POST /api/project-submissions/:id/review` | Review with a confirm (ELAM-356–358) | `{ score (decimals allowed), feedback, status: "APPROVED" \| "NEEDS_CHANGES", version }` — `version` = the version the trainer looked at; feedback required for NEEDS_CHANGES | the updated `SubmissionDetail` | **409 `BATCH_CLOSED`** (closed batch — the UI shows "This batch is closed" instead of the form; see §5.10); 400 **`INVALID_REVIEW_STATUS`**; 400 **`SCORE_OUT_OF_RANGE`** (under the score); 400 `VALIDATION_ERROR` `details.fields.feedback`; 409 **`ALREADY_APPROVED`**; 409 **`NOT_LATEST_VERSION`** (the student resubmitted; the UI reloads the latest); 403 | **Assumed by frontend — please confirm** (incl. `version`) |

**Review statuses.** `SUBMITTED` → "Submitted", `UNDER_REVIEW` → "Under review", `NEEDS_CHANGES` → "Needs changes", `APPROVED` → "Approved". A new version after Needs changes arrives as `SUBMITTED` with `version > 1` and is labelled "Resubmitted — needs review". Approved is final: the review is read-only and the student can't resubmit.

**Resubmission.** Allowed only when the latest version is `NEEDS_CHANGES` and the deadline hasn't passed (`can_resubmit`); it adds version N+1 and keeps the earlier versions with their reviews (newest first on screen). The student confirms "This replaces your previous submission".

### 2.15 Certification: batch closure and eligibility (ELAM-29 UI / API ELAM-28), student certificates (ELAM-31 UI / API ELAM-30), public verification (ELAM-402 UI / API ELAM-88), reports check (ELAM-420 / ELAM-439, APIs ELAM-411 / ELAM-431)

**Rules the frontend relies on.** The server decides eligibility, certificate status and validity; the browser only shows what it sends (counts come from `summary`, never counted in the browser; reasons are shown with their `message`). Jira doesn't name these endpoints, so **every path and shape below is assumed by the frontend — please confirm** (questions 85–94).

| Method and path | Used by | Who | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|---|
| `GET /api/batches`, `GET /api/batches/:id` (extra fields) | Close batch button (ELAM-80) | Super Admin | — | each `Batch` may carry `can_close?: boolean`, `close_blocked_reason?: string|null`, `closed_at?: string|null`. Button shown for `ACTIVE` batches only; disabled with `close_blocked_reason` when `can_close === false`; hidden for `CLOSED` | — | **Assumed by frontend — please confirm** |
| `POST /api/admin/batches/:id/close` | Close batch, after a confirm (ELAM-81, 380) | Super Admin | none | `{ batch: { id, status: "CLOSED", closedAt }, eligibility: { status: "PENDING" | "COMPLETED" } }`. The page shows "Closed" only after this succeeds (it refetches the batch) | 409 **`BATCH_ALREADY_CLOSED`**; 422 **`BATCH_NOT_CLOSABLE`** (e.g. not started; the `message` is shown); 403; 404 | **Assumed by frontend — please confirm** |
| `GET /api/admin/batches/:id/eligibility` | Eligibility panel on a closed batch (ELAM-377–379, 381) | Super Admin | none | `EligibilityResults` (§3): `{ status: "PENDING" | "COMPLETED", summary: { evaluated, eligible, notEligible }, students: [{ studentId, name, email, status: "ELIGIBLE" | "NOT_ELIGIBLE", reasons: [{ code, message, required?, actual? }] }] }`. While `PENDING` the page polls every 5 s and shows no rows | 409 `BATCH_NOT_CLOSED` (mock); 403 → "You don't have access…"; other → error with Retry | **Assumed by frontend — please confirm** |
| `GET /api/student/enrollments` (extra field) | Certificates section (ELAM-84, 85, 389) | Student | — | each item may carry `certificate: { status: "NOT_ELIGIBLE" | "ELIGIBLE" | "ISSUED" | "REVOKED" | null, certificateUid?, issuedAt?, reasons?: [{ code, message }] }`; null / missing = batch not closed | — | **Assumed by frontend — please confirm** |
| `GET /api/student/batches/:id/certificate` | Preview and Download (ELAM-390, 391) | Student (own batch) | none; sent **with** the token as a blob (`getFile`) | **Not wrapped**: `application/pdf`, only when `ISSUED`. `Content-Disposition` gives the file name (fallback `Edunet-Certificate-<batchCode>-<certificateUid>.pdf`) | JSON error body: 404 **`CERTIFICATE_NOT_FOUND`**; 409 **`CERTIFICATE_NOT_ISSUED`**; 410 (or 409) **`CERTIFICATE_REVOKED`**; 403 → plain toast | Path from the ticket; codes **assumed** |
| `GET /api/public/verify/:certificateUid` | Public page `/verify/:certificateUid` (ELAM-403–409) | **Anyone, no token** (separate client: no `Authorization` header, no sign-in redirect on 401) | none. The page refuses IDs that aren't 1–128 of `[A-Za-z0-9_-]` without calling | `{ status: "VALID", certificate: { studentName, programName, issuedAt } }`. Not found: **404 or** `200 { status: "NOT_FOUND" }` (both handled). Any other status (e.g. `REVOKED`) → "This certificate cannot be verified" — never shown as valid. Details only shown for `VALID` | 0 / 5xx → "We couldn't check this right now" + Retry (one request per ID, no automatic retry) | **Assumed by frontend — please confirm** |
| `GET /api/admin/reports`, `GET /api/admin/reports/export.csv` | Reports and export (ELAM-420, 439) | Super Admin | query `program_id?`, `institution_id?` (left out = all) | as §2.12 | as §2.12 | **Assumed — query names please confirm** |

**Changes to earlier sections made by Epic 5** (please check they suit the backend):
1. §2.5 — `Batch` may carry `can_close`, `close_blocked_reason`, `closed_at` (new, optional).
2. §2.10 — enrollments may carry `certificate`; the summary's placeholder `certificates` list is no longer read.
3. §2.12 — the export's file name now comes from `Content-Disposition` (needs `Access-Control-Expose-Headers: Content-Disposition`), with a new fallback name; the mock CSV gained a six-metric block before the per-batch rows; percentages are shown exactly as sent.

**Files from the API.** PDFs and CSVs are fetched as blobs through the normal API instance (`getFile`): the token is sent, `{ success, data }` isn't unwrapped, a JSON error body inside the blob becomes the usual error, and a 401 still signs the user out. The browser can only read `Content-Disposition` if the response sends **`Access-Control-Expose-Headers: Content-Disposition`**.

---

### 2.16 Trainer Solo permission (Epic 4 change to ELAM-27 / ELAM-304; API ELAM-26 / ELAM-24)

**New rule from the team:** students can register Solo only after the batch's trainer has allowed it. The trainer can't override the program's mode; they can only open Solo inside a `BOTH` program.

| Program `project_mode` | Trainer setting | What students see |
|---|---|---|
| `TEAM` | none (locked: "Teams only — set by program") | Team only |
| `SOLO` | none (locked: "Solo only — set by program") | Solo only (the program rule wins) |
| `BOTH` | **`allow_solo`** switch, default **false** | false → Team only, plus a note; true → choice of Team or Solo |

**The backend decides.** `solo_allowed = mode == SOLO || (mode == BOTH && allow_solo)` and `team_allowed = mode == TEAM || mode == BOTH` are computed by the server. The frontend reads them in one helper (`getParticipationOptions()` in `src/api/projects.ts`). Only if they are missing (backend not updated yet) does it fall back to `project_mode` + `allow_solo` (missing = false) — see questions 95–96.

| Method and path | Change | Status |
|---|---|---|
| `PATCH /api/batches/:id/project-config` | Body adds **`allow_solo: boolean`**, sent only when the program mode is `BOTH` (same Save button as the brief). Trainer of this batch only (403 otherwise). For a SOLO or TEAM program: **422 `SOLO_SETTING_LOCKED`** (assumed code). Response adds `allow_solo` and `solo_participant_count` | **Assumed by frontend — please confirm** |
| `GET /api/trainer/batches` (the trainer's project config) | Each batch adds **`allow_solo: boolean`** and **`solo_participant_count: number`** (students already Solo — shown, and used for the confirm when turning Solo off). `project_rules` gives `project_mode` and `max_team_size` | **Assumed by frontend — please confirm** |
| `GET /api/student/enrollments` | Each batch adds `allow_solo` (not read for the decision; `my-team` is) | **Assumed** |
| `GET /api/batches/:id/my-team` | Adds **`{ project_mode, allow_solo, solo_allowed, team_allowed }`** | **Assumed by frontend — please confirm** |
| `POST /api/batches/:id/solo` | **403 `SOLO_NOT_ALLOWED`** when `solo_allowed` is false in a BOTH program (a TEAM program still answers 409 `SOLO_NOT_ALLOWED`, as in §2.14). The UI shows "Your trainer has turned off Solo participation for this batch", reloads `my-team` and the Solo option disappears | **Assumed** (code and status — question 97) |

**Turning Solo off.** Students already registered Solo **stay Solo** and can still submit; only new Solo registrations are blocked (question 98). If `solo_participant_count > 0`, the trainer confirms first: "N students already registered as Solo. They will stay Solo. New students won't be able to choose Solo."

**When the switch is disabled.** Closed batch (the whole form is read-only, 409 `BATCH_CLOSED`) or project deadline passed (registration is closed anyway).

**Changes to existing sections (listed as asked):**
1. §2.14 `PATCH /api/batches/:id/project-config` — was "exactly three fields"; now also `allow_solo` in a BOTH program.
2. §2.14 `GET /api/batches/:id/my-team` — adds `project_mode`, `allow_solo`, `solo_allowed`, `team_allowed`.
3. §2.14 `POST /api/batches/:id/solo` — adds 403 `SOLO_NOT_ALLOWED` for a BOTH program with Solo off.
4. §2.14 / §3 `BatchProjectFields` — adds `allow_solo` and (trainer only) `solo_participant_count`.
5. ELAM-27 / ELAM-304 described Solo as a program-level choice only; this is a new trainer-level rule (question 99).

## 3. Data models

"Reads" means the frontend displays or uses the field. "Sends" means it appears in a request body. `Id` = `number | string`.

```ts
type Role = "SUPER_ADMIN" | "TRAINER" | "STUDENT";

// Login response: { token: string; user: User }
interface User {               // reads all; sends none
  id: Id;
  full_name: string;
  email: string;
  role: Role;
  is_first_login: boolean;     // true → must change password before anything else
}

interface Program {
  id: Id;                                        // reads
  name: string;                                  // reads + sends
  sponsor: string;                               // reads + sends
  eligibility_years: number[];                   // reads + sends (1–4)
  eligibility_branches: string[];                // reads + sends
  eligibility_gender: "ANY" | "FEMALE" | "MALE"; // reads + sends
  min_attendance_pct: number;                    // reads + sends
  pass_pct: number;                              // reads + sends
  max_retakes: number;                           // reads + sends (default 1)
  project_mode: "SOLO" | "TEAM" | "BOTH";        // reads + sends
  max_team_size: number | null;                  // reads + sends (null when SOLO)
  project_required: boolean;                     // reads + sends
  cert_template_id: string;                      // reads + sends
  trainer_messaging_enabled: boolean;            // reads + sends (new programs send true)
  batch_count?: number;                          // reads (optional)
  institution_count?: number;                    // reads (optional, assumed) — Browse by Program cards
  status: "ACTIVE" | "ARCHIVED";                 // reads only
  archived_at: string | null;                    // reads only
  archived_by: string | null;                    // reads only (a display name)
}
// ProgramInput = every "sends" field above (no id, batch_count or lifecycle fields)

interface Institution {
  id: Id;                           // reads
  name: string;                     // reads + sends
  code: string;                     // reads + sends (sent uppercase)
  state: string;                    // reads + sends (Indian state or union territory name)
  district: string;                 // reads + sends
  contact_person: string;           // reads + sends
  contact_phone: string;            // reads + sends
  contact_email: string;            // reads + sends
  batch_count?: number;             // reads (optional)
  status: "ACTIVE" | "ARCHIVED";    // reads only
  archived_at: string | null;       // reads only
  archived_by: string | null;       // reads only
}
// InstitutionInput = name, code, state, district, contact_person, contact_phone, contact_email

interface Course {
  id: Id;                 // reads
  title: string;          // reads + sends
  description: string;    // reads + sends ("" allowed)
  is_published: boolean;  // reads only (changed only by /publish)
  module_count: number;   // reads only
}

interface CourseModule {             // reads all; sent as multipart (§1.5)
  id: Id;
  title: string;
  sequence_order: number;            // 1-based; the UI sorts by it
  material_type: "PDF" | "VIDEO_LINK";
  material_url: string;              // file URL for PDF, video URL for VIDEO_LINK
  file_name?: string;                // PDF only: shown as "Current: file.pdf"
  file_size?: number;                // PDF only, bytes
}

interface CourseDetail extends Course { modules: CourseModule[]; }

interface Batch {
  id: Id;                         // reads
  batch_code: string;             // reads only (server-generated, never sent)
  program_id: Id;                 // reads + sends
  program_name: string;           // reads only
  institution_id: Id;             // reads + sends
  institution_name: string;       // reads only
  course_id: Id;                  // reads + sends
  course_title: string;           // reads only
  trainer_id: Id;                 // reads + sends
  trainer_name: string;           // reads only
  start_date: string;             // reads + sends (YYYY-MM-DD)
  end_date: string;               // reads + sends (YYYY-MM-DD)
  status: "ACTIVE" | "CLOSED";    // reads only ("ENDED" is understood too — see question 101)
  student_count: number;          // reads only — enrolments in this batch (shown as "Enrolled")
  can_edit?: boolean;             // reads only (demo fixes, assumed) — false once closed
  can_delete?: boolean;           // reads only (demo fixes, assumed) — false once closed
}
// BatchInput = program_id, institution_id, course_id, trainer_id, start_date, end_date

interface Trainer {      // read from User items of GET /api/users?role=TRAINER&is_active=true
  id: Id;
  full_name: string;
  email: string;
  is_active: boolean;
}

// Assumed by frontend — please confirm (ELAM-138)
interface User {         // reads all; NEVER include password, password_hash, temporary password or failed-attempt count
  id: Id;
  full_name: string;
  email: string;
  phone: string;
  role: "SUPER_ADMIN" | "TRAINER" | "STUDENT";
  is_active: boolean;
  is_locked: boolean;
  is_first_login: boolean;
  email_status: "PENDING" | "SENT" | "FAILED" | null;   // null = no invite sent yet
  year?: number | null;          // students only (1–4)
  branch?: string | null;        // students only
  gender?: "FEMALE" | "MALE" | "OTHER" | null;  // students only
  created_at?: string | null;    // shown as "Added on" when present
}

interface UserInput {    // sends (POST and PUT /api/users)
  full_name: string;
  email: string;
  phone: string;
  role: "SUPER_ADMIN" | "TRAINER" | "STUDENT";
  year?: number;                 // only when role = STUDENT
  branch?: string;               // only when role = STUDENT
  gender?: "FEMALE" | "MALE" | "OTHER";  // only when role = STUDENT
}

interface UserListPage { items: User[]; total: number; page: number; limit: number; }

// Assumed by frontend — please confirm (ELAM-324). GET /api/batches/:id/roster
interface BatchRoster { batch: Batch; trainers: User[]; students: User[]; }   // no Super Admins

// Assumed by frontend — please confirm (ELAM-136). Either `rows` (preferred) or the older `errors`.
interface ImportResponse {
  total_rows: number;            // required
  imported: number;              // required
  rejected: number;              // required
  duplicates?: number;           // optional; the Duplicates card shows only when sent
  rows?: { row: number; email: string; full_name?: string;
           status: "IMPORTED" | "REJECTED" | "DUPLICATE"; errors?: string[] }[];
  errors?: { row: number; email: string; reason: string }[];   // older shape: non-imported rows only
  error_csv_url?: string;
}
```

Anything that doesn't match `ImportResponse` (e.g. the three counts missing) is shown as "We couldn't read the server's reply", a request error, never as results. `row` is shown as sent; the mock uses the file line number (the header is row 1).

The list screens show names, so please include `program_name`, `institution_name`, `course_title` and `trainer_name` in every `Batch` response. **Lifecycle fields (`status`, `archived_at`, `archived_by`) are never sent from forms;** the server sets them.

---

### Reports (ELAM-179, assumed)

```ts
// GET /api/admin/reports?program_id=&institution_id=  — every field may be missing or null ("—" in the UI)
interface Report {
  total_programs: number | null;
  total_batches: number | null;
  total_students: number | null;          // distinct students in scope (the mock), not enrolments — shown as "Students (unique)"; see question 102
  avg_attendance_pct: number | null;
  completion_pct: number | null;
  certification_rate_pct: number | null;
  rows?: {
    batch_id: number | string;
    batch_code: string;
    program_name: string;
    institution_name: string;
    students: number | null;
    attendance_pct: number | null;
    completion_pct: number | null;
    certification_pct: number | null;
  }[];
  generated_at?: string;                  // ISO time; shown as "Figures as of …"
}
```

### Assessments (Epic 3; see §2.13 for what is named in Jira and what is assumed)

```ts
type TestState = "SCHEDULED" | "OPEN" | "CLOSED";                     // sent by the server (no DRAFT any more)
type StudentAttemptState = "IN_PROGRESS" | "SUBMITTED" | null;         // the student's attempt on the test
type StudentTestStatus = "UPCOMING" | "AVAILABLE" | "ONGOING" | "COMPLETED" | "CLOSED"; // label only, mapped in the browser
type AttemptStatus = "IN_PROGRESS" | "SUBMITTED" | "AUTO_SUBMITTED";

interface TrainerTest {
  id: number | string; batch_id?: number | string; title: string;
  question_count: number; duration_minutes: number;
  total_marks?: number | null;           // assumed; shown when sent
  open_at: string; close_at: string;     // ISO date-times (note: the student shapes use opens_at / closes_at)
  status?: TestState | null;             // shown as sent; "—" when missing
}

interface TestInput {                    // POST /api/batches/:id/tests
  title: string; duration_minutes: number; open_at: string; close_at: string;
  question_count: number;                // = question_ids.length
  question_ids: (number | string)[];     // the questions the trainer picked from the bank
  total_marks?: number;                  // only when filled in
}

interface StudentTest {
  id: number | string; title: string;
  batch: { id: number | string; batch_code: string; program_name?: string; course_title?: string; status?: "ACTIVE" | "CLOSED" };  // status: demo fixes (assumed) — a closed batch shows "This batch is closed" and no Start/Resume/Retake
  opens_at: string; closes_at: string; duration_minutes: number; question_count: number;
  total_marks?: number | null;                                  // assumed; shown when sent
  test_status: TestState; attempt_status?: StudentAttemptState; // replace the old single `status`
  attempts_used?: number | null; max_attempts?: number | null;
  best_score_pct?: number | null; passed?: boolean | null; pass_pct?: number | null;
  can_retake?: boolean | null; retake_reason?: string | null;   // plain-language reason, shown as sent
  in_progress_attempt_id?: number | string | null;              // → "Resume"
}

interface Attempt {
  attempt_id: number | string; test_id?: number | string; test_title?: string;
  attempt_number: number; started_at: string; duration_minutes: number;
  deadline_at?: string; server_time: string;                    // both assumed
  status?: AttemptStatus;
  questions: { id: number | string; text: string; options: { A: string; B: string; C: string; D: string } }[]; // never the correct option
  saved_answers?: { question_id: number | string; selected_option: "A" | "B" | "C" | "D" }[];
}

interface StudentTestResults {
  test: { id: number | string; title: string; batch_code?: string; question_count?: number };
  best_score_pct: number | null; passed: boolean | null; pass_pct: number | null;
  attempts: { attempt_number: number; score_pct: number | null; correct: number | null; total: number | null; status: AttemptStatus; submitted_at: string | null }[];
  best_attempt_number?: number | null;
  // plus the StudentTest attempt-status fields (test_status, attempt_status, attempts_used, max_attempts, can_retake, retake_reason)
}

interface TrainerTestResults {
  test: { id: number | string; title: string; batch_id?: number | string; batch_code?: string; status?: TestState };
  pass_pct: number | null;
  students: { student_id: number | string; full_name: string; email: string; attempts_used: number; best_score_pct: number | null; passed: boolean | null /* null = not attempted */; last_attempt_at: string | null }[];
  summary?: { passed: number; failed: number; not_attempted: number };   // assumed
}
```

### Capstone project (Epic 4; see §2.14 for what is named in Jira and what is assumed)

```ts
type ProjectMode = "SOLO" | "TEAM" | "BOTH";
interface ProjectRules { project_mode: ProjectMode; max_team_size: number | null /* incl. the leader; null for SOLO */; project_required: boolean; }
interface BatchProjectFields {
  project_title?: string | null; project_brief?: string | null; project_deadline?: string | null; project_rules?: ProjectRules | null;
  allow_solo?: boolean | null;              // §2.16 trainer Solo permission (BOTH programs), default false
  solo_participant_count?: number | null;   // §2.16, trainer view only
}
interface ProjectConfigInput { project_title: string; project_brief: string; project_deadline: string; allow_solo?: boolean /* BOTH only */; }

interface TeamMember { student_id: number | string; full_name: string; email: string; role: "LEADER" | "MEMBER"; }
interface Team { id: number | string; team_code: string; leader_id: number | string; members: TeamMember[]; }
interface ParticipationInfo { project_mode?: ProjectMode | null; allow_solo?: boolean | null; solo_allowed?: boolean | null; team_allowed?: boolean | null; }   // §2.16, computed by the backend
interface MyTeam extends ParticipationInfo { mode: "TEAM" | "SOLO" | null; team?: Team | null; }
interface AvailableStudent { student_id: number | string; full_name: string; email: string; year?: number | null; branch?: string | null; }

type ReviewStatus = "SUBMITTED" | "UNDER_REVIEW" | "NEEDS_CHANGES" | "APPROVED";
interface SubmissionVersion {
  id: number | string; version: number;
  file_name?: string | null; file_url?: string | null; repo_url?: string | null;   // a file or a GitHub link
  submitted_at: string; submitted_by?: string | { student_id?: number | string; full_name: string } | null;
  status: ReviewStatus; feedback?: string | null; score?: number | null; reviewed_at?: string | null;
}
interface MySubmission {
  mode: "TEAM" | "SOLO" | null; team_code?: string | null;
  submission: SubmissionVersion | null; history?: SubmissionVersion[]; deadline?: string | null;
  can_submit?: boolean | null; can_resubmit?: boolean | null; reason?: string | null;   // used when sent
}
interface SubmissionListItem { id: number | string; kind: "TEAM" | "SOLO"; team_code?: string | null; leader_name?: string | null; student_name?: string | null; version: number; submitted_at: string; status: ReviewStatus; score?: number | null; }
interface SubmissionDetail extends SubmissionVersion {
  batch_id?: number | string; kind: "TEAM" | "SOLO"; team_code?: string | null;
  leader?: { student_id: number | string; full_name: string; email?: string } | null; members?: TeamMember[];
  student?: { student_id: number | string; full_name: string; email?: string } | null;
  history?: SubmissionVersion[]; score_min?: number | null; score_max?: number | null;   // default 0–100
}
interface ReviewInput { score: number; feedback: string; status: "APPROVED" | "NEEDS_CHANGES"; version?: number; }
```

### Certification (Epic 5; all assumed — see §2.15)

```ts
// POST /api/admin/batches/:id/close
interface CloseBatchResult { batch: { id: number | string; status: "CLOSED"; closedAt: string }; eligibility: { status: "PENDING" | "COMPLETED" } }

// GET /api/admin/batches/:id/eligibility
interface EligibilityResults {
  status: "PENDING" | "COMPLETED";                 // PENDING: summary zeros, students [] (the UI shows no rows)
  summary: { evaluated: number; eligible: number; notEligible: number };
  students: {
    studentId: number | string; name: string; email: string;
    status: "ELIGIBLE" | "NOT_ELIGIBLE";
    reasons: { code: "ATTENDANCE_BELOW_MIN" | "ASSESSMENT_BELOW_MIN" | "COURSE_INCOMPLETE" | "PROJECT_NOT_APPROVED" | string;
               message: string;                    // shown exactly, e.g. "Attendance 62% — minimum 75%"
               required?: number | null; actual?: number | null }[];   // only for a small "62% / 75%" chip
  }[];
}

// On each GET /api/student/enrollments item
interface BatchCertificate {
  status: "NOT_ELIGIBLE" | "ELIGIBLE" | "ISSUED" | "REVOKED" | null;   // null = batch not closed yet
  certificateUid?: string | null;                  // shown with a Copy button when ISSUED
  issuedAt?: string | null;                        // ISO
  reasons?: { code: string; message: string }[] | null;   // NOT_ELIGIBLE: shown as a list
}

// GET /api/public/verify/:certificateUid (no auth)
interface VerifyResult {
  status: "VALID" | "NOT_FOUND" | string;          // anything but VALID is never shown as valid
  certificate?: { studentName: string; programName: string; issuedAt: string } | null;   // only read when VALID
}

// Batch (§2.5) — optional Epic 5 fields
interface BatchCloseFields { can_close?: boolean; close_blocked_reason?: string | null; closed_at?: string | null }
```

---

## 4. Validation the frontend already does

Please apply the same rules on the server; the frontend can't be the only check.

| Field | Rule (as in the form schemas) |
|---|---|
| New password (change and reset) | At least 8 characters, with an uppercase letter, a lowercase letter and a number (`src/lib/passwordPolicy.ts`). **Assumed policy.** The confirm field must match, and on change-password the new password must differ from the current one. |
| Login | role, email and password required; email must be a valid email |
| Program `name`, `sponsor` | required, trimmed, up to 150 characters |
| Program `eligibility_years` / `eligibility_branches` | at least one each |
| Program `min_attendance_pct`, `pass_pct` | number from 0 to 100 |
| Program `max_retakes` | whole number from 0 to 5 |
| Program `max_team_size` | whole number from 2 to 10 when `project_mode` is `TEAM` or `BOTH`; `null` when `SOLO` |
| Program `cert_template_id` | required; one of `cert-standard`, `cert-merit`, `cert-cobranded` (**placeholder ids, please confirm**) |
| Institution `name` | required, up to 200 characters |
| Institution `code` | required, up to 30 characters, letters, numbers and hyphens only (`^[A-Za-z0-9-]+$`); sent **uppercase**; unique. The mock compares codes case-insensitively. |
| Institution `contact_phone` | Indian mobile number: `^[6-9]\d{9}$` |
| Institution `contact_email` | valid email |
| Institution `state`, `district`, `contact_person` | required |
| Course `title` | required, up to 200 characters |
| Course `description` | optional, up to 1000 characters |
| Module `title` | required, up to 200 characters |
| Module PDF | `.pdf` / `application/pdf` only, up to **25 MB (assumed)**; required on create; optional on edit when the module is already a PDF |
| Module video link | a full `http://` or `https://` URL with a real host name (e.g. `https://www.youtube.com/watch?v=…`) |
| Batch | program, institution, course, trainer, start date and end date all required; **end date must be after the start date** (the same day is refused) |
| Batch options (UI filter) | new picks only from `ACTIVE` programs and institutions, `is_published` courses and `is_active` trainers |
| User `full_name` | required, trimmed, up to 150 characters |
| User `email` | required, valid email, up to 254 characters |
| User `phone` | Indian mobile number: `^[6-9]\d{9}$` |
| User `role` | required; `SUPER_ADMIN`, `TRAINER` or `STUDENT` |
| User `year`, `branch`, `gender` | required **only** for students: year 1–4, branch from the fixed list in `src/lib/catalog.ts`, gender `FEMALE` / `MALE` / `OTHER`; left out of the body for other roles |
| CSV file | name must end in `.csv`; up to **5 MB (assumed)**. An empty file is sent to the server, which should answer `CSV_EMPTY` |

---

## 5. Business rules the UI relies on

### 5.1 Program and institution lifecycle (delete, archive, reactivate)
The mock checks these in order:

| Action | Situation | Response |
|---|---|---|
| Delete | linked to an **active** batch | 409 `ENTITY_HAS_ACTIVE_BATCHES` + `details` |
| Delete (programs) | linked announcements or pending admin requests | 409 `ENTITY_HAS_LINKED_RECORDS`; the UI shows the server `message` as-is, so make it specific |
| Delete | only **closed** batches | 409 `ENTITY_HAS_CLOSED_BATCHES_ARCHIVE_ONLY` + `details`; the dialog then offers an **Archive instead** button |
| Delete | nothing linked | 200, record removed |
| Archive | already archived | 409 `ENTITY_ARCHIVED` |
| Archive | linked to an active batch | 409 `ENTITY_HAS_ACTIVE_BATCHES` + `details` |
| Archive | a linked batch is still generating certificate PDFs | 409 `CERTIFICATE_GENERATION_IN_PROGRESS` + `details` |
| Archive | otherwise | 200, `status: "ARCHIVED"`, `archived_at`, `archived_by` set |
| Reactivate | — | 200, `status: "ACTIVE"`, archive fields cleared |
| Edit (PUT) | record is archived | 409 `ENTITY_ARCHIVED` (the UI also disables Edit on archived rows) |

**`details` shape the UI reads** for the batch-related codes (and `COURSE_IN_USE`):
```json
{ "count": 2, "batches": [ { "id": 101, "code": "S4F-2026-001", "status": "ACTIVE" } ] }
```
`batches` may also be plain strings (`["S4F-2026-001"]`), and `batch_code` is accepted in place of `code`. If `count` is larger than the list, the UI says "and N more".

### 5.2 Archived records and batches
- Archived programs and institutions can't be edited, and can't be picked for a **new** batch: 409 `ENTITY_ARCHIVED_FOR_NEW_BATCH`.
- On batch **edit**, keeping the batch's *existing* program or institution is allowed even if it was archived later. The form shows it labelled "(archived)".
- The same labelled-but-kept behaviour applies in the UI to an unpublished course ("(unpublished)") and an inactive trainer ("(inactive)"). The mock doesn't check course or trainer state on save at all (see §7).

### 5.3 Institution code that belongs to an archived institution
On `POST /api/institutions`, if the code (case-insensitive) matches an **archived** institution, return:
```json
{ "success": false, "error_code": "INSTITUTION_CODE_ARCHIVED",
  "message": "This code belongs to an archived institution.",
  "details": { "institution_id": 4, "name": "Government Polytechnic, Pune" } }
```
The UI then offers "Reactivate <name>", which calls `PATCH /api/institutions/4/reactivate`. A code that matches an **active** institution should return 409 `DUPLICATE_INSTITUTION_CODE`.

### 5.4 Batch codes
- Generated by the server on create and **never changed** on edit (the frontend never sends `batch_code`).
- The mock uses `<PROGRAM PREFIX>-<start year>-<3-digit running number>`, e.g. `S4F-2026-003`, numbering per prefix and year. The `Program` model has no prefix field, so how the prefix is chosen is an open question (§7).

### 5.5 Courses and modules
- `PATCH /publish` needs at least 1 module; otherwise 400 `COURSE_HAS_NO_MODULES`. The UI disables Publish, with a hint, at 0 modules.
- Editing a course or module never changes `is_published`.
- New modules go to the end (`sequence_order = count + 1`).
- Reorder and module delete renumber `sequence_order` from 1 with no gaps.
- **Reorder failure:** if `module_ids` doesn't list every current module exactly once, or contains a module that no longer exists, return 400 with a clear `message`. The UI updates the order immediately, rolls it back on error, and shows "Couldn't save the new order. <message>".

### 5.6 Delete restrictions
| Entity | Refused when | Response |
|---|---|---|
| Course | any batch uses it | 409 `COURSE_IN_USE` + `details { count, batches }` |
| Module | students have started it | 409 `MODULE_HAS_PROGRESS` |
| Batch | it is closed (checked first) | 409 `BATCH_CLOSED` |
| Batch | it has students, attendance or results | 409 `BATCH_HAS_RECORDS` |

### 5.7 Auth rules
- **Login role:** the `role` sent must match the account's registered role, or 403 `AUTH_ROLE_MISMATCH`. The mock checks it only after the password is correct.
- **First login:** while `is_first_login` is true, every endpoint except change-password should return 403 `FORCE_PASSWORD_CHANGE`. The frontend also blocks its own screens until the password is changed. (The mock relies on the frontend block and doesn't return this code.)
- **Lockout:** 5 wrong passwords in a row → 423 `AUTH_ACCOUNT_LOCKED`. The mock sends `details.attempts_left` with each 401 and puts the count in the `message`. The UI shows the `message` and doesn't read `attempts_left`.
- **Deactivated account:** 403 `AUTH_ACCOUNT_INACTIVE`.
- **Reset tokens:** unknown or used → 400 `RESET_TOKEN_INVALID`; expired → 400 `RESET_TOKEN_EXPIRED`. Both show a "Request a new link" button.
- **Forgot password:** always 200, whether or not the email exists.

---

### 5.8 Users (assumed — please confirm)

- **Protected fields** are never edited from the directory: password, `is_locked`, `is_first_login`, `email_status`, `is_active` (only through Deactivate) and failed attempts.
- **Deactivate** keeps the user and their records; the user stays in the list as Inactive. Deactivate and Resend invite are disabled for inactive users, and Deactivate is disabled on your own row.
- **Resend invite** emails a new temporary password and the old one stops working. The UI refreshes the list afterwards and shows whatever `email_status` the server returns.
- **Invite status** comes only from `email_status`; the frontend never guesses it.
- **Changing your own role** is blocked in the UI.
- **Search, filters and paging** are done by the server. Any search or filter change goes back to page 1.

### 5.9 Student CSV import (assumed — please confirm)

The mock applies these per-row rules, and the frontend shows whatever reasons the server sends:
- missing fields; email format; Indian mobile; year 1–4; branch from the fixed list; gender Female / Male / Other;
- the batch's **program eligibility**: year in `eligibility_years`, branch in `eligibility_branches`, and gender: a `FEMALE`-only program rejects `MALE` and `OTHER` ("This program is open to female students only"); `ANY` accepts `OTHER`;
- **duplicates**, counted in `duplicates` and **not** in `rejected`: an email or phone already in this batch, already used by another user, or the same as an earlier imported row in the file.

Imported students are created as `STUDENT` users with `is_first_login: true` and get the invite email. The batch's `student_count` goes up by `imported`, and the frontend refetches the batch after an import.

### 5.10 Closed batches (demo fixes — assumed, please confirm)
Closing a batch (§2.15) is final. Once `status` is `CLOSED`, the backend should refuse every change with **409 `BATCH_CLOSED`** and a plain `message`, and keep all records:
| Action | Endpoint | Mock `message` |
|---|---|---|
| Edit batch | `PUT /api/batches/:id` | "This batch is closed, so it can't be changed." |
| Delete batch | `DELETE /api/batches/:id` (before `BATCH_HAS_RECORDS`) | same |
| Start, autosave, submit a test | `POST /api/tests/:id/start`, `PATCH /api/test-attempts/:id/autosave`, `POST /api/test-attempts/:id/submit` | "This batch is closed, so tests can no longer be taken." |
| Review a project | `POST /api/project-submissions/:id/review` | "This batch is closed …" |
| Attendance, questions, tests, project setup, teams, submissions, CSV import | as listed in §2.7–§2.14 | (already listed) |

- The batch (`GET /api/batches`, `/api/batches/:id`, student enrolments and student tests) should send `status: "CLOSED"` everywhere at once, so the trainer and the student see the close as soon as the admin does. The mock keeps the close in one shared place (and in `sessionStorage`, so a reload keeps it).
- Batches carry `can_edit` and `can_delete` (false once closed). The UI also falls back to `status` when they are missing: Edit is disabled with "Closed batches can't be changed" and Delete is hidden.
- **Reports** count a closed batch's certificates as soon as its eligibility check is `COMPLETED`. The UI refetches `GET /api/admin/reports` and the batches when it sees the check move from `PENDING` to `COMPLETED`.
- **Ended, not closed:** a batch whose `end_date` (IST) has passed but is still `ACTIVE` gets an "Ended — ready to close" hint and an "Ended (not closed)" filter on the batch list. This is only a display hint worked out from `end_date` and today's IST date; it never changes eligibility or status. If the backend adds `status: "ENDED"`, the UI shows it as "Ended" (question 101).
- **Dates:** `start_date`, `end_date` and other date-only values are calendar days and are shown as sent. Timestamps such as `closed_at` and `issuedAt` are shown in IST (Asia/Kolkata), so "Closed on" is the IST day.

## 6. Examples

### Login
```http
POST /api/auth/login
Content-Type: application/json

{ "role": "SUPER_ADMIN", "email": "admin@edunet.org", "password": "Admin@123" }
```
```json
{ "success": true, "data": {
  "token": "<jwt>",
  "user": { "id": 1, "full_name": "Asha Admin", "email": "admin@edunet.org", "role": "SUPER_ADMIN", "is_first_login": false }
} }
```

### Create program
```http
POST /api/programs
Authorization: Bearer <jwt>

{ "name": "Skills4Future — Advanced Course", "sponsor": "Shell India · Edunet Foundation",
  "eligibility_years": [3, 4], "eligibility_branches": ["Computer Science", "Information Technology"],
  "eligibility_gender": "ANY", "min_attendance_pct": 80, "pass_pct": 50, "max_retakes": 1,
  "project_mode": "TEAM", "max_team_size": 3, "project_required": true,
  "cert_template_id": "cert-merit", "trainer_messaging_enabled": true }
```
```json
{ "success": true, "data": { "id": 6, "name": "Skills4Future — Advanced Course", "...": "all fields above",
  "batch_count": 0, "status": "ACTIVE", "archived_at": null, "archived_by": null } }
```

### Archive refused (active batches)
```http
PATCH /api/programs/1/archive
```
```json
{ "success": false, "error_code": "ENTITY_HAS_ACTIVE_BATCHES",
  "message": "Close this program's active batches before archiving it.",
  "details": { "count": 2, "batches": [
    { "id": 101, "code": "S4F-2026-001", "status": "ACTIVE" },
    { "id": 104, "code": "S4F-2026-002", "status": "ACTIVE" } ] } }
```

### Institution code belongs to an archived institution
```http
POST /api/institutions

{ "name": "Government Polytechnic Pune", "code": "GPP-MH-031", "state": "Maharashtra", "district": "Pune",
  "contact_person": "Mrs. Anjali Kulkarni", "contact_phone": "9890054321", "contact_email": "office@example.org" }
```
```json
{ "success": false, "error_code": "INSTITUTION_CODE_ARCHIVED",
  "message": "This code belongs to an archived institution.",
  "details": { "institution_id": 4, "name": "Government Polytechnic, Pune" } }
```

### Create batch
```http
POST /api/batches

{ "program_id": 2, "institution_id": 3, "course_id": 3, "trainer_id": 10,
  "start_date": "2027-01-10", "end_date": "2027-03-31" }
```
```json
{ "success": true, "data": {
  "id": 1001, "batch_code": "S4FA-2027-001", "status": "ACTIVE", "student_count": 0,
  "program_id": 2, "program_name": "Skills4Future — Advanced Course",
  "institution_id": 3, "institution_name": "ITI Pusa",
  "course_id": 3, "course_title": "Workplace Communication Basics",
  "trainer_id": 10, "trainer_name": "Meera Iyer",
  "start_date": "2027-01-10", "end_date": "2027-03-31" } }
```

### Add a PDF module (multipart)
```http
POST /api/courses/4/modules
Authorization: Bearer <jwt>
Content-Type: multipart/form-data; boundary=----x

------x
Content-Disposition: form-data; name="title"

Week 1 notes
------x
Content-Disposition: form-data; name="material_type"

PDF
------x
Content-Disposition: form-data; name="file"; filename="week1.pdf"
Content-Type: application/pdf

<binary>
------x--
```
```json
{ "success": true, "data": { "id": 44, "title": "Week 1 notes", "sequence_order": 4, "material_type": "PDF",
  "material_url": "/files/week1.pdf", "file_name": "week1.pdf", "file_size": 2048 } }
```
A video module sends `material_type=VIDEO_LINK` and `material_url=https://…` instead of `file`.

---

### List users (assumed)

```http
GET /api/users?role=STUDENT&email_status=FAILED&page=1&limit=20
```
```json
{ "success": true, "data": { "items": [ { "id": 107, "full_name": "Arjun Iyer", "email": "arjun.iyer8@students.example.in", "phone": "9000837832", "role": "STUDENT", "is_active": true, "is_locked": false, "is_first_login": false, "email_status": "FAILED", "year": 4, "branch": "Computer Science", "gender": "FEMALE", "created_at": "2026-02-08T10:00:00.000Z" } ], "total": 5, "page": 1, "limit": 20 } }
```

### Create user with a duplicate email (assumed)

```http
POST /api/users
{ "full_name": "Copy Of Meera", "email": "meera.iyer@edunet.org", "phone": "9123777003", "role": "TRAINER" }
```
```json
{ "success": false, "error_code": "USER_EMAIL_EXISTS", "message": "A user with this email already exists.", "details": { "field": "email" } }
```

### Import students: mixed result (assumed)

```http
POST /api/batches/101/import-students   (multipart, field "file")
```
```json
{ "success": true, "data": {
  "total_rows": 4, "imported": 1, "rejected": 2, "duplicates": 1,
  "rows": [
    { "row": 2, "email": "valid.one@example.com", "full_name": "Test Valid One", "status": "IMPORTED", "errors": [] },
    { "row": 3, "email": "bad.phone@example.com", "full_name": "Bad Phone", "status": "REJECTED", "errors": ["Phone must be a 10-digit mobile number starting with 6–9"] },
    { "row": 4, "email": "young.one@example.com", "full_name": "Young One", "status": "REJECTED", "errors": ["Year 1 isn't eligible for this program (allowed: 2, 3, 4)"] },
    { "row": 5, "email": "student@edunet.org", "full_name": "Priya Again", "status": "DUPLICATE", "errors": ["Email is already in this batch"] }
  ],
  "error_csv_url": "/api/batches/101/import-errors/err-1042"
} }
```

### Import students: missing columns (assumed)

```json
{ "success": false, "error_code": "CSV_MISSING_COLUMNS", "message": "The file is missing these columns: phone, gender.", "details": { "missing": ["phone", "gender"] } }
```

## 7. Where the frontend code and the mock differ

| Topic | Frontend code | Mock (`src/mocks/`) |
|---|---|---|
| Unpublished course / inactive trainer on a batch | The form offers only published courses and active trainers for new picks | Doesn't check course or trainer state on create or edit |
| `FORCE_PASSWORD_CHANGE` | Handled on any response | Never returned (the frontend's own guard does the blocking) |
| `attempts_left` | Not read; the `message` is shown | Sent in `details` on 401 |
| `DUPLICATE_INSTITUTION_CODE`, `COURSE_HAS_NO_MODULES`, `INVALID_CURRENT_PASSWORD`, `VALIDATION_ERROR`, `FORBIDDEN`, `NOT_FOUND` | Not in `src/api/errorCodes.ts`; the UI shows the `message` (any 409 on institution create is treated as a duplicate code) | Returned by the mock |
| Admin endpoints without a valid admin token | Would log the user out on 401 | Returns 403 `FORBIDDEN`, never 401 |
| Login vs user directory | One backend user table | Separate lists. Only deactivation is linked: deactivating a demo login account (Ravi, Priya) makes its login return `AUTH_ACCOUNT_INACTIVE` |
| Invite delivery | Shows `email_status` as sent | New users start `PENDING` and become `SENT` after about 4 s; emails containing `fail` / `invalid` become `FAILED` |
| Epic 3 failure switches | — | `localStorage.mockFail` (comma-separated: `trainer-summary`, `trainer-batches`, `sessions`, `session`, `create-session`, `save-attendance`, `attendance-summary`, `questions`, `create-question`, `student-summary`, `student-enrollments`, `course`, `complete-module`, `my-attendance`) → 500 for that endpoint (the placeholder certificates and `mockPlaceholders` switch were removed in Epic 5) |
| Assessments (Epic 3) | Shows the server's status, scores and retake eligibility | `testsHandlers.ts` works them out from the same batches, banks, students, attendance and program rules: max attempts = 1 + `max_retakes`, pass = best ≥ `pass_pct`, deadline = start + duration with a 15 s grace, timed-out attempts graded once from the last autosave. Tests and attempts are kept in `sessionStorage` (`edunet.mock.tests`) so a refresh resumes. Switches: `mockFail` `tests-list`, `test-start`, `autosave` (fails twice, then succeeds), `submit`; `localStorage.mockQuickTestMinutes` sets "Quick check" to N minutes (default 2) |
| Admin reports (ELAM-179) | Shows the server's numbers | Built from the same seed as the other screens: 5 programs, 10 batches (S4FA-2026-001 added for Epic 4; S4F-2025-008 and S4F-2025-009 for Epic 5; S4FA-2026-002 for the Solo permission, §2.16), 49 distinct students; attendance per batch = the trainer attendance summary average (S4F-2026-001 → 77.9%); overall attendance = average over every evaluated student in scope. **Epic 5:** completion = students whose course is complete ÷ enrolled; certification = issued ÷ evaluated in closed batches (null for active batches), from the certificates mock, so it agrees with the eligibility panel. The CSV starts with the six metrics. Switches: `admin-reports` (500), `admin-export` (500), `admin-export-json` (200 with a JSON body), `admin-export-no-filename` (no `Content-Disposition`), `admin-recent-batches` (`GET /batches` → 500, which also breaks the Batches page) |
| Capstone project (Epic 4) | Shows the server's rules, statuses and `can_submit` / `can_resubmit` / `reason` | `projectsHandlers.ts` works them out from the seed: S4F-2026-001 configured (deadline passed; Priya a regular member of S4F-T-0001, v1 Needs changes), S4F-2026-003 not configured (Priya unregistered, TEAM max 3), S4FA-2026-001 (BOTH, max 3, **Solo allowed**; Priya unregistered; teams S4FA-T-0001…0003 and two solo students covering every status incl. a v2 resubmission), **S4FA-2026-002** (Meera Iyer, BOTH, **Solo not allowed**, 8 students, nobody registered), AICTE-2025-004 closed (SOLO; Priya solo, Approved). §2.16: `allow_solo` per batch (default false), `solo_allowed` / `team_allowed` computed here; PATCH with `allow_solo` in a SOLO/TEAM program → 422 `SOLO_SETTING_LOCKED`; POST `/solo` with Solo off → 403 `SOLO_NOT_ALLOWED`. Kept in `sessionStorage` (`edunet.mock.projects.v3`), so the trainer and student see each other's changes in the same tab. Files are not stored; downloads return generated bytes. Switches: `mockFail` `project-config`, `available-students`, `team-create` (also solo), `my-team`, `project-submit`, `project-submissions` (list and details), `project-review`; `localStorage.mockSlowUpload = "on"` delays uploads by 4 s |
| Certification (Epic 5) | Shows the server's eligibility, certificate status and verify result; never works them out | `certificatesHandlers.ts` stands in for the backend: eligibility from the same attendance, closed-test scores, course progress and project reviews as the other screens, with the program's `min_attendance_pct`, `pass_pct` and `project_required`; batches closed before Epic 5 use fixed per-student records where data is missing. Closing S4F-2026-003 → `PENDING` for about 3 s, then `COMPLETED` (3 eligible, 9 not; Priya has 2 reasons). Priya: AICTE-2025-004 NOT_ELIGIBLE (2 reasons), S4F-2025-008 ELIGIBLE (PDFs generating), S4F-2025-009 ISSUED (`q8Zt3VnK7LmP2xR9wBc4Hs6J`), FDP-2024-001 REVOKED (`R3vK9mT2pX7bN4qL8sW1yZ6d`), active batches null. Real PDFs via `pdf-lib` + `qrcode` (dev dependencies, loaded only by the mock), QR → `<origin>/verify/<id>`. Verify: unknown → 404; revoked → `200 { status: "REVOKED" }`; `test-not-found-200` → `200 { status: "NOT_FOUND" }`; `test-server-error` → 500. In memory (a reload reopens S4F-2026-003). Switches: `mockFail` `close-batch`, `eligibility`, `certificate-pdf`, `verify` |
| Uploaded PDFs | Opens `material_url` as given | `/files/…` URLs become small generated PDFs (`blob:` URLs) |
| CSV test switches | — | File names `server-error.csv` (500), `weird.csv` (unexpected shape), `*legacy*` (older `errors` shape), `*with-url*` / `*broken-url*` (`error_csv_url` that works / 404s) |

---

## 8. Open questions for the backend

1. **Login role:** is `role` always required in `POST /auth/login`? Is `403 AUTH_ROLE_MISMATCH` the right status and code?
2. Does a **wrong role** count towards the 5-attempt lockout? The mock doesn't count it.
3. **Change password (ELAM-94):** is the body `{ current_password, new_password }`, or is `current_password` dropped for the first-login change?
4. **Reset tokens:** are `RESET_TOKEN_INVALID` and `RESET_TOKEN_EXPIRED` separate codes?
5. **Error-code names assumed by the frontend:**
   - Auth: `AUTH_INVALID_CREDENTIALS`, `AUTH_ACCOUNT_INACTIVE`, `AUTH_ROLE_MISMATCH`, `RESET_TOKEN_INVALID`, `RESET_TOKEN_EXPIRED`.
   - Lifecycle: `CERTIFICATE_GENERATION_IN_PROGRESS`, `INSTITUTION_CODE_ARCHIVED`, `ENTITY_ARCHIVED`, `ENTITY_HAS_LINKED_RECORDS`.
   - Courses and batches: `COURSE_IN_USE`, `MODULE_HAS_PROGRESS`, `BATCH_HAS_RECORDS`, `COURSE_HAS_NO_MODULES`, `DUPLICATE_INSTITUTION_CODE`.
   - Also confirm the spelling differences: `DUPLICATE_SESSION` vs `DUPLICATE_ATTENDANCE_DATE`, and `INSUFFICIENT_QUESTIONS` vs `INSUFFICIENT_BANK_QUESTIONS` (later epics).
6. **`ENTITY_HAS_LINKED_RECORDS`:** what goes in `message` and `details`, and does it also apply to institutions?
7. **Paths not named in the tickets:**
   - the list endpoints for programs, institutions, courses and batches;
   - `PUT` and `DELETE /courses/:id`;
   - `PUT` and `DELETE /courses/:id/modules/:moduleId`.
8. **Module reorder:** is it `PATCH /courses/:id/modules/order` with `{ module_ids }`? What status and code come back when a listed module no longer exists?
9. **Video links:** should plain `http://` be allowed, or only `https://`? The frontend allows both.
10. **Publish with no modules:** is the code `COURSE_HAS_NO_MODULES`?
11. **Batch edit:** can an edited batch keep a course that's now unpublished, or a trainer who's now inactive (as it can for archived programs and institutions)?
12. **Duplicate course titles:** are they refused? If so, with what code?
13. **PDF size limit:** the frontend uses 25 MB.
14. **`trainer_messaging_enabled`:** does this field exist on programs? New programs send `true`.
15. **Certificate template ids:** what are the real ids? `cert-standard`, `cert-merit` and `cert-cobranded` are placeholders.
16. **Trainer list:** the frontend now calls `GET /users?role=TRAINER&is_active=true&limit=100` (see Q28). Is 100 enough, or should the batch form search instead?
17. **Password policy:** is it 8+ characters with an uppercase letter, a lowercase letter and a number?
18. **Batch code prefix:** how is it chosen? The `Program` model has no prefix field.
19. **Pagination and search:** programs, institutions, courses and batches are still loaded in full and filtered in the browser. `/users` is paged (see Q28). Should the other lists be paged the same way?
20. **Session refresh:** the user is cached in `localStorage`. A `GET /auth/me` would let the app refresh it on reload.

**Student CSV import (ELAM-136), all assumed by frontend — please confirm:**

21. **Response shape:** is it `{ total_rows, imported, rejected, duplicates?, rows?, errors?, error_csv_url? }`? Do per-row `rows` (with `IMPORTED` / `REJECTED` / `DUPLICATE`) exist, or only the older `errors` list? Is `duplicates` a separate count, or are duplicates inside `rejected`? Is `row` the file line (header = 1) or the data row (first student = 1)?
22. **Size and format limits:** is 5 MB right? Is there a maximum row count? Which encodings are accepted (UTF-8 with or without BOM)? Are column names case-insensitive, and are extra columns ignored?
23. **`error_csv_url`:** does it need the `Authorization` header (the frontend sends it), is it relative to `/api` or absolute, and does it expire? Does it return a raw `text/csv` body?
24. **Error codes:** are they `CSV_MISSING_COLUMNS` (with `details.missing`), `CSV_EMPTY` and 409 `BATCH_CLOSED`? What comes back for a non-CSV or oversized file?
25. **Existing users:** should a student who already has an account (an email in the system but not in this batch) be enrolled instead of being counted as a duplicate?
26. **Gender values:** are `Female` / `Male` / `Other` accepted (any case)? Does a female-only program reject `Other`, and does `ANY` accept it?
27. **Invites:** is the invite email sent by the import itself, and is a failed send reported per row or only through `email_status`?

**User directory (ELAM-138), all assumed by frontend — please confirm:**

28. **`GET /users` paging and filters:** are the parameter names `q`, `role`, `is_active`, `is_locked`, `email_status`, `page`, `limit`? Is "not sent yet" filtered as `email_status=NONE`? Is the response `{ items, total, page, limit }`? What is the maximum `limit`, and what is the sort order?
29. **Create and edit body:** is it `{ full_name, email, phone, role, year?, branch?, gender? }`? Are the student fields refused or ignored for other roles? Is phone required and unique for every role?
30. **Role changes:** can a user's role be changed after creation (e.g. Trainer to Student)? What happens to a trainer's batches or a student's enrolments if it is?
31. **Super Admins:** can a Super Admin be created, edited or deactivated from this screen? Is there a rule that at least one active Super Admin must remain?
32. **Error codes:** `USER_EMAIL_EXISTS`, `USER_PHONE_EXISTS` (with `details.field`), `VALIDATION_ERROR` with `details.fields`, `USER_INACTIVE` (resend to an inactive user, or deactivating twice), `CANNOT_DEACTIVATE_SELF`. Are these the names and statuses?
33. **Invites on create:** does `POST /users` send the invite automatically? What is `email_status` right after creation, `PENDING`?
34. **Resend:** does it reset `is_first_login` to `true` and unlock a locked account? What does it return, and is a delivery failure a 200 with `email_status: FAILED` or an error status?
35. **Reactivation:** is there a way to reactivate a deactivated user? The ticket doesn't mention one, so the UI has none.

**Epic 3 (trainer and student), all assumed by frontend unless the row above says "Named in Jira" — please confirm:**

36. **Attendance session list and detail:** are they `GET /batches/:id/attendance` (list) and `GET /attendance-sessions/:id` (detail with `students[]`, `status: null` for not marked)? Or is the detail inside the list, or under `/batches/:id/attendance/:sessionId`?
37. **Saving attendance:** is `PUT /attendance-sessions/:id { records }` a partial update (only the students sent) or a full replace? Can a mark be cleared back to "not marked"? Is editing allowed for any past date, and is a closed batch 409 `BATCH_CLOSED`?
38. **Duplicate session:** is it 409 `DUPLICATE_SESSION` or `DUPLICATE_ATTENDANCE_DATE`, and does `details.session_id` come back so the UI can offer "Open it"? Are future dates refused (400)?
39. **Trainer summary fields:** `{ total_batches, active_batches, closed_batches, total_students }` — is `total_students` distinct students (the mock) or the sum of batch counts?
40. **Student summary:** are `total_programs`, `total_batches`, `active_batches`, `closed_batches` the names? Do `upcoming_tests` and `certificates` exist yet (the mock sends placeholder samples; the UI shows "not available yet" when they're missing)?
41. **Enrollment fields:** does `GET /student/enrollments` include `progress_pct`, `attendance_pct`, `min_attendance_pct` and `eligibility` per batch, or must the UI call the per-batch endpoints?
42. **Course materials:** can a module have several materials (`materials[]`), or only one `material_type`/`material_url`? Are PDF URLs public, signed (do they expire?), or do they need the `Authorization` header (an `<object>` can't send it)? Are `completed_count` and `total_modules` sent? (If not, the UI counts the server's `completed` flags.)
43. **Unpublished course:** what does `GET /student/batches/:id/course` return when the batch's course is a draft — 409 `COURSE_NOT_PUBLISHED`, 404, or 200 with `is_published: false`?
44. **Eligibility rule:** is `MEETS_REQUIREMENT` `attendance_pct >= min_attendance_pct` (the mock), and is `is_flagged` exactly "below the minimum"? Is `attendance_pct` rounded (the mock uses 1 decimal)?
45. **Access codes:** is a trainer's other batch / a student's non-enrolled batch 403 `BATCH_ACCESS_DENIED` (or plain `FORBIDDEN`), and an unknown id 404?
46. **Question bank (ELAM-190):** the ticket has the **trainer** create questions per batch, but the earlier design had the **Super Admin** create the bank and trainers only publish tests from it. Which is right? Are closed batches read-only for questions? Are there length limits, and can questions be edited or deleted (not built)?
47. **Reports endpoints (ELAM-178):** are the paths `GET /api/admin/reports` and `GET /api/admin/reports/export.csv`, and the filter parameters `program_id` and `institution_id`? Is the JSON response wrapped in `{ success, data }` like the others?
48. **Metric definitions:** what is `completion_pct` (students who completed every module? passed the final test?) and `certification_rate_pct` (certificates issued ÷ enrolled, or ÷ eligible)? Both are placeholders in the mock until Epic 5.
49. **Attendance weighting:** is `avg_attendance_pct` the average over students (each student counts once per batch — the mock) or the average of the batch averages? Are students with no records left out (the mock leaves them out)?
50. **Totals:** is `total_students` distinct students or enrolments (the mock: distinct)? Does `total_programs` count archived programs (the mock: yes, with no filter), and what is it when only an institution is selected?
51. **Breakdown rows:** will `rows` be sent (per batch), and with which fields? Is there paging for large numbers of batches?
52. **CSV export:** the columns and their order, header names, UTF-8 with or without a BOM (Excel needs a BOM for "—" and Indian names), number format (`77.9` or `77.9%`), and whether errors come back as JSON with an error status.
53. **Date range:** should the reports and export take `from` / `to` dates (by batch dates or attendance dates)? Not built yet.

**Epic 3 assessments (ELAM-192, 194, 195, 196 against APIs ELAM-191, 192, 193) — please confirm:**

54. **Student test list:** is there a `GET /api/student/tests` (all tests in the student's batches, with status and attempt status), and a `GET /api/student/tests/:id` for one test? The frontend assumes both; the dashboard's upcoming tests use the list.
55. **Resume:** is there a `GET /api/test-attempts/:id` to reload a running attempt after a refresh (questions + `saved_answers`, no correct options)? Or should `POST /tests/:id/start` return the running attempt instead of 409 `ATTEMPT_IN_PROGRESS`?
56. **Time fields:** will the start (and resume) response include `server_time` and `deadline_at`? Without `server_time` a wrong device clock shows the wrong time left. What grace period does the server allow after the deadline?
57. **Refusal codes and statuses:** are they `TEST_NOT_OPEN` (with `details.opens_at`), `TEST_CLOSED`, `NO_ATTEMPTS_LEFT` (`details.attempts_used`, `max_attempts`), `ATTEMPT_IN_PROGRESS` (`details.attempt_id`), `ATTENDANCE_BELOW_REQUIREMENT` (`details.attendance_pct`, `min_attendance_pct`)? Which are 403 and which 409? Is there a code for "already passed" (the mock uses `TEST_ALREADY_PASSED`), and for an already-published test or a second submit (`TEST_ALREADY_PUBLISHED`, `ATTEMPT_ALREADY_SUBMITTED`)? Another user's test or attempt: 403 `TEST_ACCESS_DENIED`?
58. **"Attempt X of Y":** is Y = 1 + `program.max_retakes`? Does X count finished attempts only, or also the running one? Will the server send `max_attempts`, `attempts_used`, `can_retake` and a reason, so the frontend never works out the limits?
59. **Per-question review:** should results ever show the questions with the student's answers and the correct ones (after the window closes)? The UI shows scores only, and never shows the questions again after submit.
60. **Attendance not evaluated:** can a student with **no attendance records yet** (`NOT_EVALUATED`) start a test? The mock lets them; only `BELOW_REQUIREMENT` is refused.
61. **Trainer status and summary:** will `GET /batches/:id/tests` always send `status` (SCHEDULED / OPEN / CLOSED; see 66) and `GET /trainer/tests/:id/results` send `summary { passed, failed, not_attempted }`? The UI works both out for display when missing.
62. ~~Publish details~~ — superseded by the ELAM-192 rework: there is no publish step (`PATCH /tests/:id/publish` is removed). Can a created test be edited or deleted (not built)?
63. **Opening time:** is "open not in the past" checked by the server too, and with what slack (the mock allows 2 minutes; the form 1 minute)? A closed batch refuses creation with `BATCH_CLOSED` (the mock).

**ELAM-139 Browse by Program and the ELAM-192 rework (25 Dec 2026) — please confirm:**

64. **Question selection:** does `POST /api/batches/:id/tests` accept `question_ids`, or only `question_count`? The frontend sends **both** (`question_count` = number of ids). If only the count is accepted, which questions does the server pick, and are they fixed for every student?
65. **Total marks:** is `total_marks` supported? Is it entered by the trainer (the form's optional field) or computed by the server (e.g. 1 per question, or per-question marks)? Is it sent on the trainer list and the student list?
66. **Status always sent:** will the trainer list always include `status` (SCHEDULED / OPEN / CLOSED), and the student list always include `test_status` and `attempt_status` (IN_PROGRESS / SUBMITTED / null)? The browser no longer works any status out (a missing trainer status shows "—").
67. **Field names:** the trainer create body and list use `open_at` / `close_at` (from the ticket), while the student shapes use `opens_at` / `closes_at`. Which naming does the backend use — one for both?
68. **Minimum questions:** the mock refuses fewer than **3** questions with `INSUFFICIENT_BANK_QUESTIONS { required: 3, selected, available }` — **this minimum is assumed**. What is the real minimum (or is it 1), and what `details` come with it?
69. **Roster endpoint:** is it `GET /api/batches/:id/roster` returning `{ batch, trainers, students }` (Super Admins never included; a student in several batches listed in each), or should the frontend use `GET /api/users?batch_id=` (paged) instead? Are inactive students included (the mock: yes, marked Inactive)?
70. **Program filter and counts:** does `GET /api/batches` accept `program_id`? Will programs carry `institution_count` (and `batch_count`) for the Browse cards? Is there an institutions-by-program endpoint, or is deriving them from the program's batches right?

**Epic 4 capstone (ELAM-24, 26, 87, 342) — please confirm:**

71. **Loading the saved project:** do `GET /trainer/batches` and `GET /student/enrollments` carry `project_title`, `project_brief`, `project_deadline` and `project_rules` per batch (assumed), or is there a `GET /api/batches/:id/project-config`? What does the PATCH return?
72. **Deadline format and time zone:** is `project_deadline` an ISO date-time in UTC (the frontend sends `toISOString()`), and is "within the batch dates" from the start date 00:00 to the end date 23:59:59 in which time zone (IST?)? Is the code `DEADLINE_OUT_OF_RANGE`?
73. **my-team shape:** is it `{ mode: "TEAM" | "SOLO" | null, team?: { id, team_code, leader_id, members: [{ student_id, full_name, email, role }] } }`? What do `POST /batches/:id/solo` and `DELETE /teams/:id/members/:studentId` return?
74. **Team-create body:** is the field `member_ids` (batchmates only, the caller added as leader), and does `max_team_size` include the leader? Is the team code format `<PREFIX>-T-0001`, numbered per program?
75. **Team changes after creation:** can the leader add members later, can a member leave, and can the team be deleted? Is removing allowed after a submission or after the deadline? (The UI offers only leader-removes-member before the deadline.)
76. **Solo → team switch:** can a solo student later create or join a team (or the reverse)? The UI treats registration as final (`ALREADY_IN_TEAM`).
77. **Submission field names:** multipart `file`, JSON `{ repo_url }` — right? Can a submission have both a file and a link? Is `.ppt` only, or also `.pptx`; is 20 MB the limit; is a GitHub link checked for existence?
78. **my-submission and history:** is the shape `{ mode, team_code?, submission, history?, deadline, can_submit?, can_resubmit?, reason? }` with `history` = earlier versions (with their reviews)? Is `file_url` an API path that needs the token, or a signed URL?
79. **Review endpoints:** are they `GET /api/batches/:id/project-submissions?status=`, `GET /api/project-submissions/:id` and `POST /api/project-submissions/:id/review`? Is the list one row per team / solo student (latest version)?
80. **Score:** is the range 0–100, are decimals allowed (how many?), and will the details send `score_min` / `score_max`? Is a score required for Needs changes?
81. **Feedback:** is feedback required for Needs changes only (the UI), or for every review? Any length limit (the UI: 5,000)?
82. **Stale reviews:** will the review body accept `version` and refuse a review of an older version with 409 `NOT_LATEST_VERSION`? Who sets `UNDER_REVIEW` (opening the details? an explicit action?) — the UI never sends it.
83. **Error codes:** please confirm the names and statuses: `PROJECT_NOT_CONFIGURED`, `DEADLINE_OUT_OF_RANGE`, `ALREADY_IN_TEAM`, `STUDENT_NOT_IN_BATCH`, `TEAM_SIZE_EXCEEDED`, `SOLO_NOT_ALLOWED`, `TEAM_NOT_ALLOWED`, `NOT_TEAM_LEADER`, `CANNOT_REMOVE_LEADER`, `NOT_REGISTERED`, `DEADLINE_PASSED`, `ALREADY_APPROVED`, `RESUBMIT_NOT_ALLOWED`, `INVALID_FILE`, `INVALID_REPO_URL`, `INVALID_REVIEW_STATUS`, `SCORE_OUT_OF_RANGE`, `NOT_LATEST_VERSION`, `BATCH_CLOSED`.
84. **Closed and passed:** after the deadline, can a team still be formed or a solo registration made (the UI hides both)? Can a trainer still review after the batch is closed? (Since the demo fixes the mock refuses with 409 `BATCH_CLOSED` — see question 100.)

**Epic 5 certification (ELAM-28, 30, 88, 411, 431) — please confirm:**

85. **Close batch:** is it `POST /api/admin/batches/:id/close`, returning `{ batch: { id, status, closedAt }, eligibility: { status } }`? Is the eligibility check **asynchronous** (`PENDING`, then `COMPLETED`) or done in the same request? Codes `BATCH_ALREADY_CLOSED` (409) and `BATCH_NOT_CLOSABLE` (422) — right? When is a batch not closable (not started? before the end date? no students?)
86. **Can-close flag:** will batches carry `can_close` and `close_blocked_reason` (and `closed_at`), so the UI never guesses? Or should the UI just try and show the server's refusal?
87. **Eligibility results:** is it `GET /api/admin/batches/:id/eligibility` with `{ status, summary: { evaluated, eligible, notEligible }, students: [...] }`? Are names camelCase (`studentId`, `notEligible`, `closedAt`) as in the ticket, while other endpoints use snake_case? Is it paged for big batches?
88. **Reason format:** are the reason codes `ATTENDANCE_BELOW_MIN`, `ASSESSMENT_BELOW_MIN`, `COURSE_INCOMPLETE`, `PROJECT_NOT_APPROVED`, each with a ready-to-show `message` and optional `required` / `actual` numbers (percent)? Are there other codes?
89. **Certificate status for the student:** does each `GET /api/student/enrollments` item carry `certificate: { status, certificateUid?, issuedAt?, reasons? }` (null until the batch closes), or is there a separate endpoint (e.g. `GET /api/student/certificates`)? What status does a student see while the batch's eligibility is still `PENDING`?
90. **Certificate download errors:** for `GET /api/student/batches/:id/certificate`, please confirm `404 CERTIFICATE_NOT_FOUND`, `409 CERTIFICATE_NOT_ISSUED`, and revoked as `410` or `409 CERTIFICATE_REVOKED`. Is the same endpoint used for inline preview (`Content-Disposition: inline`)?
91. **Verify not found:** does `GET /api/public/verify/:uid` answer **404** or **200 `{ status: "NOT_FOUND" }`** for an unknown ID (the UI handles both)? What does a **revoked** ID return (the UI shows "cannot be verified" for any status other than VALID)? Is there rate limiting (and a 429 the UI should word)?
92. **Report query names:** are the filters `program_id` and `institution_id` on both `GET /api/admin/reports` and `GET /api/admin/reports/export.csv`? How are completion % and certification rate defined (the mock: completed ÷ enrolled; issued ÷ evaluated in closed batches)?
93. **CORS:** please send **`Access-Control-Expose-Headers: Content-Disposition`** on the PDF and CSV responses, or the browser can't read the file name (the UI then falls back to its own name).
94. **File names:** what is the PDF file name format (the UI's fallback is `Edunet-Certificate-<batchCode>-<certificateUid>.pdf`) and the CSV name format (fallback `edunet-report-<yyyy-mm-dd>[-<program>][-<institution>].csv`)? Does the CSV keep the six-metric block plus per-batch rows, or only one of them?

**Trainer Solo permission (§2.16) — for Rishivarun:**

95. **`allow_solo` storage:** can `allow_solo` be stored per batch in the project config (saved by `PATCH /api/batches/:id/project-config`), with a default of **false**? Should the trainer's batch data also return `solo_participant_count`?
96. **Student flags:** will `GET /api/batches/:id/my-team` (or the student's project info) return **`solo_allowed`** and **`team_allowed`**, computed by the backend? Until then the frontend falls back to `project_mode` + `allow_solo` in one helper.
97. **Error codes:** which code and status when Solo isn't allowed — the frontend assumes **`SOLO_NOT_ALLOWED`** (403 when the trainer hasn't allowed it, 409 in a TEAM program as before) — and what does `PATCH` return when `allow_solo` is sent for a SOLO or TEAM program (the frontend assumes **422 `SOLO_SETTING_LOCKED`**)?
98. **Turning Solo off:** do students who already registered Solo **stay Solo**? The frontend assumes **yes**: existing Solo students keep their Solo view and can submit; only new Solo registrations are blocked.
99. **Jira:** this differs from ELAM-27 / ELAM-304 (Solo decided by the program only), so it needs a new ticket or an update to those stories and to the API story ELAM-26 / ELAM-24.

**Demo testing fixes (`v0.8.2-demo-fixes`) — please confirm:**

100. **`BATCH_CLOSED`:** will every change to a closed batch (edit, delete, test start / autosave / submit, project review, attendance, questions, test and project setup, teams, submissions) return **409 `BATCH_CLOSED`** (§5.10)? Should `GET /api/batches` send `can_edit` and `can_delete`?
101. **ENDED status:** should the backend send `status: "ENDED"` for a batch past its `end_date` that isn't closed yet, or keep `ACTIVE` until it is closed (today's assumption; the UI shows an "Ended — ready to close" hint from `end_date`)? Which time zone decides "past" — the frontend uses IST.
102. **Student count:** is `total_students` in `GET /api/admin/reports` **unique students** (the mock and the UI label "Students (unique)") — one student in two batches counts once — while `student_count` on a batch and in the report rows is that batch's **enrolments** ("Enrolled")? Should the report also send `total_enrolments`, so both numbers come from the server?
103. **Test window:** will `POST /api/batches/:id/tests` refuse a window that opens before the batch's start date or closes after its end date (400 `VALIDATION_ERROR` with `fields.open_at` / `fields.close_at`)? Are batch days IST, from 00:00 to 23:59:59?
104. **Student test batch status:** will `GET /api/student/tests` items carry `batch.status`, so a closed batch's tests show "This batch is closed" instead of Start?
