import { delay, http, HttpResponse } from "msw";
import { seed, type SeedBatch } from "./adminHandlers";
import { batchAttendancePcts } from "./learningHandlers";
import { mockFailing } from "./sharedState";

/**
 * In-browser fake API for ELAM-179 (admin dashboard and reports). Frontend testing only — not backend code.
 * The backend ticket is ELAM-178; every endpoint and field here is assumed by the frontend — please confirm.
 *
 *   GET /api/admin/reports?program_id=&institution_id=            → { success, data: Report }
 *   GET /api/admin/reports/export.csv?program_id=&institution_id= → text/csv (UTF-8 with BOM), same rows as `rows`
 *
 * Only the Super Admin token (mock-token-1) is accepted; anyone else gets 403 FORBIDDEN.
 * Built from the same programs, institutions, batches, enrolments and attendance as the other mock screens:
 * - total_programs: all programs (active and archived) with no filter, so it matches the Programs page "All" count (5);
 *   with a program filter it is 1; with only an institution filter, the programs that have a batch there.
 * - total_batches: batches matching both filters (6 with no filter, as on the Batches page).
 * - total_students: distinct students enrolled in those batches (49 with no filter = the directory's student count).
 * - attendance_pct per batch: the average of its students' attendance %, the same number as the trainer's
 *   attendance summary (S4F-2026-001 → 77.9%); null when nobody has been marked yet.
 *   avg_attendance_pct: the average over every evaluated student in scope (weighted by students, not batches).
 *
 * PLACEHOLDER DATA — completion and certification: courses and certificates are finished in Epic 5, so the
 * completed and certified counts below are made up per batch. completion_pct / certification_pct are those counts
 * ÷ enrolled students. The real definitions are a question for the backend (ELAM-178).
 *
 * Test switches — localStorage.mockFail (comma-separated), read on every request:
 *   admin-reports       → GET /api/admin/reports returns 500
 *   admin-export        → the CSV export returns 500
 *   admin-export-json   → the CSV export returns 200 with a JSON body (the page must refuse it)
 *   admin-recent-batches → GET /api/batches returns 500 (in adminHandlers.ts)
 */

const ADMIN_AUTH = "Bearer mock-token-1";
const same = (a: unknown, b: unknown) => String(a) === String(b);
const round1 = (n: number) => Math.round(n * 10) / 10;
const fail = (status: number, error_code: string, message: string) => HttpResponse.json({ success: false, error_code, message }, { status });

/** PLACEHOLDER (until Epic 5): students who completed the course and who got a certificate, per batch id. */
const PLACEHOLDER_OUTCOMES: Record<string, { completed: number; certified: number }> = {
  "101": { completed: 19, certified: 0 }, // active
  "102": { completed: 28, certified: 22 },
  "103": { completed: 27, certified: 26 },
  "104": { completed: 0, certified: 0 }, // no students yet → shown as "—"
  "105": { completed: 22, certified: 20 },
  "106": { completed: 2, certified: 0 }, // active
};

function batchRow(b: SeedBatch) {
  const students = seed.enrolledIn(b.id).size;
  const pcts = batchAttendancePcts(b).filter((p): p is number => p !== null);
  const o = PLACEHOLDER_OUTCOMES[String(b.id)] ?? { completed: 0, certified: 0 };
  const completed = Math.min(o.completed, students);
  const certified = Math.min(o.certified, completed);
  return {
    batch_id: b.id,
    batch_code: b.batch_code,
    program_name: seed.programs.find((p) => same(p.id, b.program_id))?.name ?? "—",
    institution_name: seed.institutions.find((i) => same(i.id, b.institution_id))?.name ?? "—",
    students,
    attendance_pct: pcts.length ? round1(pcts.reduce((a, z) => a + z, 0) / pcts.length) : null,
    completion_pct: students ? round1((completed / students) * 100) : null,
    certification_pct: students ? round1((certified / students) * 100) : null,
    // Internal sums for the totals; stripped before sending.
    _pcts: pcts,
    _completed: completed,
    _certified: certified,
  };
}

function buildReport(url: string) {
  const sp = new URL(url).searchParams;
  const programId = sp.get("program_id") || "";
  const institutionId = sp.get("institution_id") || "";
  const list = seed.batches.filter((b) => (!programId || same(b.program_id, programId)) && (!institutionId || same(b.institution_id, institutionId)));
  const full = list.map(batchRow);

  const allPcts = full.flatMap((r) => r._pcts);
  const enrolments = full.reduce((a, r) => a + r.students, 0);
  const distinct = new Set(list.flatMap((b) => [...seed.enrolledIn(b.id)]));
  const total_programs = programId
    ? seed.programs.filter((p) => same(p.id, programId)).length
    : institutionId
      ? new Set(list.map((b) => String(b.program_id))).size
      : seed.programs.length;

  const rows = full
    .map(({ _pcts, _completed, _certified, ...r }) => r)
    .sort((a, b) => a.batch_code.localeCompare(b.batch_code));
  return {
    total_programs,
    total_batches: list.length,
    total_students: distinct.size,
    avg_attendance_pct: allPcts.length ? round1(allPcts.reduce((a, z) => a + z, 0) / allPcts.length) : null,
    completion_pct: enrolments ? round1((full.reduce((a, r) => a + r._completed, 0) / enrolments) * 100) : null,
    certification_rate_pct: enrolments ? round1((full.reduce((a, r) => a + r._certified, 0) / enrolments) * 100) : null,
    rows,
    generated_at: new Date().toISOString(),
  };
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function toCsv(report: ReturnType<typeof buildReport>) {
  const header = ["batch_code", "program", "institution", "students", "attendance_pct", "completion_pct", "certification_pct"];
  const lines = [header, ...report.rows.map((r) => [r.batch_code, r.program_name, r.institution_name, r.students, r.attendance_pct, r.completion_pct, r.certification_pct])];
  return "\uFEFF" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export const reportsHandlers = [
  http.get("*/api/admin/reports", async ({ request }) => {
    await delay(400);
    if (request.headers.get("Authorization") !== ADMIN_AUTH) return fail(403, "FORBIDDEN", "Only a Super Admin can do this.");
    if (mockFailing("admin-reports")) return fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");
    return HttpResponse.json({ success: true, data: buildReport(request.url) });
  }),

  http.get("*/api/admin/reports/export.csv", async ({ request }) => {
    await delay(900); // long enough to see "Preparing…"
    if (request.headers.get("Authorization") !== ADMIN_AUTH) return fail(403, "FORBIDDEN", "Only a Super Admin can do this.");
    if (mockFailing("admin-export")) return fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");
    if (mockFailing("admin-export-json")) return HttpResponse.json({ success: true, data: buildReport(request.url) });
    return new HttpResponse(toCsv(buildReport(request.url)), {
      status: 200,
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="edunet-report.csv"' },
    });
  }),
];
