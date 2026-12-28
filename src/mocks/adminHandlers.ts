import { delay, http, HttpResponse, type PathParams } from "msw";
import type { Batch, Course, CourseModule, Institution, Program } from "@/types/admin";
import type { EmailStatus, Gender, ImportRow, User } from "@/types/users";
import type { Role } from "@/types/auth";
import { batchClosures, deactivatedEmails, mockFailing } from "./sharedState";

/**
 * In-browser fake API for Epic 2 (ELAM-2): programs (ELAM-90), institutions (ELAM-9),
 * courses (ELAM-11), batches (ELAM-13), the user directory (ELAM-138) and student CSV import (ELAM-136).
 * Frontend testing only — not backend code.
 * Only the Super Admin token (admin@edunet.org → mock-token-1) is accepted; anyone else gets 403.
 * State lives in memory and resets on page reload.
 * Test switch (ELAM-179): localStorage.mockFail containing "admin-recent-batches" makes GET /api/batches return 500
 * (the dashboard's Recent batches section; the Batches list page uses the same endpoint, so it fails too).
 * More switches (ELAM-139 Browse by Program): "browse-programs" → GET /api/programs returns 500;
 * "batch-roster" → GET /api/batches/:id/roster returns 500.
 * Browse by Program (assumed): GET /api/batches?program_id= filters by program; GET /api/batches/:id/roster returns
 * { batch, trainers, students } without Super Admins; GET /api/users?batch_id= is the alternative listing.
 * Program 5 has no batches (Epic 4: program 2 now has S4FA-2026-001); Priya (3) and students 100–110 are in several batches.
 *
 * Seed cases:
 * | Seed                                               | Status   | Batches                                   | Lets you test                                   |
 * |----------------------------------------------------|----------|-------------------------------------------|-------------------------------------------------|
 * | Program "Skills4Future — Foundation Course"        | Active   | Active S4F-2026-001 (+ others)            | Delete and archive both blocked                 |
 * | Program "Skills4Future — Advanced Course"          | Active   | Active S4FA-2026-001 (Epic 4)             | Delete blocked (was "Delete allowed")           |
 * | Program "AICTE Green Skills 2025"                  | Active   | Only closed AICTE-2025-004                | Delete → ARCHIVE_ONLY; archive allowed          |
 * | Program "Faculty Development Program 2024"         | Archived | Closed FDP-2024-001                       | Edit disabled; reactivate                       |
 * | Program "Digital Literacy Drive 2025"               | Active   | None                                      | Delete refused: linked announcements / requests |
 * | Institution GECN-MH-014                            | Active   | Active batch                              | Delete and archive blocked                      |
 * | Institution PSG                                    | Active   | Closed batch only                         | Archive allowed (delete → archive only)         |
 * | Institution ITI-PUSA                               | Active   | None                                      | Delete allowed                                  |
 * | Institution GPP-MH-031                             | Archived | Closed FDP-2024-001                       | Creating code gpp-mh-031 offers reactivation    |
 * | Institution KITK-MH-009                            | Active   | Closed batch, certificate PDFs generating | Archive blocked                                 |
 * | Course "Skills4Future Foundation Course"           | Published| Used by batches                           | Course delete blocked; module 2 has progress    |
 * | Course "AI Ethics Primer"                          | Draft    | Used by FDP-2024-001                      | 0 modules, so Publish is disabled               |
 * | Course "Workplace Communication Basics"            | Published| None                                      | Course delete allowed                           |
 * | Course "Digital Safety Essentials"                 | Draft    | None                                      | Any reorder fails (module 3 was removed on the  |
 * |                                                    |          |                                           | server), so the order rolls back                |
 * | Course "Digital Skills Starter" (Epic 3)           | Published| S4F-2026-003                              | Video, working PDF, broken PDF, plain link,     |
 * |                                                    |          |                                           | several materials, a module with no material    |
 * | Course "Course Under Review" (Epic 3)              | Draft    | AICTE-2025-004                            | Course unpublished after batch creation         |
 * | Course "Skills4Future Advanced Course" (demo fix)  | Published| S4FA-2026-001, S4FA-2026-002              | Course delete blocked                           |
 * Trainers: Ravi Trainer and Meera Iyer (active), Arjun Patel (inactive), plus the trainers in the user seed below.
 * Batch S4F-2026-002 has 0 students, so it can be deleted; the others have students.
 * Every batch has a real enrolment set (see `enrolled`), and student_count is always that set's size.
 * Epic 3: Ravi Trainer (id 2) teaches S4F-2026-001, S4F-2026-003 and the closed AICTE-2025-004.
 * Priya Student (id 3) is enrolled in those same three batches (two programs). See learningHandlers.ts.
 * Epic 5: Priya is also in the closed FDP-2024-001 (replacing student 123, so its count stays 25) and in two new closed
 * batches at KIT, S4F-2025-008 (certificate PDFs generating) and S4F-2025-009 (certificates issued), both taught by
 * Arjun Patel. That gives her one closed batch per certificate status (see certificatesHandlers.ts). Batches now carry
 * can_close / close_blocked_reason / closed_at (assumed); POST /api/admin/batches/:id/close is in certificatesHandlers.ts.
 * Trainer Solo permission: S4FA-2026-002 (Meera Iyer, S4F Advanced = BOTH, 8 students, not Priya) has Solo turned off,
 * while S4FA-2026-001 has it on (see projectsHandlers.ts).
 * Batch FDP-2026-001 (active, no students) has the same retired picks as FDP-2024-001, so the edit form's "(archived)" /
 * "(unpublished)" / "(inactive)" labels can be seen on a batch that can still be edited (closed batches can't).
 * Batch FDP-2024-001 uses an archived program and institution, an unpublished course and an inactive
 * trainer, so its edit form shows each current pick marked "(archived)", "(unpublished)" or "(inactive)".
 *
 * User directory (GET/POST /api/users, GET/PUT /api/users/:id, PATCH …/deactivate, POST …/resend-invite):
 * - 60 seed users: 3 Super Admins, 8 trainers, 49 students (year, branch, gender). Includes inactive, locked and
 *   first-login users, and every invite status (PENDING, SENT, FAILED, null = not sent yet). 7 invites are FAILED.
 * - Search (q, name or email), role, is_active, is_locked, email_status (PENDING|SENT|FAILED|NONE), page, limit (max 100).
 *   Returns { items, total, page, limit }, sorted by name.
 * - Duplicate email → 409 USER_EMAIL_EXISTS; duplicate phone → 409 USER_PHONE_EXISTS; deactivating yourself →
 *   403 CANNOT_DEACTIVATE_SELF; changing your own role → 403; resend to an inactive user → 409 USER_INACTIVE.
 * - New users start PENDING and become SENT about 4 seconds later (FAILED if the email contains "fail" or "invalid").
 * - Resend: an email containing "invalid" stays FAILED (Rohit Verma); any other active user becomes SENT (Kavita Joshi).
 * - Deactivating Ravi (trainer@edunet.org) or Priya (student@edunet.org) also blocks their demo login.
 *
 * Student CSV import (POST /api/batches/:id/import-students, multipart field `file`):
 * - Required columns: full_name,email,phone,year,branch,gender. Row numbers are file lines (the header is row 1).
 * - Each row is checked for missing fields, a valid email and Indian mobile, year 1–4, a known branch,
 *   gender Female|Male|Other, and the batch's program eligibility (years, branches, gender).
 * - DUPLICATE (counted in `duplicates`, not `rejected`): email or phone already in this batch, already used by
 *   another user, or the same as an earlier imported row in the file.
 * - Imported students join the batch (student count goes up) and the user directory. Their invite is PENDING,
 *   then SENT; an email containing "fail" makes it FAILED.
 * - Errors: missing columns → 400 CSV_MISSING_COLUMNS (details.missing); empty or header only → 400 CSV_EMPTY;
 *   closed batch → 409 BATCH_CLOSED.
 * - Test switches by file name: server-error.csv → 500; weird.csv → 200 with an unexpected shape;
 *   a name containing "legacy" → the older { errors: [{ row, email, reason }] } shape with no duplicates;
 *   "with-url" → adds error_csv_url (GET …/import-errors/:token, CSV, needs the admin token);
 *   "broken-url" → an error_csv_url that returns 404.
 * - S4F-2026-001 already has Priya and 41 seed students (ids 100–140), so their emails come back as "Already in this batch".
 */

