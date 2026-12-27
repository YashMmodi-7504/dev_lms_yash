import { delay, http, HttpResponse } from "msw";
import { SEED_CLOSED_BATCH_IDS, seed, type SeedBatch } from "./adminHandlers";
import { attendanceOf, courseProgressOf, hasSessions } from "./learningHandlers";
import { closedTestBest } from "./testsHandlers";
import { projectOutcome } from "./projectsHandlers";
import { batchClosures, certificateHooks, mockFailing } from "./sharedState";
import { env } from "@/config/env";

/**
 * In-browser fake API for Epic 5 (ELAM-5) certification. Frontend testing only — NOT backend code. Every endpoint and
 * field is assumed by the frontend (docs/API_CONTRACT.md §2.15). The eligibility rules below live ONLY here, standing
 * in for the backend; the screens never work out eligibility or validity themselves.
 *
 *   POST /api/admin/batches/:id/close          (Super Admin) → { batch: { id, status: "CLOSED", closedAt }, eligibility: { status: "PENDING" } }
 *        409 BATCH_ALREADY_CLOSED · 422 BATCH_NOT_CLOSABLE (not started yet) · 404 · 403
 *   GET  /api/admin/batches/:id/eligibility    (Super Admin) → { status, summary: { evaluated, eligible, notEligible }, students: [...] }
 *        PENDING for about 3 seconds after closing (summary zeros, no rows), then COMPLETED. 409 BATCH_NOT_CLOSED · 404 · 403
 *   GET  /api/student/batches/:id/certificate  (the student) → application/pdf, only when ISSUED
 *        404 CERTIFICATE_NOT_FOUND (unknown batch) · 403 BATCH_ACCESS_DENIED (not enrolled) · 409 CERTIFICATE_NOT_ISSUED · 410 CERTIFICATE_REVOKED
 *   GET  /api/public/verify/:certificateUid    (no auth) → { status: "VALID", certificate: { studentName, programName, issuedAt } }
 *        unknown → 404 CERTIFICATE_NOT_FOUND · revoked → 200 { status: "REVOKED" } · "test-not-found-200" → 200 { status: "NOT_FOUND" }
 *        · "test-server-error" → 500
 * Each enrollment from GET /api/student/enrollments carries `certificate` (set through sharedState.certificateHooks).
 *
 * Eligibility (per student, with the program's min_attendance_pct, pass_pct and project_required):
 * - Attendance: the attendance screens' number (every seeded closed batch now has final attendance sessions). A batch
 *   with no sessions at all that closed before Epic 5 would use a recorded figure instead. No attendance → not eligible.
 * - Assessment: best score over the batch's closed tests. No closed test yet → not checked. Past batches without
 *   tests use a recorded score.
 * - Course: the student's live progress if they have any; otherwise a recorded figure. Must be 100%.
 * - Project (only if required): the latest review must be Approved. Past batches without project data use a record.
 * "Recorded" figures are fixed per student and batch (no randomness), so every screen and reload agrees.
 *
 * Demo data — Priya (student@edunet.org):
 *   S4F-2026-001, S4F-2026-003, S4FA-2026-001  active                   → certificate null ("after the batch is closed")
 *   AICTE-2025-004                             NOT_ELIGIBLE (2 reasons: attendance 40% / 70%, course not completed)
 *   S4F-2025-008                               ELIGIBLE (the batch's PDFs are still generating)
 *   S4F-2025-009                               ISSUED   uid q8Zt3VnK7LmP2xR9wBc4Hs6J → verify VALID
 *   FDP-2024-001                               REVOKED  uid R3vK9mT2pX7bN4qL8sW1yZ6d → verify "cannot be verified"
 * Closing S4F-2026-003 as admin: PENDING, then COMPLETED after about 3 s with a mix (eligible, one reason, two reasons).
 *
 * Test switches — localStorage.mockFail (comma-separated): close-batch, eligibility, certificate-pdf, verify → 500.
 * Closing is recorded in sharedState.batchClosures (sessionStorage), so a closed batch, its date and its eligibility
 * check survive a reload and a switch of demo login in the same tab; every other mock reads the same batch status.
 */

