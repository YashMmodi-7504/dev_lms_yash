import { delay, http, HttpResponse, type PathParams } from "msw";
import type { Batch, Course, CourseModule, Institution, Program, Trainer } from "@/types/admin";

/**
 * In-browser fake API for Epic 2 (ELAM-2): programs (ELAM-90), institutions (ELAM-9),
 * courses (ELAM-11), batches (ELAM-13) and the trainer list. Frontend testing only — not backend code.
 * Only the Super Admin token (admin@edunet.org → mock-token-1) is accepted; anyone else gets 403.
 * State lives in memory and resets on page reload.
 *
 * Seed cases:
 * | Seed                                               | Status   | Batches                                   | Lets you test                                   |
 * |----------------------------------------------------|----------|-------------------------------------------|-------------------------------------------------|
 * | Program "Skills4Future — Foundation Course"        | Active   | Active S4F-2026-001 (+ others)            | Delete and archive both blocked                 |
 * | Program "Skills4Future — Advanced Course"          | Active   | None                                      | Delete allowed                                  |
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
 * Trainers: Ravi Trainer and Meera Iyer (active), Arjun Patel (inactive).
 * Batch S4F-2026-002 has 0 students, so it can be deleted; the others have students.
 * Batch FDP-2024-001 uses an archived program and institution, an unpublished course and an inactive
 * trainer, so its edit form shows each current pick marked "(archived)", "(unpublished)" or "(inactive)".
 */

const ADMIN_AUTH = "Bearer mock-token-1";
const ADMIN_NAME = "Asha Admin";

type MockProgram = Omit<Program, "batch_count"> & { code_prefix: string };
type MockInstitution = Omit<Institution, "batch_count">;
type MockCourse = Omit<Course, "module_count"> & { modules: CourseModule[] };
type MockBatch = Pick<Batch, "id" | "batch_code" | "program_id" | "institution_id" | "course_id" | "trainer_id" | "start_date" | "end_date" | "status" | "student_count"> & { certificates_generating: boolean };

const active = { status: "ACTIVE" as const, archived_at: null, archived_by: null };
const ALL_BRANCHES = ["Computer Science", "Information Technology", "Electronics & Communication", "Electrical", "Mechanical", "Civil", "Chemical", "AI & Data Science", "Biotechnology", "Diploma (any)"];

const programs: MockProgram[] = [
  { id: 1, code_prefix: "S4F", name: "Skills4Future — Foundation Course", sponsor: "Shell India · Edunet Foundation", eligibility_years: [2, 3, 4], eligibility_branches: ALL_BRANCHES, eligibility_gender: "ANY", min_attendance_pct: 75, pass_pct: 40, max_retakes: 1, project_mode: "TEAM", max_team_size: 4, project_required: true, cert_template_id: "cert-cobranded", trainer_messaging_enabled: true, ...active },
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

const trainers: Trainer[] = [
  { id: 2, full_name: "Ravi Trainer", email: "trainer@edunet.org", is_active: true },
  { id: 10, full_name: "Meera Iyer", email: "meera.iyer@edunet.org", is_active: true },
  { id: 11, full_name: "Arjun Patel", email: "arjun.patel@edunet.org", is_active: false },
];

const batches: MockBatch[] = [
  { id: 101, batch_code: "S4F-2026-001", program_id: 1, institution_id: 1, course_id: 1, trainer_id: 2, start_date: "2026-01-12", end_date: "2026-04-30", status: "ACTIVE", student_count: 42, certificates_generating: false },
  { id: 102, batch_code: "AICTE-2025-004", program_id: 3, institution_id: 2, course_id: 1, trainer_id: 10, start_date: "2025-07-01", end_date: "2025-10-31", status: "CLOSED", student_count: 35, certificates_generating: false },
  { id: 103, batch_code: "S4F-2025-007", program_id: 1, institution_id: 5, course_id: 1, trainer_id: 10, start_date: "2025-08-04", end_date: "2025-11-28", status: "CLOSED", student_count: 30, certificates_generating: true },
  { id: 105, batch_code: "FDP-2024-001", program_id: 4, institution_id: 4, course_id: 2, trainer_id: 11, start_date: "2024-06-03", end_date: "2024-09-27", status: "CLOSED", student_count: 25, certificates_generating: false },
  { id: 104, batch_code: "S4F-2026-002", program_id: 1, institution_id: 1, course_id: 1, trainer_id: 10, start_date: "2026-03-02", end_date: "2026-06-30", status: "ACTIVE", student_count: 0, certificates_generating: false },
];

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

/** Wraps a handler with the admin check and a short delay, so pending states are visible. */
function admin(fn: (args: { request: Request; params: PathParams }) => Response | Promise<Response>) {
  return async ({ request, params }: { request: Request; params: PathParams }) => {
    await delay(250);
    if (!isAdmin(request)) return forbidden();
    return fn({ request, params });
  };
}

const programOut = ({ code_prefix: _p, ...p }: MockProgram): Program => ({ ...p, batch_count: batches.filter((b) => same(b.program_id, p.id)).length });
const institutionOut = (i: MockInstitution): Institution => ({ ...i, batch_count: batches.filter((b) => same(b.institution_id, i.id)).length });
const courseOut = ({ modules, ...c }: MockCourse): Course => ({ ...c, module_count: modules.length });
const batchOut = (b: MockBatch): Batch => ({
  id: b.id, batch_code: b.batch_code, start_date: b.start_date, end_date: b.end_date, status: b.status, student_count: b.student_count,
  program_id: b.program_id, program_name: byId(programs, b.program_id)?.name ?? "—",
  institution_id: b.institution_id, institution_name: byId(institutions, b.institution_id)?.name ?? "—",
  course_id: b.course_id, course_title: byId(courses, b.course_id)?.title ?? "—",
  trainer_id: b.trainer_id, trainer_name: trainers.find((t) => same(t.id, b.trainer_id))?.full_name ?? "—",
});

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

export const adminHandlers = [
  // ---------- Programs ----------
  http.get("*/api/programs", admin(() => ok(programs.map(programOut)))),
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

  // ---------- Trainers (assumed endpoint) ----------
  http.get("*/api/users", admin(({ request }) => {
    const role = new URL(request.url).searchParams.get("role");
    return role === "TRAINER" ? ok(trainers) : ok([]);
  })),

  // ---------- Batches ----------
  http.get("*/api/batches", admin(() => ok(batches.map(batchOut)))),
  http.get("*/api/batches/:id", admin(({ params }) => {
    const b = byId(batches, params.id);
    return b ? ok(batchOut(b)) : notFound("batch");
  })),
  ...(["post", "put"] as const).map((method) =>
    http[method](method === "post" ? "*/api/batches" : "*/api/batches/:id", admin(async ({ request, params }) => {
      const existing = method === "put" ? byId(batches, params.id) : undefined;
      if (method === "put" && !existing) return notFound("batch");
      const body = (await request.json()) as Record<string, string>;
      const program = byId(programs, body.program_id);
      const institution = byId(institutions, body.institution_id);
      const course = byId(courses, body.course_id);
      const trainer = trainers.find((t) => same(t.id, body.trainer_id));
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
    if (b.student_count > 0) return fail(409, "BATCH_HAS_RECORDS", `This batch has ${b.student_count} students and their records, so it can't be deleted.`);
    batches.splice(batches.indexOf(b), 1);
    return ok(null);
  })),
];