const ADMIN_AUTH = "Bearer mock-token-1";
const ADMIN_NAME = "Asha Admin";

type MockProgram = Omit<Program, "batch_count"> & { code_prefix: string };
type MockInstitution = Omit<Institution, "batch_count">;
type MockCourse = Omit<Course, "module_count"> & { modules: CourseModule[] };
type MockBatch = Pick<Batch, "id" | "batch_code" | "program_id" | "institution_id" | "course_id" | "trainer_id" | "start_date" | "end_date" | "status" | "student_count"> & { certificates_generating: boolean; closed_at?: string | null };

const active = { status: "ACTIVE" as const, archived_at: null, archived_by: null };
const ALL_BRANCHES = ["Computer Science", "Information Technology", "Electronics & Communication", "Electrical", "Mechanical", "Civil", "Chemical", "AI & Data Science", "Biotechnology", "Diploma (any)"];

const programs: MockProgram[] = [
  { id: 1, code_prefix: "S4F", name: "Skills4Future — Foundation Course", sponsor: "Shell India · Edunet Foundation", eligibility_years: [2, 3, 4], eligibility_branches: ALL_BRANCHES, eligibility_gender: "ANY", min_attendance_pct: 75, pass_pct: 40, max_retakes: 1, project_mode: "TEAM", max_team_size: 3, project_required: true, cert_template_id: "cert-cobranded", trainer_messaging_enabled: true, ...active },
  { id: 2, code_prefix: "S4FA", name: "Skills4Future — Advanced Course", sponsor: "Shell India · Edunet Foundation", eligibility_years: [3, 4], eligibility_branches: ["Computer Science", "Information Technology", "AI & Data Science", "Electronics & Communication", "Electrical"], eligibility_gender: "ANY", min_attendance_pct: 80, pass_pct: 50, max_retakes: 1, project_mode: "BOTH", max_team_size: 3, project_required: true, cert_template_id: "cert-merit", trainer_messaging_enabled: true, ...active },
  { id: 3, code_prefix: "AICTE", name: "AICTE Green Skills 2025", sponsor: "AICTE", eligibility_years: [1, 2, 3, 4], eligibility_branches: ["Civil", "Mechanical", "Chemical"], eligibility_gender: "FEMALE", min_attendance_pct: 70, pass_pct: 40, max_retakes: 2, project_mode: "SOLO", max_team_size: null, project_required: true, cert_template_id: "cert-standard", trainer_messaging_enabled: false, ...active },
  { id: 5, code_prefix: "DLD", name: "Digital Literacy Drive 2025", sponsor: "Edunet Foundation", eligibility_years: [1, 2], eligibility_branches: ALL_BRANCHES, eligibility_gender: "ANY", min_attendance_pct: 75, pass_pct: 40, max_retakes: 1, project_mode: "SOLO", max_team_size: null, project_required: false, cert_template_id: "cert-standard", trainer_messaging_enabled: true, ...active },
  { id: 4, code_prefix: "FDP", name: "Faculty Development Program 2024", sponsor: "Edunet Foundation", eligibility_years: [4], eligibility_branches: ["Diploma (any)"], eligibility_gender: "ANY", min_attendance_pct: 60, pass_pct: 35, max_retakes: 0, project_mode: "SOLO", max_team_size: null, project_required: false, cert_template_id: "cert-standard", trainer_messaging_enabled: false, status: "ARCHIVED", archived_at: "2025-03-31T10:00:00Z", archived_by: ADMIN_NAME },
];

const institutions: MockInstitution[] = [
  { id: 1, name: "Government College of Engineering, Nagpur", code: "GECN-MH-014", state: "Maharashtra", district: "Nagpur", contact_person: "Dr. Sunil Deshmukh", contact_phone: "9822012345", contact_email: "principal@gcoen.ac.in", ...active },
  { id: 2, name: "PSG College of Technology", code: "PSG", state: "Tamil Nadu", district: "Coimbatore", contact_person: "Prof. Lakshmi Narayanan", contact_phone: "9443098765", contact_email: "placements@psgtech.ac.in", ...active },
  { id: 3, name: "ITI Pusa", code: "ITI-PUSA", state: "Delhi", district: "New Delhi", contact_person: "Mr. Rakesh Kumar", contact_phone: "9810011223", contact_email: "itipusa@delhi.gov.in", ...active },
  { id: 4, name: "Government Polytechnic, Pune", code: "GPP-MH-031", state: "Maharashtra", district: "Pune", contact_person: "Mrs. Anjali Kulkarni", contact_phone: "9890054321", contact_email: "office@gppune.ac.in", status: "ARCHIVED", archived_at: "2025-06-30T09:00:00Z", archived_by: ADMIN_NAME },
  { id: 5, name: "KIT's College of Engineering, Kolhapur", code: "KITK-MH-009", state: "Maharashtra", district: "Kolhapur", contact_person: "Dr. Mohan Patil", contact_phone: "9765012340", contact_email: "tpo@kitcoek.in", ...active },
];