type Program = (typeof seed.programs)[number];
interface Reason { code: string; message: string; required?: number | null; actual?: number | null }
interface Outcome { studentId: number; name: string; email: string; status: "ELIGIBLE" | "NOT_ELIGIBLE"; reasons: Reason[]; completed: boolean }
interface Run { status: "PENDING" | "COMPLETED"; completesAt: number; finishedAt: string }

const ADMIN_AUTH = "Bearer mock-token-1";
const same = (a: unknown, b: unknown) => String(a) === String(b);
const ok = <T,>(data: T, status = 200) => HttpResponse.json({ success: true, data }, { status });
const fail = (status: number, error_code: string, message: string) => HttpResponse.json({ success: false, error_code, message }, { status });
const findBatch = (id: unknown) => seed.batches.find((b) => same(b.id, id));
const programOf = (b: SeedBatch) => seed.programs.find((p) => same(p.id, b.program_id)) as Program | undefined;
const userOf = (id: number) => seed.users.find((u) => same(u.id, id));
const fmt = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

/** Batches that were already closed in the seed: their missing figures come from fixed records. Batches closed in the
 * demo are not "past": they are evaluated from their live attendance, tests, progress and project. */
const PAST = SEED_CLOSED_BATCH_IDS;

/** Fixed per student and batch: 0–99. */
const h = (batchId: unknown, studentId: number) => (studentId * 31 + Number(batchId) * 17) % 100;

/** Per student overrides (batch:student). Priya's past batches, so she has one batch per certificate status. */
const OVERRIDE: Record<string, Partial<{ attendance: number | null; assessment: number | null; completion: number | null; project: "APPROVED" | "OTHER" }>> = {
  "102:3": { assessment: 76, completion: null }, // + her real 40% attendance → 2 reasons
  // Attendance for these three comes from their seeded sessions (Priya 11 of 12 = 91.7%, learningHandlers.ts).
  "105:3": { assessment: 81, completion: 100, project: "APPROVED" },
  "108:3": { assessment: 74, completion: 100, project: "APPROVED" },
  "109:3": { assessment: 79, completion: 100, project: "APPROVED" },
};
const REVOKED = new Set(["105:3", "109:141"]);
/** Fixed certificate IDs for the demo (24 characters); the others are generated from the batch and student. */
const FIXED_UID: Record<string, string> = { "109:3": "q8Zt3VnK7LmP2xR9wBc4Hs6J", "105:3": "R3vK9mT2pX7bN4qL8sW1yZ6d" };
const B62 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
function uidFor(batchId: unknown, studentId: number) {
  const key = `${batchId}:${studentId}`;
  if (FIXED_UID[key]) return FIXED_UID[key];
  let x = (Number(batchId) * 7919 + studentId * 104729) >>> 0;
  let out = "";
  for (let i = 0; i < 24; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; out += B62[(x >>> 8) % 62]; }
  return out;
}

const runs = new Map<string, Run>();
for (const id of PAST) {
  const b = findBatch(id)!;
  runs.set(id, { status: "COMPLETED", completesAt: 0, finishedAt: b.closed_at ?? `${b.end_date}T18:00:00.000Z` });
}
// Checks started by closing a batch earlier in this tab (pending ones finish at their original time).
for (const [id, c] of Object.entries(batchClosures.all())) {
  if (PAST.has(id)) continue;
  const done = Date.now() >= c.check_completes_at;
  runs.set(id, { status: done ? "COMPLETED" : "PENDING", completesAt: c.check_completes_at, finishedAt: done ? new Date(c.check_completes_at).toISOString() : "" });
}
function runOf(b: SeedBatch): Run | undefined {
  const r = runs.get(String(b.id));
  if (r && r.status === "PENDING" && Date.now() >= r.completesAt) { r.status = "COMPLETED"; r.finishedAt = new Date(r.completesAt).toISOString(); }
  return r;
}

