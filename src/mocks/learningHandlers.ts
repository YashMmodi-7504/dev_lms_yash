import { delay, http, HttpResponse, type PathParams } from "msw";
import { seed, type SeedBatch } from "./adminHandlers";
import { projectFieldsFor } from "./projectsHandlers";
import { certificateHooks } from "./sharedState";

/**
 * In-browser fake API for Epic 3 (ELAM-3): trainer dashboard, attendance, attendance summary and question bank;
 * student dashboard, course learning and own attendance. Frontend testing only — not backend code.
 * It uses the same programs, courses, batches, users and enrolments as the admin mock (adminHandlers.ts),
 * so the dashboards are derived from that data. State lives in memory and resets on page reload.
 *
 * Who sees what (token mock-token-<user id>; any other role gets 403 FORBIDDEN):
 * - Ravi Trainer (trainer@edunet.org, id 2): S4F-2026-001 (active), S4F-2026-003 (active), AICTE-2025-004 (closed),
 *   and (Epic 4) S4FA-2026-001 (active, S4F Advanced; no attendance, questions or tests).
 *   Other trainers' batches (e.g. S4F-2025-007, id 103) → 403 BATCH_ACCESS_DENIED. Unknown ids → 404 NOT_FOUND.
 * - Priya Student (student@edunet.org, id 3): the same four batches (Epic 4 added S4FA-2026-001), in three programs (Skills4Future Foundation, Advanced and
 *   AICTE Green Skills). Batches she's not in (e.g. 103) → 403 BATCH_ACCESS_DENIED. Unknown ids → 404 NOT_FOUND.
 *
 * Course learning:
 * - S4F-2026-001 uses "Skills4Future Foundation Course" (video + 2 PDFs). Priya has completed module 1.
 * - S4F-2026-003 uses "Digital Skills Starter": YouTube video, a working PDF, a broken PDF (unreachable host), a
 *   plain link (Open resource card), a module with two materials (PDF + Vimeo) and a module with no material.
 *   Priya has completed modules 1 and 2.
 * - AICTE-2025-004 uses the draft "Course Under Review" → 409 COURSE_NOT_PUBLISHED (assumed code).
 * - PDFs stored at /files/… are served as small real PDFs generated here (blob: URLs).
 * - progress_pct = completed modules ÷ modules × 100, worked out here (the server), rounded to 1 decimal.
 *   Completing a module twice is harmless (same result).
 *
 * Attendance:
 * - S4F-2026-001: 8 sessions (Priya meets 75%; several students below and flagged; 2 students never marked → not
 *   evaluated; the newest session is partly marked). AICTE-2025-004 (closed, read-only): 5 sessions (Priya 40%, below
 *   70%). S4F-2026-003: 4 sessions (Priya 1 of 4 = 25%, below 75% — the test-start refusal case in testsHandlers.ts;
 *   two students never marked → not evaluated).
 * - POST a date that already has a session → 409 DUPLICATE_SESSION (details.session_id). Future date or missing
 *   topic → 400 VALIDATION_ERROR. Closed batch → 409 BATCH_CLOSED. PUT saves the marks.
 * - Summaries use the program's min_attendance_pct: no records → NOT_EVALUATED (attendance_pct null);
 *   below the minimum → BELOW_REQUIREMENT and is_flagged true; otherwise MEETS_REQUIREMENT.
 *
 * Question bank: 8 seed questions on S4F-2026-001, 6 on S4F-2026-003; AICTE-2025-004 is empty.
 * POST checks every field (400 VALIDATION_ERROR, details.fields) and refuses closed batches (409 BATCH_CLOSED).
 *
 * Epic 5: the placeholder `certificates` list on the student summary is gone. Each enrollment now carries a
 * `certificate` field (from certificatesHandlers.ts). Upcoming tests come from GET /api/student/tests (testsHandlers.ts).
 *
 * Test switches — localStorage.mockFail, a comma-separated list; each named endpoint returns 500 on its own:
 *   trainer-summary, trainer-batches, sessions, session, create-session, save-attendance, attendance-summary,
 *   questions, create-question, student-summary, student-enrollments, course, complete-module, my-attendance
 * e.g. localStorage.mockFail = "trainer-summary,student-enrollments", then reload. Remove the key to stop.
 */