const courses: MockCourse[] = [
  { id: 1, title: "Skills4Future Foundation Course", description: "Green skills, sustainability basics and a capstone project, delivered over 12 weeks.", is_published: true, modules: [
    { id: 11, title: "Welcome and orientation", sequence_order: 1, material_type: "VIDEO_LINK", material_url: "https://www.youtube.com/watch?v=s4f-welcome" },
    { id: 12, title: "Green skills basics", sequence_order: 2, material_type: "PDF", material_url: "/files/green-skills-basics.pdf", file_name: "green-skills-basics.pdf", file_size: 2_457_600 },
    { id: 13, title: "Capstone project guide", sequence_order: 3, material_type: "PDF", material_url: "/files/capstone-guide.pdf", file_name: "capstone-guide.pdf", file_size: 812_000 },
  ] },
  { id: 2, title: "AI Ethics Primer", description: "A short introduction to fairness, privacy and responsible AI.", is_published: false, modules: [] },
  { id: 3, title: "Workplace Communication Basics", description: "Email, meetings and presentations for first jobs.", is_published: true, modules: [
    { id: 31, title: "Writing clear emails", sequence_order: 1, material_type: "VIDEO_LINK", material_url: "https://www.youtube.com/watch?v=wcb-email" },
  ] },
  { id: 4, title: "Digital Safety Essentials", description: "Passwords, phishing and safe browsing.", is_published: false, modules: [
    { id: 41, title: "Strong passwords", sequence_order: 1, material_type: "VIDEO_LINK", material_url: "https://www.youtube.com/watch?v=dse-passwords" },
    { id: 42, title: "Spotting phishing", sequence_order: 2, material_type: "PDF", material_url: "/files/phishing.pdf", file_name: "phishing.pdf", file_size: 640_000 },
    { id: 43, title: "Safe browsing checklist", sequence_order: 3, material_type: "PDF", material_url: "/files/safe-browsing.pdf", file_name: "safe-browsing.pdf", file_size: 310_000 },
  ] },
  // Epic 3 — the course learning screen's material cases (used by S4F-2026-003). Module 55 also has a
  // second material (a Vimeo video) that the student course endpoint sends in `materials` (learningHandlers.ts).
  { id: 5, title: "Digital Skills Starter", description: "Typing, files, safe internet use and online forms — the everyday digital skills for study and work.", is_published: true, modules: [
    { id: 51, title: "Getting started with computers", sequence_order: 1, material_type: "VIDEO_LINK", material_url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" },
    { id: 52, title: "Files and folders handbook", sequence_order: 2, material_type: "PDF", material_url: "/files/files-and-folders.pdf", file_name: "files-and-folders.pdf", file_size: 48_000 },
    { id: 53, title: "Internet safety handout", sequence_order: 3, material_type: "PDF", material_url: "https://files.edunet-mock.invalid/internet-safety.pdf", file_name: "internet-safety.pdf", file_size: 120_000 }, // broken link on purpose
    { id: 54, title: "Typing practice", sequence_order: 4, material_type: "VIDEO_LINK", material_url: "https://example.org/typing-practice" }, // not YouTube/Vimeo → "Open resource" card
    { id: 55, title: "Filling online forms", sequence_order: 5, material_type: "PDF", material_url: "/files/online-forms-guide.pdf", file_name: "online-forms-guide.pdf", file_size: 64_000 },
    { id: 56, title: "Wrap-up and next steps", sequence_order: 6, material_type: "VIDEO_LINK", material_url: "" }, // no learning material yet
  ] },
  // Edge case: "course unpublished after batch creation". AICTE-2025-004 was created while this course was
  // published; it has since gone back to draft, so its students see "This course isn't published yet".
  { id: 6, title: "Course Under Review", description: "Being revised by the content team.", is_published: false, modules: [] },
  // Demo fixes: the S4F Advanced batches (S4FA-2026-001/002) teach their own course, not the Foundation one.
  { id: 7, title: "Skills4Future Advanced Course", description: "Energy audits, renewable systems and a capstone project, delivered over 20 weeks.", is_published: true, modules: [
    { id: 71, title: "Advanced orientation", sequence_order: 1, material_type: "VIDEO_LINK", material_url: "https://www.youtube.com/watch?v=s4fa-welcome" },
    { id: 72, title: "Energy audit methods", sequence_order: 2, material_type: "PDF", material_url: "/files/energy-audit-methods.pdf", file_name: "energy-audit-methods.pdf", file_size: 1_920_000 },
    { id: 73, title: "Renewable system design", sequence_order: 3, material_type: "PDF", material_url: "/files/renewable-system-design.pdf", file_name: "renewable-system-design.pdf", file_size: 2_640_000 },
    { id: 74, title: "Advanced capstone guide", sequence_order: 4, material_type: "PDF", material_url: "/files/advanced-capstone-guide.pdf", file_name: "advanced-capstone-guide.pdf", file_size: 905_000 },
  ] },
];

/**
 * Modules still listed on the page but already removed on the server (as if another admin deleted them),
 * so any reorder that includes them is refused. Lets you see the order roll back after a failed save.
 */
const removedModuleIds = new Set([43]);
/** Programs whose delete is refused for records other than batches (assumed code ENTITY_HAS_LINKED_RECORDS). */
const linkedRecords = new Map<number, string>([[5, "This program has 2 linked announcements and 1 pending admin request. Remove or resolve them first, then delete the program."]]);

/** Modules students have started — they can't be deleted. */
const modulesWithProgress = new Set([12]);

// ---------- Users (ELAM-138) ----------
type MockUser = User & { id: number };
const base = { is_active: true, is_locked: false, is_first_login: false, email_status: "SENT" as EmailStatus | null, year: null, branch: null, gender: null };
const staff = (id: number, full_name: string, email: string, phone: string, role: Role, extra: Partial<MockUser> = {}): MockUser =>
  ({ ...base, id, full_name, email, phone, role, created_at: "2025-06-01T09:00:00Z", ...extra });

const FIRST = ["Aarav", "Ananya", "Rohan", "Isha", "Kabir", "Diya", "Vivaan", "Sneha", "Aditya", "Meghna", "Arjun", "Pooja", "Siddharth", "Nisha", "Harsh", "Tanvi", "Yash", "Riya", "Karan", "Simran", "Nikhil", "Aditi", "Manav", "Shreya"];
const LAST = ["Sharma", "Iyer", "Patil", "Reddy", "Gupta", "Nair", "Kulkarni", "Singh", "Das", "Menon", "Joshi", "Khan"];
const GENDER_CYCLE: Gender[] = ["MALE", "FEMALE"];

const users: MockUser[] = [
  staff(1, "Asha Admin", "admin@edunet.org", "9800000001", "SUPER_ADMIN"),
  staff(4, "Neha Kapoor", "neha.kapoor@edunet.org", "9800000004", "SUPER_ADMIN"),
  staff(5, "Vikram Rao", "vikram.rao@edunet.org", "9800000005", "SUPER_ADMIN", { is_locked: true }),
  staff(2, "Ravi Trainer", "trainer@edunet.org", "9800000002", "TRAINER", { is_first_login: true }),
  staff(10, "Meera Iyer", "meera.iyer@edunet.org", "9800000010", "TRAINER"),
  staff(11, "Arjun Patel", "arjun.patel@edunet.org", "9800000011", "TRAINER", { is_active: false }),
  staff(12, "Kavita Joshi", "kavita.joshi@edunet.org", "9800000012", "TRAINER", { email_status: "FAILED", is_first_login: true }),
  staff(13, "Sanjay Menon", "sanjay.menon@edunet.org", "9800000013", "TRAINER", { email_status: "PENDING", is_first_login: true }),
  staff(14, "Farhan Qureshi", "farhan.qureshi@edunet.org", "9800000014", "TRAINER", { email_status: null, is_first_login: true }),
  staff(15, "Deepa Nair", "deepa.nair@edunet.org", "9800000015", "TRAINER", { is_locked: true }),
  staff(16, "Rohit Verma", "rohit.verma@invalid-domain.example", "9800000016", "TRAINER", { email_status: "FAILED", is_first_login: true }),
  staff(3, "Priya Student", "student@edunet.org", "9800000003", "STUDENT", { year: 3, branch: "Computer Science", gender: "FEMALE" }),
  ...Array.from({ length: 48 }, (_, i): MockUser => {
    const first = FIRST[i % FIRST.length];
    const last = LAST[(i * 7 + Math.floor(i / FIRST.length)) % LAST.length]; // unique first + last pairs
    return {
      id: 100 + i,
      full_name: `${first} ${last}`,
      email: `${first}.${last}${i + 1}@students.example.in`.toLowerCase(),
      phone: `9${String((i + 1) * 104_729).padStart(9, "0")}`,
      role: "STUDENT",
      is_active: i % 9 !== 4,
      is_locked: i % 11 === 5,
      is_first_login: i % 3 === 0,
      email_status: i % 10 === 7 ? "FAILED" : i % 6 === 2 ? "PENDING" : i % 13 === 3 ? null : "SENT",
      year: (i % 4) + 1,
      branch: ALL_BRANCHES[i % ALL_BRANCHES.length],
      gender: i % 7 === 0 ? "OTHER" : GENDER_CYCLE[i % 2],
      created_at: new Date(Date.UTC(2025, 6 + (i % 12), 1 + (i % 27), 10)).toISOString(),
    };
  }),
];

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/**
 * Students enrolled in each batch (by batch id). student_count is always the size of this set.
 * Priya (3) is in 101, 102, 106 and 107, and (Epic 5) the closed 105, 108 and 109. Seed students overlap between batches.
 */
const enrolled = new Map<string, Set<number>>([
  ["101", new Set([3, ...range(100, 140)])], // 42
  ["102", new Set([3, ...range(114, 147)])], // 35
  ["103", new Set(range(118, 147))], // 30
  ["105", new Set([3, ...range(124, 147)])], // 25 — Epic 5: Priya replaces student 123 (still in 102), so the count and the distinct total don't change
  ["104", new Set<number>()], // 0
  ["106", new Set([3, ...range(100, 110)])], // 12
  // Epic 4: the BOTH-mode batch (S4F Advanced). Priya plus 14 batchmates (4 of them still free to join a team).
  ["107", new Set([3, ...range(111, 124)])], // 15
  // Epic 5: two past S4F batches at KIT, so Priya has one closed batch per certificate status.
  ["108", new Set([3, ...range(125, 138)])], // 15 — certificate PDFs still generating (Priya: ELIGIBLE)
  ["109", new Set([3, ...range(130, 144)])], // 16 — certificates issued (Priya: ISSUED)
  // Trainer Solo permission: Meera Iyer's BOTH batch with Solo still off (Priya isn't in it).
  ["110", new Set(range(120, 127))], // 8 (was range 120–128 = 9 by mistake)
]);
const enrolledIn = (batchId: unknown) => {
  const key = String(batchId);
  if (!enrolled.has(key)) enrolled.set(key, new Set());
  return enrolled.get(key)!;
};
const isTrainer = (id: unknown) => users.find((u) => same(u.id, id) && u.role === "TRAINER");
const requesterId = (r: Request) => r.headers.get("Authorization")?.replace("Bearer mock-token-", "");
const failsInvite = (email: string) => /fail|invalid/i.test(email);

/** New invites start PENDING and are "delivered" a few seconds later, unless the address is a test failure. */
function sendInvite(u: MockUser, failWhen: (email: string) => boolean) {
  if (failWhen(u.email)) { u.email_status = "FAILED"; return; }
  u.email_status = "PENDING";
  setTimeout(() => { if (u.email_status === "PENDING") u.email_status = "SENT"; }, 4000);
}

const batches: MockBatch[] = [
  // Demo fixes: runs 12 Oct 2026 – 30 Apr 2027, so its open tests, sessions and project deadline sit inside its dates.
  { id: 101, batch_code: "S4F-2026-001", program_id: 1, institution_id: 1, course_id: 1, trainer_id: 2, start_date: "2026-10-12", end_date: "2027-04-30", status: "ACTIVE", student_count: 42, certificates_generating: false },
  // Epic 3: moved to Ravi, and its course is the draft "Course Under Review" (see course 6).
  { id: 102, batch_code: "AICTE-2025-004", program_id: 3, institution_id: 2, course_id: 6, trainer_id: 2, start_date: "2025-07-01", end_date: "2025-10-31", status: "CLOSED", student_count: 35, certificates_generating: false },
  { id: 103, batch_code: "S4F-2025-007", program_id: 1, institution_id: 5, course_id: 1, trainer_id: 10, start_date: "2025-08-04", end_date: "2025-11-28", status: "CLOSED", student_count: 30, certificates_generating: true },
  { id: 105, batch_code: "FDP-2024-001", program_id: 4, institution_id: 4, course_id: 2, trainer_id: 11, start_date: "2024-06-03", end_date: "2024-09-27", status: "CLOSED", student_count: 25, certificates_generating: false },
  { id: 104, batch_code: "S4F-2026-002", program_id: 1, institution_id: 1, course_id: 1, trainer_id: 10, start_date: "2026-03-02", end_date: "2026-06-30", status: "ACTIVE", student_count: 0, certificates_generating: false },
  // Epic 3: Ravi's second active batch; no attendance sessions and an empty question bank.
  { id: 106, batch_code: "S4F-2026-003", program_id: 1, institution_id: 1, course_id: 5, trainer_id: 2, start_date: "2026-09-07", end_date: "2027-01-29", status: "ACTIVE", student_count: 12, certificates_generating: false },
  // Epic 4: Ravi's batch on S4F Advanced (project mode BOTH, max team size 3), so a student can choose solo or a team.
  { id: 107, batch_code: "S4FA-2026-001", program_id: 2, institution_id: 1, course_id: 7, trainer_id: 2, start_date: "2026-11-02", end_date: "2027-03-31", status: "ACTIVE", student_count: 15, certificates_generating: false },
  // Epic 5: past batches with Arjun Patel (inactive now) at KIT, for the certificate statuses (see certificatesHandlers.ts).
  { id: 108, batch_code: "S4F-2025-008", program_id: 1, institution_id: 5, course_id: 1, trainer_id: 11, start_date: "2025-09-01", end_date: "2025-12-19", status: "CLOSED", student_count: 15, certificates_generating: true, closed_at: "2025-12-22T10:00:00.000Z" },
  { id: 109, batch_code: "S4F-2025-009", program_id: 1, institution_id: 5, course_id: 1, trainer_id: 11, start_date: "2025-10-06", end_date: "2026-01-30", status: "CLOSED", student_count: 16, certificates_generating: false, closed_at: "2026-02-02T10:00:00.000Z" },
  // Trainer Solo permission: a second BOTH batch (S4F Advanced) taught by Meera Iyer, Solo not allowed yet (projectsHandlers.ts).
  { id: 110, batch_code: "S4FA-2026-002", program_id: 2, institution_id: 1, course_id: 7, trainer_id: 10, start_date: "2026-12-01", end_date: "2027-04-30", status: "ACTIVE", student_count: 8, certificates_generating: false },
  // Edit-form edge case (legacy data): an ACTIVE batch, so it can still be edited, whose picks have all been retired since —
  // archived program and institution, unpublished course, inactive trainer. The edit form must keep and label them.
  // No students, so the reports' student and attendance figures don't change.
  { id: 111, batch_code: "FDP-2026-001", program_id: 4, institution_id: 4, course_id: 2, trainer_id: 11, start_date: "2026-02-02", end_date: "2027-02-26", status: "ACTIVE", student_count: 0, certificates_generating: false },
];
// student_count is derived from the enrolment sets, never typed in by hand.
for (const b of batches) b.student_count = enrolledIn(b.id).size;
/** Batches that were already closed in the seed (their missing figures come from fixed records in certificatesHandlers.ts). */
export const SEED_CLOSED_BATCH_IDS = new Set(batches.filter((b) => b.status === "CLOSED").map((b) => String(b.id)));
// Batches closed earlier in this tab stay closed after a reload (sharedState.batchClosures).
for (const [id, c] of Object.entries(batchClosures.all())) {
  const b = batches.find((x) => String(x.id) === id);
  if (b) { b.status = "CLOSED"; b.closed_at = c.closed_at; }
}

let nextId = 1000;
const newId = () => ++nextId;

// ---------- helpers ----------
const ok = <T,>(data: T, status = 200) => HttpResponse.json({ success: true, data }, { status });
const fail = (status: number, error_code: string, message: string, details?: object) =>
  HttpResponse.json({ success: false, error_code, message, details }, { status });
const forbidden = () => fail(403, "FORBIDDEN", "Only a Super Admin can do this.");
const notFound = (what: string) => fail(404, "NOT_FOUND", `That ${what} doesn't exist.`);
const isAdmin = (r: Request) => r.headers.get("Authorization") === ADMIN_AUTH;
const same = (a: unknown, b: unknown) => String(a) === String(b);
const byId = <T extends { id: unknown }>(list: T[], id: unknown) => list.find((x) => same(x.id, id));
const now = () => new Date().toISOString();
const batchDetails = (list: MockBatch[]) => ({ count: list.length, batches: list.map((b) => ({ id: b.id, code: b.batch_code, status: b.status })) });

/** The admin seed, shared with the Epic 3 trainer and student mock (learningHandlers.ts). Same objects, so changes show everywhere. */
export const seed = { programs, institutions, courses, batches, users, enrolledIn, batchOut: (b: MockBatch) => batchOut(b) };
export type SeedBatch = MockBatch;

/** Wraps a handler with the admin check and a short delay, so pending states are visible. */
function admin(fn: (args: { request: Request; params: PathParams }) => Response | Promise<Response>) {
  return async ({ request, params }: { request: Request; params: PathParams }) => {
    await delay(250);
    if (!isAdmin(request)) return forbidden();
    return fn({ request, params });
  };
}

const programOut = ({ code_prefix: _p, ...p }: MockProgram): Program => {
  const own = batches.filter((b) => same(b.program_id, p.id));
  // institution_count is assumed (ELAM-321): the number of different institutions among the program's batches.
  return { ...p, batch_count: own.length, institution_count: new Set(own.map((b) => String(b.institution_id))).size };
};
const institutionOut = (i: MockInstitution): Institution => ({ ...i, batch_count: batches.filter((b) => same(b.institution_id, i.id)).length });
const courseOut = ({ modules, ...c }: MockCourse): Course => ({ ...c, module_count: modules.length });
const batchOut = (b: MockBatch): Batch => ({
  id: b.id, batch_code: b.batch_code, start_date: b.start_date, end_date: b.end_date, status: b.status, student_count: b.student_count,
  program_id: b.program_id, program_name: byId(programs, b.program_id)?.name ?? "—",
  institution_id: b.institution_id, institution_name: byId(institutions, b.institution_id)?.name ?? "—",
  course_id: b.course_id, course_title: byId(courses, b.course_id)?.title ?? "—",
  trainer_id: b.trainer_id, trainer_name: isTrainer(b.trainer_id)?.full_name ?? "—",
  ...closeFields(b),
});

/** Epic 5 (ELAM-29, assumed fields): the server says whether a batch can be closed now. Not started yet → can't. */
export function closeFields(b: MockBatch) {
  const started = b.start_date <= today();
  return {
    can_close: b.status === "ACTIVE" && started,
    // Assumed (BATCH_CLOSED rule): a closed batch can't be edited or deleted. Delete is still refused for an active
    // batch with students (409 BATCH_HAS_RECORDS) — that needs the records check, so it isn't decided here.
    can_edit: b.status === "ACTIVE",
    can_delete: b.status === "ACTIVE",
    close_blocked_reason: b.status !== "ACTIVE" ? "This batch is already closed." : started ? null : "This batch hasn't started yet, so it can't be closed.",
    closed_at: b.status === "CLOSED" ? b.closed_at ?? `${b.end_date}T18:00:00.000Z` : null,
  };
}
function today() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** ELAM-6 rules shared by programs and institutions. */
function lifecycleHandlers<T extends { id: unknown; status: string; archived_at: string | null; archived_by: string | null }>(
  path: "programs" | "institutions",
  list: T[],
  label: string,
  linked: (row: T) => MockBatch[],
  out: (row: T) => unknown,
) {
  return [
    http.delete(`*/api/${path}/:id`, admin(({ params }) => {
      const row = byId(list, params.id);
      if (!row) return notFound(label);
      const used = linked(row);
      const activeBatches = used.filter((b) => b.status === "ACTIVE");
      if (activeBatches.length) return fail(409, "ENTITY_HAS_ACTIVE_BATCHES", `This ${label} has active batches.`, batchDetails(activeBatches));
      const other = path === "programs" ? linkedRecords.get(Number(row.id)) : undefined;
      if (other) return fail(409, "ENTITY_HAS_LINKED_RECORDS", other);
      if (used.length) return fail(409, "ENTITY_HAS_CLOSED_BATCHES_ARCHIVE_ONLY", `This ${label} has closed batches, so it can only be archived.`, batchDetails(used));
      list.splice(list.indexOf(row), 1);
      return ok(null);
    })),
    http.patch(`*/api/${path}/:id/archive`, admin(({ params }) => {
      const row = byId(list, params.id);
      if (!row) return notFound(label);
      if (row.status === "ARCHIVED") return fail(409, "ENTITY_ARCHIVED", `This ${label} is already archived.`);
      const used = linked(row);
      const activeBatches = used.filter((b) => b.status === "ACTIVE");
      if (activeBatches.length) return fail(409, "ENTITY_HAS_ACTIVE_BATCHES", `Close this ${label}'s active batches before archiving it.`, batchDetails(activeBatches));
      const generating = used.filter((b) => b.certificates_generating);
      if (generating.length) return fail(409, "CERTIFICATE_GENERATION_IN_PROGRESS", "Certificate PDFs are still being generated.", batchDetails(generating));
      Object.assign(row, { status: "ARCHIVED", archived_at: now(), archived_by: ADMIN_NAME });
      return ok(out(row));
    })),
    http.patch(`*/api/${path}/:id/reactivate`, admin(({ params }) => {
      const row = byId(list, params.id);
      if (!row) return notFound(label);
      Object.assign(row, { status: "ACTIVE", archived_at: null, archived_by: null });
      return ok(out(row));
    })),
  ];
}

function nextBatchCode(program: MockProgram, startDate: string) {
  const prefix = `${program.code_prefix}-${startDate.slice(0, 4)}-`;
  const max = batches.filter((b) => b.batch_code.startsWith(prefix)).reduce((m, b) => Math.max(m, Number(b.batch_code.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

type ModuleBody = { title: string; material_type: string; file: File | null; material_url: string };
async function readModule(request: Request): Promise<ModuleBody> {
  const fd = await request.formData();
  const file = fd.get("file");
  return {
    title: String(fd.get("title") ?? "").trim(),
    material_type: String(fd.get("material_type") ?? ""),
    file: file instanceof File ? file : null,
    material_url: String(fd.get("material_url") ?? "").trim(),
  };
}
const renumber = (c: MockCourse) => c.modules.forEach((m, i) => { m.sequence_order = i + 1; });

// ---------- Student CSV import (ELAM-136) ----------
const REQUIRED_COLUMNS = ["full_name", "email", "phone", "year", "branch", "gender"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Error files behind the mock error_csv_url, by token. */
const errorFiles = new Map<string, string>();

/** Minimal CSV reader: commas, quoted cells with "" escapes, CRLF or LF line ends. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const csvCell = (v: string | number) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

async function importStudents(request: Request, params: PathParams) {
  const batch = byId(batches, params.id);
  if (!batch) return notFound("batch");
  const file = (await request.formData()).get("file");
  if (!(file instanceof File)) return fail(400, "VALIDATION_ERROR", "Attach a CSV file in the “file” field.");
  await delay(700); // long enough to see "Uploading and checking…"
  if (file.name === "server-error.csv") return fail(500, "INTERNAL_ERROR", "Something went wrong on the server.");
  if (batch.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed, so students can't be added to it.");
  if (file.name === "weird.csv") return ok({ status: "queued", job: { id: "imp-1" } });

  const table = parseCsv((await file.text()).replace(/^\uFEFF/, "")).filter((r) => r.some((c) => c.trim() !== ""));
  if (table.length === 0) return fail(400, "CSV_EMPTY", "The file is empty.");
  const header = table[0].map((h) => h.trim().toLowerCase());
  const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) return fail(400, "CSV_MISSING_COLUMNS", `The file is missing these columns: ${missing.join(", ")}.`, { missing });
  if (table.length === 1) return fail(400, "CSV_EMPTY", "The file has a header row but no students.");

  const program = byId(programs, batch.program_id)!;
  const inBatch = enrolledIn(batch.id);
  const seenEmail = new Map<string, number>();
  const seenPhone = new Map<string, number>();
  const rows: ImportRow[] = [];

  table.slice(1).forEach((cells, i) => {
    const row = i + 2; // file line; the header is row 1
    const get = (c: string) => (cells[header.indexOf(c)] ?? "").trim();
    const [full_name, email, phone, yearRaw, branchRaw, genderRaw] = REQUIRED_COLUMNS.map(get);
    const errors: string[] = [];
    if (!full_name) errors.push("Full name is missing");
    if (!email) errors.push("Email is missing");
    else if (!EMAIL_RE.test(email)) errors.push("Email isn't valid");
    if (!phone) errors.push("Phone is missing");
    else if (!/^[6-9]\d{9}$/.test(phone)) errors.push("Phone must be a 10-digit mobile number starting with 6–9");
    const year = Number(yearRaw);
    if (!yearRaw) errors.push("Year is missing");
    else if (!/^[1-4]$/.test(yearRaw)) errors.push("Year must be 1, 2, 3 or 4");
    else if (!program.eligibility_years.includes(year)) errors.push(`Year ${year} isn't eligible for this program (allowed: ${program.eligibility_years.join(", ")})`);
    const branch = ALL_BRANCHES.find((b) => b.toLowerCase() === branchRaw.toLowerCase());
    if (!branchRaw) errors.push("Branch is missing");
    else if (!branch) errors.push(`"${branchRaw}" isn't a recognised branch`);
    else if (!program.eligibility_branches.includes(branch)) errors.push(`${branch} isn't eligible for this program`);
    const gender = (["FEMALE", "MALE", "OTHER"] as Gender[]).find((g) => g === genderRaw.toUpperCase());
    if (!genderRaw) errors.push("Gender is missing");
    else if (!gender) errors.push("Gender must be Female, Male or Other");
    else if (program.eligibility_gender !== "ANY" && gender !== program.eligibility_gender) {
      errors.push(`This program is open to ${program.eligibility_gender === "FEMALE" ? "female" : "male"} students only`);
    }
    if (errors.length) { rows.push({ row, email, full_name, status: "REJECTED", errors }); return; }

    const e = email.toLowerCase();
    const dup: string[] = [];
    const byEmail = users.find((u) => u.email.toLowerCase() === e);
    const byPhone = users.find((u) => u.phone === phone);
    if (seenEmail.has(e)) dup.push(`Same email as row ${seenEmail.get(e)} in this file`);
    else if (byEmail) dup.push(inBatch.has(byEmail.id) ? "Email is already in this batch" : "Email already belongs to another LMS user");
    if (seenPhone.has(phone)) dup.push(`Same phone as row ${seenPhone.get(phone)} in this file`);
    else if (byPhone) dup.push(inBatch.has(byPhone.id) ? "Phone is already in this batch" : "Phone already belongs to another LMS user");
    if (dup.length) { rows.push({ row, email, full_name, status: "DUPLICATE", errors: dup }); return; }

    const u: MockUser = { ...base, id: newId(), full_name, email, phone, role: "STUDENT", is_first_login: true, year, branch: branch!, gender: gender!, created_at: now() };
    users.push(u);
    sendInvite(u, (x) => /fail/i.test(x));
    inBatch.add(u.id);
    seenEmail.set(e, row);
    seenPhone.set(phone, row);
    rows.push({ row, email, full_name, status: "IMPORTED", errors: [] });
  });

  const imported = rows.filter((r) => r.status === "IMPORTED").length;
  const rejected = rows.filter((r) => r.status === "REJECTED").length;
  const duplicates = rows.filter((r) => r.status === "DUPLICATE").length;
  batch.student_count = inBatch.size;
  const failedRows = rows.filter((r) => r.status !== "IMPORTED");

  if (/legacy/i.test(file.name)) {
    return ok({ total_rows: rows.length, imported, rejected: rejected + duplicates, errors: failedRows.map((r) => ({ row: r.row, email: r.email, reason: r.errors.join("; ") })) });
  }
  let error_csv_url: string | undefined;
  if (/with-url|broken-url/i.test(file.name) && failedRows.length) {
    const token = `err-${newId()}`;
    if (/with-url/i.test(file.name)) {
      errorFiles.set(token, ["row,email,full_name,reason", ...failedRows.map((r) => [r.row, r.email, r.full_name ?? "", r.errors.join("; ")].map(csvCell).join(","))].join("\r\n") + "\r\n");
    }
    error_csv_url = `/api/batches/${batch.id}/import-errors/${token}`;
  }
  return ok({ total_rows: rows.length, imported, rejected, duplicates, rows, ...(error_csv_url ? { error_csv_url } : {}) });
}

export const adminHandlers = [
  // ---------- Programs ----------
  http.get("*/api/programs", admin(() =>
    mockFailing("browse-programs") ? fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.") : ok(programs.map(programOut)))),
  http.post("*/api/programs", admin(async ({ request }) => {
    const body = (await request.json()) as Omit<Program, "id">;
    if (!body.name?.trim()) return fail(400, "VALIDATION_ERROR", "Program name is required.");
    const prefix = body.name.replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").toUpperCase().slice(0, 5) || "PRG";
    const row: MockProgram = { ...body, id: newId(), code_prefix: prefix, ...active };
    programs.push(row);
    return ok(programOut(row), 201);
  })),
  http.put("*/api/programs/:id", admin(async ({ request, params }) => {
    const row = byId(programs, params.id);
    if (!row) return notFound("program");
    if (row.status === "ARCHIVED") return fail(409, "ENTITY_ARCHIVED", "Reactivate this program before editing it.");
    const { status: _s, archived_at: _a, archived_by: _b, id: _i, ...body } = (await request.json()) as Program;
    Object.assign(row, body);
    return ok(programOut(row));
  })),
  ...lifecycleHandlers("programs", programs, "program", (p) => batches.filter((b) => same(b.program_id, p.id)), programOut),

  // ---------- Institutions ----------
  http.get("*/api/institutions", admin(() => ok(institutions.map(institutionOut)))),
  http.post("*/api/institutions", admin(async ({ request }) => {
    const body = (await request.json()) as Omit<Institution, "id">;
    const code = String(body.code ?? "").trim().toUpperCase();
    const existing = institutions.find((i) => i.code.toUpperCase() === code);
    if (existing?.status === "ARCHIVED") return fail(409, "INSTITUTION_CODE_ARCHIVED", "This code belongs to an archived institution.", { institution_id: existing.id, name: existing.name });
    if (existing) return fail(409, "DUPLICATE_INSTITUTION_CODE", "An institution with this code already exists.");
    const row: MockInstitution = { ...body, code, id: newId(), ...active };
    institutions.push(row);
    return ok(institutionOut(row), 201);
  })),
  http.put("*/api/institutions/:id", admin(async ({ request, params }) => {
    const row = byId(institutions, params.id);
    if (!row) return notFound("institution");
    if (row.status === "ARCHIVED") return fail(409, "ENTITY_ARCHIVED", "Reactivate this institution before editing it.");
    const { status: _s, archived_at: _a, archived_by: _b, id: _i, ...body } = (await request.json()) as Institution;
    const code = String(body.code ?? row.code).trim().toUpperCase();
    if (institutions.some((i) => i !== row && i.code.toUpperCase() === code)) return fail(409, "DUPLICATE_INSTITUTION_CODE", "Another institution already uses this code.");
    Object.assign(row, body, { code });
    return ok(institutionOut(row));
  })),
  ...lifecycleHandlers("institutions", institutions, "institution", (i) => batches.filter((b) => same(b.institution_id, i.id)), institutionOut),

  // ---------- Courses ----------
  http.get("*/api/courses", admin(() => ok(courses.map(courseOut)))),
  http.get("*/api/courses/:id", admin(({ params }) => {
    const c = byId(courses, params.id);
    return c ? ok({ ...courseOut(c), modules: c.modules }) : notFound("course");
  })),
  http.post("*/api/courses", admin(async ({ request }) => {
    const body = (await request.json()) as { title?: string; description?: string };
    if (!body.title?.trim()) return fail(400, "VALIDATION_ERROR", "Course title is required.");
    const row: MockCourse = { id: newId(), title: body.title.trim(), description: body.description?.trim() ?? "", is_published: false, modules: [] };
    courses.push(row);
    return ok(courseOut(row), 201);
  })),
  http.put("*/api/courses/:id", admin(async ({ request, params }) => {
    const c = byId(courses, params.id);
    if (!c) return notFound("course");
    const body = (await request.json()) as { title?: string; description?: string };
    if (!body.title?.trim()) return fail(400, "VALIDATION_ERROR", "Course title is required.");
    c.title = body.title.trim();
    c.description = body.description?.trim() ?? "";
    return ok(courseOut(c));
  })),
  http.delete("*/api/courses/:id", admin(({ params }) => {
    const c = byId(courses, params.id);
    if (!c) return notFound("course");
    const used = batches.filter((b) => same(b.course_id, c.id));
    if (used.length) return fail(409, "COURSE_IN_USE", `${used.length} ${used.length === 1 ? "batch uses" : "batches use"} this course, so it can't be deleted.`, batchDetails(used));
    courses.splice(courses.indexOf(c), 1);
    return ok(null);
  })),
  http.patch("*/api/courses/:id/publish", admin(({ params }) => {
    const c = byId(courses, params.id);
    if (!c) return notFound("course");
    if (!c.modules.length) return fail(400, "COURSE_HAS_NO_MODULES", "Add at least one module before publishing.");
    c.is_published = true;
    return ok(courseOut(c));
  })),
  http.patch("*/api/courses/:id/modules/order", admin(async ({ request, params }) => {
    const c = byId(courses, params.id);
    if (!c) return notFound("course");
    const { module_ids } = (await request.json()) as { module_ids: unknown[] };
    if ((module_ids ?? []).some((id) => removedModuleIds.has(Number(id)))) {
      return fail(400, "VALIDATION_ERROR", "One of these modules no longer exists. Refresh the page and try again.");
    }
    const ordered = (module_ids ?? []).map((id) => byId(c.modules, id));
    if (ordered.length !== c.modules.length || ordered.some((m) => !m)) return fail(400, "VALIDATION_ERROR", "The new order must list every module once.");
    c.modules = ordered as CourseModule[];
    renumber(c);
    return ok(null);
  })),
  http.post("*/api/courses/:id/modules", admin(async ({ request, params }) => {
    const c = byId(courses, params.id);
    if (!c) return notFound("course");
    const m = await readModule(request);
    if (!m.title) return fail(400, "VALIDATION_ERROR", "Module title is required.");
    let mod: CourseModule;
    if (m.material_type === "PDF") {
      if (!m.file) return fail(400, "VALIDATION_ERROR", "Attach a PDF file.");
      mod = { id: newId(), title: m.title, sequence_order: c.modules.length + 1, material_type: "PDF", material_url: `/files/${m.file.name}`, file_name: m.file.name, file_size: m.file.size };
    } else if (m.material_type === "VIDEO_LINK") {
      if (!/^https?:\/\/[^/\s]+\.[^\s]+$/.test(m.material_url)) return fail(400, "VALIDATION_ERROR", "Video links must be a full http:// or https:// link.");
      mod = { id: newId(), title: m.title, sequence_order: c.modules.length + 1, material_type: "VIDEO_LINK", material_url: m.material_url };
    } else return fail(400, "VALIDATION_ERROR", "Material type must be PDF or VIDEO_LINK.");
    c.modules.push(mod);
    return ok(mod, 201);
  })),
  http.put("*/api/courses/:id/modules/:moduleId", admin(async ({ request, params }) => {
    const c = byId(courses, params.id);
    const mod = c && byId(c.modules, params.moduleId);
    if (!c || !mod) return notFound("module");
    const m = await readModule(request);
    if (!m.title) return fail(400, "VALIDATION_ERROR", "Module title is required.");
    if (m.material_type === "PDF") {
      if (!m.file && mod.material_type !== "PDF") return fail(400, "VALIDATION_ERROR", "Attach a PDF file.");
      Object.assign(mod, { title: m.title, material_type: "PDF" },
        m.file ? { material_url: `/files/${m.file.name}`, file_name: m.file.name, file_size: m.file.size } : {});
    } else {
      if (!/^https?:\/\/[^/\s]+\.[^\s]+$/.test(m.material_url)) return fail(400, "VALIDATION_ERROR", "Video links must be a full http:// or https:// link.");
      Object.assign(mod, { title: m.title, material_type: "VIDEO_LINK", material_url: m.material_url, file_name: undefined, file_size: undefined });
    }
    return ok(mod);
  })),
  http.delete("*/api/courses/:id/modules/:moduleId", admin(({ params }) => {
    const c = byId(courses, params.id);
    const mod = c && byId(c.modules, params.moduleId);
    if (!c || !mod) return notFound("module");
    if (modulesWithProgress.has(Number(mod.id))) return fail(409, "MODULE_HAS_PROGRESS", "Students have already started this module, so it can't be deleted.");
    c.modules.splice(c.modules.indexOf(mod), 1);
    renumber(c);
    return ok(null);
  })),

  // ---------- Users (ELAM-138, all assumed) ----------
  http.get("*/api/users", admin(({ request }) => {
    const sp = new URL(request.url).searchParams;
    const q = sp.get("q")?.trim().toLowerCase();
    const role = sp.get("role");
    const activeF = sp.get("is_active");
    const lockedF = sp.get("is_locked");
    const invite = sp.get("email_status");
    // Assumed alternative to the roster endpoint: ?batch_id= lists the batch's trainer and students.
    const batchF = sp.get("batch_id");
    const inBatch = batchF ? byId(batches, batchF) : undefined;
    const limit = Math.min(100, Math.max(1, Number(sp.get("limit")) || 20));
    const page = Math.max(1, Number(sp.get("page")) || 1);
    const list = users
      .filter((u) => !q || u.full_name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
      .filter((u) => !role || u.role === role)
      .filter((u) => !activeF || String(u.is_active) === activeF)
      .filter((u) => !lockedF || String(u.is_locked) === lockedF)
      .filter((u) => !invite || (invite === "NONE" ? u.email_status === null : u.email_status === invite))
      .filter((u) => !batchF || (!!inBatch && u.role !== "SUPER_ADMIN" && (same(inBatch.trainer_id, u.id) || enrolledIn(inBatch.id).has(u.id))))
      .sort((a, b) => a.full_name.localeCompare(b.full_name) || a.id - b.id);
    return ok({ items: list.slice((page - 1) * limit, page * limit), total: list.length, page, limit });
  })),
  http.get("*/api/users/:id", admin(({ params }) => {
    const u = byId(users, params.id);
    return u ? ok(u) : notFound("user");
  })),
  ...(["post", "put"] as const).map((method) =>
    http[method](method === "post" ? "*/api/users" : "*/api/users/:id", admin(async ({ request, params }) => {
      const existing = method === "put" ? byId(users, params.id) : undefined;
      if (method === "put" && !existing) return notFound("user");
      const body = (await request.json()) as Record<string, unknown>;
      const text = (k: string) => (typeof body[k] === "string" ? (body[k] as string).trim() : "");
      const role = text("role") as Role;
      const fields: Record<string, string> = {};
      if (!text("full_name")) fields.full_name = "Enter the full name";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text("email"))) fields.email = "Enter a valid email";
      if (!/^[6-9]\d{9}$/.test(text("phone"))) fields.phone = "Enter a 10-digit mobile number starting with 6–9";
      if (!["SUPER_ADMIN", "TRAINER", "STUDENT"].includes(role)) fields.role = "Pick a role";
      if (role === "STUDENT") {
        if (![1, 2, 3, 4].includes(Number(body.year))) fields.year = "Pick a year";
        if (!ALL_BRANCHES.includes(text("branch"))) fields.branch = "Pick a branch";
        if (!["FEMALE", "MALE", "OTHER"].includes(text("gender"))) fields.gender = "Pick a gender";
      }
      if (Object.keys(fields).length) return fail(400, "VALIDATION_ERROR", "Some fields need fixing.", { fields });
      const email = text("email");
      const others = users.filter((u) => u !== existing);
      if (others.some((u) => u.email.toLowerCase() === email.toLowerCase())) return fail(409, "USER_EMAIL_EXISTS", "A user with this email already exists.", { field: "email" });
      if (others.some((u) => u.phone === text("phone"))) return fail(409, "USER_PHONE_EXISTS", "A user with this mobile number already exists.", { field: "phone" });
      if (existing && same(existing.id, requesterId(request)) && role !== existing.role) return fail(403, "FORBIDDEN", "You can't change your own role.");
      const student = role === "STUDENT";
      const values = {
        full_name: text("full_name"), email, phone: text("phone"), role,
        year: student ? Number(body.year) : null, branch: student ? text("branch") : null, gender: student ? (text("gender") as Gender) : null,
      };
      if (existing) {
        Object.assign(existing, values); // protected fields never change here
        return ok(existing);
      }
      const u: MockUser = { ...base, ...values, id: newId(), is_first_login: true, email_status: "PENDING", created_at: now() };
      users.push(u);
      sendInvite(u, failsInvite);
      return ok(u, 201);
    })),
  ),
  http.patch("*/api/users/:id/deactivate", admin(({ request, params }) => {
    const u = byId(users, params.id);
    if (!u) return notFound("user");
    if (same(u.id, requesterId(request))) return fail(403, "CANNOT_DEACTIVATE_SELF", "You can't deactivate your own account.");
    if (!u.is_active) return fail(409, "USER_INACTIVE", "This user is already inactive.");
    u.is_active = false;
    deactivatedEmails.add(u.email.toLowerCase());
    return ok(u);
  })),
  http.post("*/api/users/:id/resend-invite", admin(({ params }) => {
    const u = byId(users, params.id);
    if (!u) return notFound("user");
    if (!u.is_active) return fail(409, "USER_INACTIVE", "Inactive users can't be sent an invite.");
    u.is_first_login = true; // a new temporary password replaces the old one
    u.email_status = /invalid/i.test(u.email) ? "FAILED" : "SENT";
    return ok(u);
  })),

  // ---------- Student CSV import (ELAM-136, assumed) ----------
  http.post("*/api/batches/:id/import-students", admin(async ({ request, params }) => importStudents(request, params))),
  http.get("*/api/batches/:id/import-errors/:token", admin(({ params }) => {
    const csv = errorFiles.get(String(params.token));
    return csv === undefined ? notFound("error file") : new HttpResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8" } });
  })),

  // ---------- Batches ----------
  http.get("*/api/batches", admin(({ request }) => {
    if (mockFailing("admin-recent-batches")) return fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");
    // program_id filter (assumed, ELAM-322/323). The frontend filters again in case a server ignores it.
    const programF = new URL(request.url).searchParams.get("program_id");
    return ok(batches.filter((b) => !programF || same(b.program_id, programF)).map(batchOut));
  })),
  /**
   * Batch roster (assumed, ELAM-324): { batch, trainers, students }. Super Admins never appear.
   * A student enrolled in several batches appears in each roster. mockFail switch: batch-roster.
   */
  http.get("*/api/batches/:id/roster", admin(({ params }) => {
    if (mockFailing("batch-roster")) return fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");
    const b = byId(batches, params.id);
    if (!b) return notFound("batch");
    const notAdmin = (u: MockUser) => u.role !== "SUPER_ADMIN";
    const byName = (a: MockUser, c: MockUser) => a.full_name.localeCompare(c.full_name) || a.id - c.id;
    const ids = enrolledIn(b.id);
    return ok({
      batch: batchOut(b),
      trainers: users.filter((u) => notAdmin(u) && u.role === "TRAINER" && same(u.id, b.trainer_id)),
      students: users.filter((u) => notAdmin(u) && u.role === "STUDENT" && ids.has(u.id)).sort(byName),
    });
  })),
  http.get("*/api/batches/:id", admin(({ params }) => {
    const b = byId(batches, params.id);
    return b ? ok(batchOut(b)) : notFound("batch");
  })),
  ...(["post", "put"] as const).map((method) =>
    http[method](method === "post" ? "*/api/batches" : "*/api/batches/:id", admin(async ({ request, params }) => {
      const existing = method === "put" ? byId(batches, params.id) : undefined;
      if (method === "put" && !existing) return notFound("batch");
      if (existing?.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed, so it can't be changed.");
      const body = (await request.json()) as Record<string, string>;
      const program = byId(programs, body.program_id);
      const institution = byId(institutions, body.institution_id);
      const course = byId(courses, body.course_id);
      const trainer = isTrainer(body.trainer_id);
      if (!program || !institution || !course || !trainer) return fail(400, "VALIDATION_ERROR", "Pick a program, institution, course and trainer.");
      if (!body.start_date || !body.end_date || body.end_date <= body.start_date) return fail(400, "VALIDATION_ERROR", "The end date must be after the start date.");
      // Keeping a batch's existing link is allowed even if that record was archived later.
      const keepsProgram = existing && same(existing.program_id, program.id);
      const keepsInstitution = existing && same(existing.institution_id, institution.id);
      if ((program.status === "ARCHIVED" && !keepsProgram) || (institution.status === "ARCHIVED" && !keepsInstitution)) {
        return fail(409, "ENTITY_ARCHIVED_FOR_NEW_BATCH", "Archived programs and institutions can't be used for batches.");
      }
      const fields = { program_id: program.id, institution_id: institution.id, course_id: course.id, trainer_id: trainer.id, start_date: body.start_date, end_date: body.end_date };
      if (existing) {
        Object.assign(existing, fields); // batch_code never changes
        return ok(batchOut(existing));
      }
      const row: MockBatch = { id: newId(), batch_code: nextBatchCode(program, body.start_date), status: "ACTIVE", student_count: 0, certificates_generating: false, ...fields };
      batches.push(row);
      return ok(batchOut(row), 201);
    })),
  ),
  http.delete("*/api/batches/:id", admin(({ params }) => {
    const b = byId(batches, params.id);
    if (!b) return notFound("batch");
    if (b.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed, so it can't be deleted.");
    if (b.student_count > 0) return fail(409, "BATCH_HAS_RECORDS", `This batch has ${b.student_count} students and their records, so it can't be deleted.`);
    batches.splice(batches.indexOf(b), 1);
    return ok(null);
  })),
];