function inputs(b: SeedBatch, studentId: number) {
  const o = OVERRIDE[`${b.id}:${studentId}`] ?? {};
  const past = PAST.has(String(b.id));
  const k = h(b.id, studentId);

  const att = attendanceOf(b, studentId);
  const attendance = "attendance" in o ? o.attendance! : att.total_recorded > 0 ? att.attendance_pct : !hasSessions(b.id) && past ? 55 + (k % 45) : null;

  const t = closedTestBest(b.id, studentId);
  const assessment: number | null | undefined = "assessment" in o ? o.assessment : t.hasClosedTests ? t.best : past ? 35 + ((k * 7) % 65) : undefined;

  const live = courseProgressOf(studentId, b.course_id);
  const completion: number | null = "completion" in o ? o.completion! : live && live.completed_count > 0 ? live.progress_pct : past ? (k % 9 === 0 ? 60 : 100) : k % 3 === 0 ? 100 : 40 + (k % 50);

  let project: "APPROVED" | "OTHER" | undefined;
  if (programOf(b)?.project_required) {
    const p = projectOutcome(b, studentId);
    project = o.project ?? (p.status ? (p.status === "APPROVED" ? "APPROVED" : "OTHER") : past ? (k % 11 === 0 ? "OTHER" : "APPROVED") : p.configured ? "OTHER" : undefined);
  }
  return { attendance, assessment, completion, project };
}

function evaluate(b: SeedBatch, studentId: number): Outcome {
  const p = programOf(b);
  const min = p?.min_attendance_pct ?? 75;
  const pass = p?.pass_pct ?? 40;
  const x = inputs(b, studentId);
  const reasons: Reason[] = [];
  if (x.attendance === null) reasons.push({ code: "ATTENDANCE_BELOW_MIN", message: `No attendance recorded — minimum ${min}%`, required: min, actual: null });
  else if (x.attendance < min) reasons.push({ code: "ATTENDANCE_BELOW_MIN", message: `Attendance ${fmt(x.attendance)} — minimum ${min}%`, required: min, actual: x.attendance });
  if (x.assessment === null) reasons.push({ code: "ASSESSMENT_BELOW_MIN", message: `No assessment attempted — pass mark ${pass}%`, required: pass, actual: null });
  else if (x.assessment !== undefined && x.assessment < pass) reasons.push({ code: "ASSESSMENT_BELOW_MIN", message: `Best assessment score ${fmt(x.assessment)} — pass mark ${pass}%`, required: pass, actual: x.assessment });
  if (x.completion === null) reasons.push({ code: "COURSE_INCOMPLETE", message: "Course not completed" });
  else if (x.completion < 100) reasons.push({ code: "COURSE_INCOMPLETE", message: `Course ${fmt(x.completion)} complete — all modules required`, required: 100, actual: x.completion });
  if (x.project === "OTHER") reasons.push({ code: "PROJECT_NOT_APPROVED", message: "Capstone project not approved" });
  const u = userOf(studentId);
  return { studentId, name: u?.full_name ?? `Student ${studentId}`, email: u?.email ?? "", status: reasons.length ? "NOT_ELIGIBLE" : "ELIGIBLE", reasons, completed: x.completion !== null && x.completion >= 100 };
}

const studentsOf = (b: SeedBatch) => [...seed.enrolledIn(b.id)].sort((a, z) => a - z);

/** Eligibility results as the endpoint returns them (no rows while PENDING). */
function results(b: SeedBatch) {
  const r = runOf(b);
  if (!r || r.status === "PENDING") return { status: "PENDING" as const, summary: { evaluated: 0, eligible: 0, notEligible: 0 }, students: [] };
  const students = studentsOf(b).map((id) => evaluate(b, id)).sort((a, z) => a.name.localeCompare(z.name));
  const eligible = students.filter((s) => s.status === "ELIGIBLE").length;
  return {
    status: "COMPLETED" as const,
    summary: { evaluated: students.length, eligible, notEligible: students.length - eligible },
    students: students.map(({ completed, ...s }) => s),
  };
}

/** The certificate for one student in one batch, or null when the batch isn't closed (or its check is still running). */
function certificateFor(b: SeedBatch, studentId: number) {
  if (b.status !== "CLOSED") return null;
  const r = runOf(b);
  if (!r || r.status === "PENDING") return null;
  const e = evaluate(b, studentId);
  if (e.status === "NOT_ELIGIBLE") return { status: "NOT_ELIGIBLE" as const, certificateUid: null, issuedAt: null, reasons: e.reasons.map(({ code, message }) => ({ code, message })) };
  if (b.certificates_generating) return { status: "ELIGIBLE" as const, certificateUid: null, issuedAt: null, reasons: [] };
  const key = `${b.id}:${studentId}`;
  const issuedAt = PAST.has(String(b.id)) ? new Date(Date.parse(`${b.end_date}T10:00:00.000Z`) + 14 * 86_400_000).toISOString() : r.finishedAt;
  return { status: REVOKED.has(key) ? ("REVOKED" as const) : ("ISSUED" as const), certificateUid: uidFor(b.id, studentId), issuedAt, reasons: [] };
}