type Params = { request: Request; params: PathParams };
type User = (typeof seed.users)[number];

// ---------- helpers ----------
const ok = <T,>(data: T, status = 200) => HttpResponse.json({ success: true, data }, { status });
const fail = (status: number, error_code: string, message: string, details?: object) =>
  HttpResponse.json({ success: false, error_code, message, details }, { status });
const same = (a: unknown, b: unknown) => String(a) === String(b);
const round1 = (n: number) => Math.round(n * 10) / 10;
const todayIso = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

function failing(name: string) {
  try {
    return (localStorage.getItem("mockFail") ?? "").split(",").map((x) => x.trim()).includes(name);
  } catch {
    return false;
  }
}

/** Wraps a handler: short delay, role check from the token, and the mockFail switch. */
function as(role: "TRAINER" | "STUDENT", failName: string, fn: (args: Params & { me: User }) => Response | Promise<Response>, wait = 300) {
  return async ({ request, params }: Params) => {
    await delay(wait);
    const id = request.headers.get("Authorization")?.replace("Bearer mock-token-", "");
    const me = seed.users.find((u) => same(u.id, id));
    if (!me) return fail(401, "UNAUTHORIZED", "Please sign in again.");
    if (me.role !== role) return fail(403, "FORBIDDEN", "You don't have permission to do this.");
    if (failing(failName)) return fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");
    return fn({ request, params, me });
  };
}

const findBatch = (id: unknown) => seed.batches.find((b) => same(b.id, id));
const notFound = () => fail(404, "NOT_FOUND", "That batch doesn't exist.");
const denied = () => fail(403, "BATCH_ACCESS_DENIED", "You don't have access to this batch.");

/** The trainer's own batch, or the 404/403 response. */
function trainerBatch(me: User, id: unknown): SeedBatch | Response {
  const b = findBatch(id);
  if (!b) return notFound();
  return same(b.trainer_id, me.id) ? b : denied();
}

/** A batch the student is enrolled in, or the 404/403 response. */
function studentBatch(me: User, id: unknown): SeedBatch | Response {
  const b = findBatch(id);
  if (!b) return notFound();
  return seed.enrolledIn(b.id).has(me.id) ? b : denied();
}

/** `forTrainer` adds the trainer-only project fields (solo_participant_count). */
const learningBatch = (b: SeedBatch, forTrainer = false) => {
  const o = seed.batchOut(b);
  return {
    id: o.id, batch_code: o.batch_code, program_id: o.program_id, program_name: o.program_name, institution_name: o.institution_name,
    course_id: o.course_id, course_title: o.course_title, trainer_name: o.trainer_name, start_date: o.start_date, end_date: o.end_date,
    status: o.status, student_count: o.student_count,
    // Epic 4 (assumed): the batch carries its project configuration and the program's project rules.
    ...projectFieldsFor(b, forTrainer),
  };
};
const minPct = (b: SeedBatch) => seed.programs.find((p) => same(p.id, b.program_id))?.min_attendance_pct ?? 75;
const studentsOf = (b: SeedBatch) =>
  [...seed.enrolledIn(b.id)].map((id) => seed.users.find((u) => u.id === id)).filter((u): u is User => !!u)
    .sort((a, z) => a.full_name.localeCompare(z.full_name));

