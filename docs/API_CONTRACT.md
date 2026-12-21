# Edunet Unified LMS: API contract expected by the frontend

> Generated from the frontend code on 21 Dec 2026. If the backend needs a different shape, tell Yash and the frontend will adapt.

This document lists every endpoint the frontend calls today, what it sends, what it expects back, and which error codes change what the user sees. It covers Epic 1 (auth) and Epic 2 (Super Admin: programs, institutions, courses, batches).

**Sources (read these if anything here is unclear):**

| What | File |
|---|---|
| HTTP client, envelopes, auth headers | `src/api/client.ts`, `src/types/api.ts` |
| Auth calls | `src/api/auth.ts`, `src/types/auth.ts` |
| Super Admin calls | `src/api/admin.ts`, `src/types/admin.ts` |
| Error code names | `src/api/errorCodes.ts` |
| How refused deletes/archives are explained | `src/lib/lifecycle.ts` |
| Working reference implementation (fake API) | `src/mocks/handlers.ts` (auth), `src/mocks/adminHandlers.ts` (Super Admin) |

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
| `GET /api/programs` | Programs list, ELAM-109 | Super Admin | none (all programs, active and archived) | `Program[]` | — | **Assumed (please confirm)** |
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
| `GET /api/batches/:id` | Batch detail page | Super Admin | none | `Batch` | 404 (shows "Batch not found") | Named in Jira |
| `POST /api/batches` | Create batch, ELAM-50 | Super Admin | `BatchInput` (§3) | `Batch` with a server-generated `batch_code`, `status: "ACTIVE"`, `student_count: 0` | 400 `VALIDATION_ERROR` (missing pick; end date not after start); 409 `ENTITY_ARCHIVED_FOR_NEW_BATCH` (archived program or institution) | Named in Jira |
| `PUT /api/batches/:id` | Edit batch, ELAM-134 | Super Admin | `BatchInput` (never `batch_code`) | `Batch` (same `batch_code`) | same as create, but keeping the batch's **existing** archived program/institution is allowed; 404 | Named in Jira |
| `DELETE /api/batches/:id` | Delete batch, ELAM-135 | Super Admin | none | `null` | 409 `BATCH_HAS_RECORDS` (has students, attendance or results); 404 | Named in Jira |

### 2.6 Users / trainers

| Method and path | Used by | Who | Request | Success `data` | Errors | Status |
|---|---|---|---|---|---|---|
| `GET /api/users?role=TRAINER` | Trainer dropdown in the batch form, ELAM-50 / ELAM-134 | Super Admin | query `role=TRAINER` | `Trainer[]`, **including inactive trainers** (the UI hides them for new picks but needs them to label a batch's current trainer "(inactive)") | — | **Assumed (please confirm)** |

---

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
  status: "ACTIVE" | "CLOSED";    // reads only
  student_count: number;          // reads only
}
// BatchInput = program_id, institution_id, course_id, trainer_id, start_date, end_date

interface Trainer {      // item of GET /api/users?role=TRAINER; reads all
  id: Id;
  full_name: string;
  email: string;
  is_active: boolean;
}
```

The list screens show names, so please include `program_name`, `institution_name`, `course_title` and `trainer_name` in every `Batch` response. **Lifecycle fields (`status`, `archived_at`, `archived_by`) are never sent from forms;** the server sets them.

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
| Batch | it has students, attendance or results | 409 `BATCH_HAS_RECORDS` |

### 5.7 Auth rules
- **Login role:** the `role` sent must match the account's registered role, or 403 `AUTH_ROLE_MISMATCH`. The mock checks it only after the password is correct.
- **First login:** while `is_first_login` is true, every endpoint except change-password should return 403 `FORCE_PASSWORD_CHANGE`. The frontend also blocks its own screens until the password is changed. (The mock relies on the frontend block and doesn't return this code.)
- **Lockout:** 5 wrong passwords in a row → 423 `AUTH_ACCOUNT_LOCKED`. The mock sends `details.attempts_left` with each 401 and puts the count in the `message`. The UI shows the `message` and doesn't read `attempts_left`.
- **Deactivated account:** 403 `AUTH_ACCOUNT_INACTIVE`.
- **Reset tokens:** unknown or used → 400 `RESET_TOKEN_INVALID`; expired → 400 `RESET_TOKEN_EXPIRED`. Both show a "Request a new link" button.
- **Forgot password:** always 200, whether or not the email exists.

---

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

## 7. Where the frontend code and the mock differ

| Topic | Frontend code | Mock (`src/mocks/`) |
|---|---|---|
| Unpublished course / inactive trainer on a batch | The form offers only published courses and active trainers for new picks | Doesn't check course or trainer state on create or edit |
| `FORCE_PASSWORD_CHANGE` | Handled on any response | Never returned (the frontend's own guard does the blocking) |
| `attempts_left` | Not read; the `message` is shown | Sent in `details` on 401 |
| `DUPLICATE_INSTITUTION_CODE`, `COURSE_HAS_NO_MODULES`, `INVALID_CURRENT_PASSWORD`, `VALIDATION_ERROR`, `FORBIDDEN`, `NOT_FOUND` | Not in `src/api/errorCodes.ts`; the UI shows the `message` (any 409 on institution create is treated as a duplicate code) | Returned by the mock |
| Admin endpoints without a valid admin token | Would log the user out on 401 | Returns 403 `FORBIDDEN`, never 401 |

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
16. **Trainer list:** is it `GET /users?role=TRAINER`, returning `{ id, full_name, email, is_active }` including inactive trainers?
17. **Password policy:** is it 8+ characters with an uppercase letter, a lowercase letter and a number?
18. **Batch code prefix:** how is it chosen? The `Program` model has no prefix field.
19. **Pagination and search:** the frontend loads full lists and filters in the browser. If lists will be paged, please share the query parameters and the response shape (e.g. `{ items, total }`).
20. **Session refresh:** the user is cached in `localStorage`. A `GET /auth/me` would let the app refresh it on reload.