/** For reports (reportsHandlers.ts): per batch, students who completed the course, and issued ÷ evaluated once closed. */
export function batchCertification(b: SeedBatch) {
  const ids = studentsOf(b);
  const completed = ids.filter((id) => evaluate(b, id).completed).length;
  const r = b.status === "CLOSED" ? runOf(b) : undefined;
  if (!r || r.status !== "COMPLETED") return { students: ids.length, completed, evaluated: 0, issued: 0, closed: false };
  const issued = ids.filter((id) => certificateFor(b, id)?.status === "ISSUED").length;
  return { students: ids.length, completed, evaluated: ids.length, issued, closed: true };
}

certificateHooks.forEnrollment = (batchId, studentId) => {
  const b = findBatch(batchId);
  return b ? certificateFor(b, studentId) : null;
};
certificateHooks.closedProgress = (batchId, studentId) => {
  const o = OVERRIDE[`${batchId}:${studentId}`];
  return PAST.has(String(batchId)) && typeof o?.completion === "number" ? o.completion : undefined;
};

/** Finds a certificate by its ID across all closed batches. */
function findByUid(uid: string) {
  for (const b of seed.batches) {
    if (b.status !== "CLOSED") continue;
    for (const id of seed.enrolledIn(b.id)) {
      if (uidFor(b.id, id) !== uid) continue;
      const c = certificateFor(b, id);
      if (c && (c.status === "ISSUED" || c.status === "REVOKED")) return { b, studentId: id, c };
    }
  }
  return null;
}

const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

/** A real PDF (pdf-lib) with a QR code (qrcode) to the public verify page. Loaded only when a certificate is opened. */
async function certificatePdf(b: SeedBatch, studentId: number, uid: string, issuedAt: string) {
  const [{ PDFDocument, StandardFonts, rgb }, QR] = await Promise.all([import("pdf-lib"), import("qrcode")]);
  const doc = await PDFDocument.create();
  doc.setTitle(`Edunet certificate ${uid}`);
  const page = doc.addPage([842, 595]); // A4 landscape
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.12, 0.23, 0.45);
  const grey = rgb(0.35, 0.38, 0.42);
  page.drawRectangle({ x: 24, y: 24, width: 794, height: 547, borderColor: navy, borderWidth: 3 });
  const center = (text: string, y: number, size: number, font = regular, color = grey) =>
    page.drawText(text, { x: (842 - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color });
  const program = programOf(b)?.name ?? "—";
  center("Edunet Foundation · Edunet Unified LMS", 520, 13);
  center("Certificate of Completion", 465, 34, bold, navy);
  center("This certifies that", 420, 14);
  center(userOf(studentId)?.full_name ?? "Student", 380, 30, bold, rgb(0.1, 0.1, 0.12));
  center("has successfully completed", 345, 14);
  center(program, 312, 20, bold, navy);
  center(`Batch ${b.batch_code}`, 285, 13);
  page.drawText(`Issued on ${longDate(issuedAt)}`, { x: 70, y: 120, size: 12, font: regular, color: grey });
  page.drawText(`Certificate ID: ${uid}`, { x: 70, y: 100, size: 12, font: bold, color: grey });
  const url = `${env.publicAppUrl}/verify/${uid}`; // VITE_PUBLIC_APP_URL, or the current origin (Vercel previews)
  page.drawText(`Verify at ${url}`, { x: 70, y: 80, size: 9, font: regular, color: grey });
  const png = await QR.toDataURL(url, { margin: 1, width: 240 });
  const img = await doc.embedPng(png);
  page.drawImage(img, { x: 842 - 70 - 120, y: 70, width: 120, height: 120 });
  page.drawText("Scan to verify", { x: 842 - 70 - 100, y: 56, size: 9, font: regular, color: grey });
  return doc.save();
}