// ---------- real PDFs, generated in the browser ----------
/** A small, valid one-page PDF with a title and a few lines of text. */
function makePdf(title: string, lines: string[]) {
  const esc = (t: string) => t.replace(/[\\()]/g, (c) => `\\${c}`);
  const text = [`BT /F1 20 Tf 72 740 Td (${esc(title)}) Tj ET`, ...lines.map((l, i) => `BT /F1 12 Tf 72 ${700 - i * 20} Td (${esc(l)}) Tj ET`)].join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return URL.createObjectURL(new Blob([out], { type: "application/pdf" }));
}
const pdfCache = new Map<string, string>();
/** Files "stored on the server" at /files/… become generated PDFs; any other link is passed through untouched. */
function servedUrl(url: string, title: string) {
  if (!url.startsWith("/files/")) return url;
  if (!pdfCache.has(url)) pdfCache.set(url, makePdf(title, ["Edunet Foundation - sample learning material.", `File: ${url.slice(7)}`, "This PDF is generated by the mock API for testing."]));
  return pdfCache.get(url)!;
}
/** Extra materials for modules with more than one (the admin course builder only stores one per module). */
const extraMaterials = new Map<number, { type: "PDF" | "VIDEO_LINK"; url: string; title: string }[]>([
  [55, [
    { type: "PDF", url: "/files/online-forms-guide.pdf", title: "Online forms guide" },
    { type: "VIDEO_LINK", url: "https://vimeo.com/76979871", title: "Walkthrough video" },
  ]],
]);

// ---------- course progress ----------
/** Completed module ids per student. */
const completions = new Map<number, Set<number>>([[3, new Set([11, 51, 52, 71])]]);
const completedBy = (studentId: number) => {
  if (!completions.has(studentId)) completions.set(studentId, new Set());
  return completions.get(studentId)!;
};
function progress(studentId: number, courseId: unknown) {
  const course = seed.courses.find((c) => same(c.id, courseId));
  if (!course || !course.is_published || course.modules.length === 0) return null;
  const done = course.modules.filter((m) => completedBy(studentId).has(Number(m.id))).length;
  return { progress_pct: round1((done / course.modules.length) * 100), completed_count: done, total_modules: course.modules.length };
}

// ---------- attendance ----------
type Status = "PRESENT" | "ABSENT";
interface Session { id: number; batch_id: number; date: string; topic: string; records: Map<number, Status> }
let nextSessionId = 5000;

function seedSessions(batchId: number, list: [string, string][], mark: (studentId: number, sessionIndex: number) => Status | null) {
  const b = findBatch(batchId)!;
  return list.map(([date, topic], i): Session => {
    const records = new Map<number, Status>();
    for (const id of seed.enrolledIn(b.id)) {
      const s = mark(id, i);
      if (s) records.set(id, s);
    }
    return { id: ++nextSessionId, batch_id: batchId, date, topic, records };
  });
}

const sessions: Session[] = [
  // S4F-2026-001 (minimum 75%)
  ...seedSessions(101, [
    ["2026-10-13", "Orientation and course overview"], ["2026-10-20", "What are green skills?"],
    ["2026-10-27", "Energy and the environment"], ["2026-11-03", "Solar energy basics"],
    ["2026-11-10", "Water conservation"], ["2026-11-17", "Waste management"],
    ["2026-11-24", "Sustainable workplaces"], ["2026-12-01", "Capstone project kick-off"],
  ], (id, i) => {
    if (id === 139 || id === 140) return null; // joined late, never marked → not evaluated
    if (id === 3) return i === 4 ? "ABSENT" : "PRESENT"; // Priya: 7 of 8 → 87.5%
    if (i === 7 && id % 3 === 0) return null; // newest session only partly marked
    if (id % 7 === 1) return i % 2 === 0 ? "ABSENT" : "PRESENT"; // about 50% → below, flagged
    if (id % 11 === 4) return i < 5 ? "ABSENT" : "PRESENT"; // low → flagged
    return (id + i) % 9 === 0 ? "ABSENT" : "PRESENT";
  }),
  // AICTE-2025-004 (closed; minimum 70%)
  ...seedSessions(102, [
    ["2025-07-02", "Introduction to green jobs"], ["2025-07-16", "Renewable energy careers"],
    ["2025-08-06", "Field visit debrief"], ["2025-09-03", "Climate basics"], ["2025-10-01", "Final review"],
  ], (id, i) => {
    if (id === 3) return i === 1 || i === 3 ? "PRESENT" : "ABSENT"; // Priya: 2 of 5 → 40%
    return (id + i) % 6 === 0 ? "ABSENT" : "PRESENT";
  }),
  // S4F-2026-003 (active; minimum 75%). Priya is below the minimum here, so she can't start this batch's test.
  ...seedSessions(106, [
    ["2026-09-14", "Getting started with computers"], ["2026-10-05", "Files and folders"],
    ["2026-11-02", "Internet safety"], ["2026-12-07", "Filling online forms"],
  ], (id, i) => {
    if (id === 108 || id === 110) return null; // never marked → not evaluated
    if (id === 3) return i === 0 ? "PRESENT" : "ABSENT"; // Priya: 1 of 4 → 25%
    return (id + i) % 5 === 0 ? "ABSENT" : "PRESENT";
  }),
  // Demo fixes: final attendance for the batches that were already closed, so their cards and reports aren't empty.
  // 12 weekly sessions from the batch's second week; each student attends a fixed share (no randomness).
  ...pastSessions(103, "2025-08-11", (id) => 7 + ((id * 5) % 6)), // S4F-2025-007: 7–12 of 12
  ...pastSessions(105, "2024-06-10", (id) => (id === 3 ? 11 : 6 + ((id * 7) % 7))), // FDP-2024-001: Priya 11 of 12
  ...pastSessions(108, "2025-09-08", (id) => (id === 3 ? 11 : 8 + ((id * 3) % 5))), // S4F-2025-008: Priya 11 of 12
  ...pastSessions(109, "2025-10-13", (id) => (id === 3 ? 11 : 6 + ((id * 11) % 7))), // S4F-2025-009: Priya 11 of 12
];

/** 12 weekly sessions for a past batch from `first` (YYYY-MM-DD); `attended(studentId)` of them are PRESENT. */
function pastSessions(batchId: number, first: string, attended: (studentId: number) => number) {
  const TOPICS = ["Orientation", "Green skills basics", "Energy and the environment", "Solar energy", "Water conservation", "Waste management",
    "Sustainable workplaces", "Field visit", "Project work", "Project review", "Revision", "Final assessment"];
  const start = Date.parse(`${first}T00:00:00Z`);
  const list = TOPICS.map((topic, i) => [new Date(start + i * 7 * 86_400_000).toISOString().slice(0, 10), topic] as [string, string]);
  return seedSessions(batchId, list, (id, i) => (i < attended(id) ? "PRESENT" : "ABSENT"));
}

const sessionOut = (s: Session) => ({ id: s.id, batch_id: s.batch_id, date: s.date, topic: s.topic });
const sessionDetail = (s: Session) => {
  const b = findBatch(s.batch_id)!;
  return {
    ...sessionOut(s),
    students: studentsOf(b).map((u) => ({ student_id: u.id, full_name: u.full_name, email: u.email, status: s.records.get(u.id) ?? null })),
  };
};

function studentAttendance(b: SeedBatch, studentId: number) {
  const list = sessions.filter((s) => same(s.batch_id, b.id));
  const present = list.filter((s) => s.records.get(studentId) === "PRESENT").length;
  const absent = list.filter((s) => s.records.get(studentId) === "ABSENT").length;
  const total = present + absent;
  const min = minPct(b);
  const attendance_pct = total === 0 ? null : round1((present / total) * 100);
  const eligibility = attendance_pct === null ? "NOT_EVALUATED" : attendance_pct >= min ? "MEETS_REQUIREMENT" : "BELOW_REQUIREMENT";
  return { present, absent, total_recorded: total, attendance_pct, eligibility, is_flagged: eligibility === "BELOW_REQUIREMENT" } as const;
}