const meId = (r: Request) => Number(r.headers.get("Authorization")?.replace("Bearer mock-token-", "") ?? NaN);

export const certificatesHandlers = [
  // ===== ELAM-29 =====
  http.post("*/api/admin/batches/:id/close", async ({ request, params }) => {
    await delay(700);
    if (request.headers.get("Authorization") !== ADMIN_AUTH) return fail(403, "FORBIDDEN", "Only a Super Admin can do this.");
    if (mockFailing("close-batch")) return fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");
    const b = findBatch(params.id);
    if (!b) return fail(404, "NOT_FOUND", "That batch doesn't exist.");
    if (b.status === "CLOSED") return fail(409, "BATCH_ALREADY_CLOSED", "This batch is already closed.");
    const now = new Date();
    if (b.start_date > now.toISOString().slice(0, 10)) return fail(422, "BATCH_NOT_CLOSABLE", "This batch hasn't started yet, so it can't be closed.");
    b.status = "CLOSED";
    b.closed_at = now.toISOString();
    const completesAt = Date.now() + 3000;
    runs.set(String(b.id), { status: "PENDING", completesAt, finishedAt: "" });
    batchClosures.record(b.id, { closed_at: b.closed_at, check_completes_at: completesAt });
    return ok({ batch: { id: b.id, status: "CLOSED", closedAt: b.closed_at }, eligibility: { status: "PENDING" } });
  }),

  http.get("*/api/admin/batches/:id/eligibility", async ({ request, params }) => {
    await delay(350);
    if (request.headers.get("Authorization") !== ADMIN_AUTH) return fail(403, "FORBIDDEN", "Only a Super Admin can do this.");
    if (mockFailing("eligibility")) return fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");
    const b = findBatch(params.id);
    if (!b) return fail(404, "NOT_FOUND", "That batch doesn't exist.");
    if (b.status !== "CLOSED") return fail(409, "BATCH_NOT_CLOSED", "Eligibility is checked when the batch is closed.");
    return ok(results(b));
  }),

  // ===== ELAM-31 =====
  http.get("*/api/student/batches/:id/certificate", async ({ request, params }) => {
    await delay(500);
    const id = meId(request);
    const me = seed.users.find((u) => u.id === id);
    if (!me || me.role !== "STUDENT") return fail(403, "FORBIDDEN", "Only students can do this.");
    if (mockFailing("certificate-pdf")) return fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");
    const b = findBatch(params.id);
    if (!b) return fail(404, "CERTIFICATE_NOT_FOUND", "We couldn't find a certificate for this batch.");
    if (!seed.enrolledIn(b.id).has(id)) return fail(403, "BATCH_ACCESS_DENIED", "You're not enrolled in this batch.");
    const c = certificateFor(b, id);
    if (c?.status === "REVOKED") return fail(410, "CERTIFICATE_REVOKED", "This certificate has been revoked.");
    if (c?.status !== "ISSUED" || !c.certificateUid || !c.issuedAt) return fail(409, "CERTIFICATE_NOT_ISSUED", "This certificate hasn't been issued yet.");
    const bytes = await certificatePdf(b, id, c.certificateUid, c.issuedAt);
    return new HttpResponse(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="Edunet-Certificate-${b.batch_code}-${c.certificateUid}.pdf"`,
        "Access-Control-Expose-Headers": "Content-Disposition",
      },
    });
  }),

  // ===== ELAM-402 (public: no token checked) =====
  http.get("*/api/public/verify/:uid", async ({ params }) => {
    await delay(450);
    const uid = String(params.uid);
    if (uid === "test-server-error" || mockFailing("verify")) return fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");
    if (uid === "test-not-found-200") return ok({ status: "NOT_FOUND" });
    const hit = findByUid(uid);
    if (!hit) return fail(404, "CERTIFICATE_NOT_FOUND", "No certificate found for this ID.");
    if (hit.c.status !== "ISSUED") return ok({ status: hit.c.status });
    return ok({
      status: "VALID",
      certificate: { studentName: userOf(hit.studentId)?.full_name ?? "—", programName: programOf(hit.b)?.name ?? "—", issuedAt: hit.c.issuedAt },
    });
  }),
];