/**
 * ELAM-179: each enrolled student's attendance % in a batch (null = not evaluated yet), for the admin reports mock
 * (reportsHandlers.ts). Same numbers as the trainer's attendance summary.
 */
export const batchAttendancePcts = (b: SeedBatch) => studentsOf(b).map((u) => studentAttendance(b, u.id).attendance_pct);

/** Epic 3 assessments (testsHandlers.ts): a student's attendance in a batch, the same numbers as the attendance screens. */
export const attendanceOf = (b: SeedBatch, studentId: number) => studentAttendance(b, studentId);

/** Epic 5 (certificatesHandlers.ts): whether a batch has any attendance session, and a student's live course progress. */
export const hasSessions = (batchId: unknown) => sessions.some((s) => same(s.batch_id, batchId));
export const courseProgressOf = (studentId: number, courseId: unknown) => progress(studentId, courseId);

// ---------- question bank ----------
type Option = "A" | "B" | "C" | "D";
interface Question { id: number; batch_id: number; question_text: string; option_a: string; option_b: string; option_c: string; option_d: string; correct_option: Option; created_at: string }
let nextQuestionId = 7000;
const SEED_QUESTIONS: [string, string, string, string, string, Option][] = [
  ["Which of these is a renewable source of energy?", "Coal", "Solar", "Diesel", "Natural gas", "B"],
  ["What does the 'R' in the 3 Rs of waste stand for first?", "Reduce", "Recycle", "Reuse", "Refuse", "A"],
  ["Which gas is the main cause of the greenhouse effect from human activity?", "Oxygen", "Nitrogen", "Carbon dioxide", "Helium", "C"],
  ["A solar panel turns sunlight into…", "Heat only", "Sound", "Electricity", "Water", "C"],
  ["Which practice saves the most water at home?", "Fixing leaking taps", "Longer showers", "Watering at noon", "Washing cars daily", "A"],
  ["What is a 'green job'?", "Any outdoor job", "A job that helps protect the environment", "A job in a bank", "A job painting walls", "B"],
  ["Which bin should food scraps go in?", "Dry waste", "E-waste", "Wet (compost) waste", "Hazardous waste", "C"],
  ["Which of these uses the least energy for lighting?", "Incandescent bulb", "Halogen bulb", "LED bulb", "Candle", "C"],
];
/** S4F-2026-003 ("Digital Skills Starter"): enough for its 5-question test. */
const SEED_QUESTIONS_106: [string, string, string, string, string, Option][] = [
  ["Which key makes a capital letter while held down?", "Ctrl", "Shift", "Tab", "Esc", "B"],
  ["A folder is used to…", "Print pages", "Group files together", "Send email", "Play music", "B"],
  ["Which of these is a sign of a phishing email?", "A known sender", "A request for your password", "Correct spelling", "No links", "B"],
  ["What does 'https' at the start of a web address show?", "The site is fast", "The connection is encrypted", "The site is free", "The site is new", "B"],
  ["Before submitting an online form you should…", "Close the browser", "Check every field", "Refresh the page", "Clear the cookies", "B"],
  ["Which is the strongest password?", "password123", "Your birth date", "T7#qL9!vR2", "abcdef", "C"],
];
const questions: Question[] = [
  ...SEED_QUESTIONS.map(([question_text, option_a, option_b, option_c, option_d, correct_option], i) => ({
    id: ++nextQuestionId, batch_id: 101, question_text, option_a, option_b, option_c, option_d, correct_option,
    created_at: new Date(Date.UTC(2026, 1, 1 + i, 9)).toISOString(),
  })),
  ...SEED_QUESTIONS_106.map(([question_text, option_a, option_b, option_c, option_d, correct_option], i) => ({
    id: ++nextQuestionId, batch_id: 106, question_text, option_a, option_b, option_c, option_d, correct_option,
    created_at: new Date(Date.UTC(2026, 8, 10 + i, 9)).toISOString(),
  })),
];
const byNewest = <T extends { created_at: string }>(a: T, z: T) => z.created_at.localeCompare(a.created_at);

/** Epic 3 assessments (testsHandlers.ts): a batch's question bank, oldest first. Same objects, so new questions count at once. */
export const bankOf = (batchId: unknown) => questions.filter((q) => same(q.batch_id, batchId)).sort((a, z) => a.id - z.id);

// ---------- handlers ----------
export const learningHandlers = [
  // ===== Trainer dashboard (ELAM-202) =====
  http.get("*/api/trainer/batches", as("TRAINER", "trainer-batches", ({ me }) =>
    ok(seed.batches.filter((b) => same(b.trainer_id, me.id)).map((b) => learningBatch(b, true))))),

  http.get("*/api/trainer/dashboard/summary", as("TRAINER", "trainer-summary", ({ me }) => {
    const mine = seed.batches.filter((b) => same(b.trainer_id, me.id));
    const students = new Set(mine.flatMap((b) => [...seed.enrolledIn(b.id)])); // distinct students
    return ok({
      total_batches: mine.length,
      active_batches: mine.filter((b) => b.status === "ACTIVE").length,
      closed_batches: mine.filter((b) => b.status === "CLOSED").length,
      total_students: students.size,
    });
  }, 500)),

  // ===== Attendance (ELAM-226) =====
  http.get("*/api/batches/:id/attendance", as("TRAINER", "sessions", ({ me, params }) => {
    const b = trainerBatch(me, params.id);
    if (b instanceof Response) return b;
    return ok(sessions.filter((s) => same(s.batch_id, b.id)).sort((a, z) => z.date.localeCompare(a.date)).map(sessionOut));
  })),

  http.post("*/api/batches/:id/attendance", as("TRAINER", "create-session", async ({ me, params, request }) => {
    const b = trainerBatch(me, params.id);
    if (b instanceof Response) return b;
    if (b.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed, so attendance can't be changed.");
    const body = (await request.json().catch(() => ({}))) as { date?: string; topic?: string };
    const date = String(body.date ?? "").trim();
    const topic = String(body.topic ?? "").trim();
    const fields: Record<string, string> = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fields.date = "Pick a date.";
    else if (date > todayIso()) fields.date = "The date can't be in the future.";
    if (!topic) fields.topic = "Enter the topic.";
    else if (topic.length > 200) fields.topic = "Keep the topic under 200 characters.";
    if (Object.keys(fields).length) return fail(400, "VALIDATION_ERROR", Object.values(fields)[0], { fields });
    const existing = sessions.find((s) => same(s.batch_id, b.id) && s.date === date);
    if (existing) return fail(409, "DUPLICATE_SESSION", "A session already exists for this date.", { session_id: existing.id });
    const s: Session = { id: ++nextSessionId, batch_id: Number(b.id), date, topic, records: new Map() };
    sessions.push(s);
    return ok(sessionOut(s), 201);
  })),

  http.get("*/api/attendance-sessions/:id", as("TRAINER", "session", ({ me, params }) => {
    const s = sessions.find((x) => same(x.id, params.id));
    if (!s) return fail(404, "SESSION_NOT_FOUND", "That session doesn't exist.");
    const b = trainerBatch(me, s.batch_id);
    if (b instanceof Response) return b;
    return ok(sessionDetail(s));
  })),

  http.put("*/api/attendance-sessions/:id", as("TRAINER", "save-attendance", async ({ me, params, request }) => {
    const s = sessions.find((x) => same(x.id, params.id));
    if (!s) return fail(404, "SESSION_NOT_FOUND", "That session doesn't exist.");
    const b = trainerBatch(me, s.batch_id);
    if (b instanceof Response) return b;
    if (b.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed, so attendance can't be changed.");
    const body = (await request.json().catch(() => ({}))) as { records?: { student_id: unknown; status: unknown }[] };
    if (!Array.isArray(body.records)) return fail(400, "VALIDATION_ERROR", "Send the attendance records.");
    const inBatch = seed.enrolledIn(b.id);
    for (const r of body.records) {
      if (!inBatch.has(Number(r.student_id))) return fail(400, "VALIDATION_ERROR", "One of the students isn't in this batch.");
      if (r.status !== "PRESENT" && r.status !== "ABSENT") return fail(400, "VALIDATION_ERROR", "Each status must be PRESENT or ABSENT.");
    }
    for (const r of body.records) s.records.set(Number(r.student_id), r.status as Status);
    return ok(sessionDetail(s));
  }, 600)),

  // ===== Attendance summary (ELAM-237) =====
  http.get("*/api/batches/:id/attendance-summary", as("TRAINER", "attendance-summary", ({ me, params }) => {
    const b = trainerBatch(me, params.id);
    if (b instanceof Response) return b;
    const rows = studentsOf(b).map((u) => ({ student_id: u.id, full_name: u.full_name, email: u.email, ...studentAttendance(b, u.id) }));
    const pcts = rows.map((r) => r.attendance_pct).filter((p): p is number => p !== null);
    return ok({
      batch: learningBatch(b),
      min_attendance_pct: minPct(b),
      total_sessions: sessions.filter((s) => same(s.batch_id, b.id)).length,
      average_attendance_pct: pcts.length ? round1(pcts.reduce((a, z) => a + z, 0) / pcts.length) : null,
      students: rows,
    });
  })),

  // ===== Question bank (ELAM-251) =====
  http.get("*/api/batches/:id/questions", as("TRAINER", "questions", ({ me, params }) => {
    const b = trainerBatch(me, params.id);
    if (b instanceof Response) return b;
    return ok(questions.filter((q) => same(q.batch_id, b.id)).sort(byNewest).map(({ batch_id: _b, ...q }) => q));
  })),

  http.post("*/api/batches/:id/questions", as("TRAINER", "create-question", async ({ me, params, request }) => {
    const b = trainerBatch(me, params.id);
    if (b instanceof Response) return b;
    if (b.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed, so questions can't be added.");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const text = (k: string) => String(body[k] ?? "").trim();
    const fields: Record<string, string> = {};
    if (!text("question_text")) fields.question_text = "Enter the question.";
    for (const k of ["a", "b", "c", "d"]) if (!text(`option_${k}`)) fields[`option_${k}`] = `Enter option ${k.toUpperCase()}.`;
    if (!["A", "B", "C", "D"].includes(text("correct_option"))) fields.correct_option = "Choose the correct option.";
    if (Object.keys(fields).length) return fail(400, "VALIDATION_ERROR", "Some fields are missing: fill in the question, all four options and the correct option.", { fields });
    const q: Question = {
      id: ++nextQuestionId, batch_id: Number(b.id), question_text: text("question_text"),
      option_a: text("option_a"), option_b: text("option_b"), option_c: text("option_c"), option_d: text("option_d"),
      correct_option: text("correct_option") as Option, created_at: new Date().toISOString(),
    };
    questions.push(q);
    const { batch_id: _b, ...out } = q;
    return ok(out, 201);
  }, 500)),

  // ===== Student dashboard (ELAM-210) =====
  http.get("*/api/student/enrollments", as("STUDENT", "student-enrollments", ({ me }) => {
    const mine = seed.batches.filter((b) => seed.enrolledIn(b.id).has(me.id));
    return ok(mine.map((b) => {
      const program = seed.programs.find((p) => same(p.id, b.program_id));
      const att = studentAttendance(b, me.id);
      return {
        batch: learningBatch(b),
        program: { id: b.program_id, name: program?.name ?? "—" },
        // null when the course isn't published / has no modules. Epic 5: a past batch shows the progress recorded at closure.
        progress_pct: certificateHooks.closedProgress?.(b.id, me.id) ?? progress(me.id, b.course_id)?.progress_pct ?? null,
        attendance_pct: att.attendance_pct,
        min_attendance_pct: minPct(b),
        eligibility: att.eligibility,
        certificate: certificateHooks.forEnrollment?.(b.id, me.id) ?? null, // Epic 5 (ELAM-31, assumed field)
      };
    }));
  })),

  http.get("*/api/student/dashboard/summary", as("STUDENT", "student-summary", ({ me }) => {
    const mine = seed.batches.filter((b) => seed.enrolledIn(b.id).has(me.id));
    return ok({
      total_programs: new Set(mine.map((b) => String(b.program_id))).size,
      total_batches: mine.length,
      active_batches: mine.filter((b) => b.status === "ACTIVE").length,
      closed_batches: mine.filter((b) => b.status === "CLOSED").length,
    });
  }, 500)),

  // ===== Course learning (ELAM-218) =====
  http.get("*/api/student/batches/:id/course", as("STUDENT", "course", ({ me, params }) => {
    const b = studentBatch(me, params.id);
    if (b instanceof Response) return b;
    const course = seed.courses.find((c) => same(c.id, b.course_id));
    if (!course) return fail(404, "NOT_FOUND", "This batch has no course.");
    if (!course.is_published) return fail(409, "COURSE_NOT_PUBLISHED", "This course isn't published yet.");
    const done = completedBy(me.id);
    const p = progress(me.id, course.id);
    return ok({
      batch: learningBatch(b),
      course: { id: course.id, title: course.title, description: course.description, is_published: course.is_published },
      modules: [...course.modules].sort((a, z) => a.sequence_order - z.sequence_order).map((m) => {
        const extra = extraMaterials.get(Number(m.id));
        return {
          id: m.id, title: m.title, sequence_order: m.sequence_order,
          material_type: m.material_url ? m.material_type : null,
          material_url: m.material_url ? servedUrl(m.material_url, m.title) : null,
          ...(extra ? { materials: extra.map((x) => ({ ...x, url: servedUrl(x.url, x.title) })) } : {}),
          completed: done.has(Number(m.id)),
        };
      }),
      progress_pct: p?.progress_pct ?? 0,
      completed_count: p?.completed_count ?? 0,
      total_modules: p?.total_modules ?? course.modules.length,
    });
  })),

  http.post("*/api/student/modules/:id/complete", as("STUDENT", "complete-module", ({ me, params }) => {
    const course = seed.courses.find((c) => c.modules.some((m) => same(m.id, params.id)));
    if (!course) return fail(404, "NOT_FOUND", "That module doesn't exist.");
    const enrolledInCourse = seed.batches.some((b) => same(b.course_id, course.id) && seed.enrolledIn(b.id).has(me.id));
    if (!enrolledInCourse) return fail(403, "BATCH_ACCESS_DENIED", "You don't have access to this module.");
    if (!course.is_published) return fail(409, "COURSE_NOT_PUBLISHED", "This course isn't published yet.");
    completedBy(me.id).add(Number(params.id)); // idempotent: a second call changes nothing
    const p = progress(me.id, course.id)!;
    return ok({ module_id: Number(params.id), completed: true, ...p });
  }, 600)),

  // ===== Own attendance (ELAM-237 / ELAM-241) =====
  http.get("*/api/student/batches/:id/attendance-summary", as("STUDENT", "my-attendance", ({ me, params }) => {
    const b = studentBatch(me, params.id);
    if (b instanceof Response) return b;
    const att = studentAttendance(b, me.id);
    return ok({
      batch: learningBatch(b),
      min_attendance_pct: minPct(b),
      present: att.present, absent: att.absent, total_recorded: att.total_recorded,
      attendance_pct: att.attendance_pct, eligibility: att.eligibility,
      sessions: sessions.filter((s) => same(s.batch_id, b.id)).sort((a, z) => z.date.localeCompare(a.date))
        .map((s) => ({ date: s.date, topic: s.topic, status: s.records.get(me.id) ?? null })),
    });
  })),
];
