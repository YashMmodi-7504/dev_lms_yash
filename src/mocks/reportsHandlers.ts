import { delay, http, HttpResponse } from "msw";
import { seed, type SeedBatch } from "./adminHandlers";
import { batchAttendancePcts } from "./learningHandlers";
import { mockFailing } from "./sharedState";
import { batchCertification } from "./certificatesHandlers";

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
 * Epic 5 — completion and certification come from the certificates mock (certificatesHandlers.ts), so they agree with
 * the eligibility panel and the student certificates:
 * - completion_pct: students whose course is complete (the same rule as COURSE_INCOMPLETE) ÷ enrolled students.
 * - certification_pct (per batch): issued certificates ÷ evaluated students, for closed batches whose eligibility check
 *   has finished; null ("—") for active batches. certification_rate_pct: the same over every such batch in scope
 *   (null when there is none). Revoked and still-generating certificates don't count as issued.
 * The real definitions are a question for the backend (ELAM-178 / ELAM-431).
 *
 * Test switches — localStorage.mockFail (comma-separated), read on every request:
 *   admin-reports       → GET /api/admin/reports returns 500
 *   admin-export        → the CSV export returns 500
 *   admin-export-json   → the CSV export returns 200 with a JSON body (the page must refuse it)
 *   admin-export-no-filename → the CSV export has no Content-Disposition (the page falls back to its own name)
 *   admin-recent-batches → GET /api/batches returns 500 (in adminHandlers.ts)
 */

const ADMIN_AUTH = "Bearer mock-token-1";
const same = (a: unknown, b: unknown) => String(a) === String(b);
const round1 = (n: number) => Math.round(n * 10) / 10;
const fail = (status: number, error_code: string, message: string) => HttpResponse.json({ success: false, error_code, message }, { status });

function batchRow(b: SeedBatch) {
  const students = seed.enrolledIn(b.id).size;
  const pcts = batchAttendancePcts(b).filter((p): p is number => p !== null);
  const c = batchCertification(b);
  const completed = c.completed;
  return {
    batch_id: b.id,
    batch_code: b.batch_code,
    program_name: seed.programs.find((p) => same(p.id, b.program_id))?.name ?? "—",
    institution_name: seed.institutions.find((i) => same(i.id, b.institution_id))?.name ?? "—",
    students,
    attendance_pct: pcts.length ? round1(pcts.reduce((a, z) => a + z, 0) / pcts.length) : null,
    completion_pct: students ? round1((completed / students) * 100) : null,
    certification_pct: c.closed && c.evaluated ? round1((c.issued / c.evaluated) * 100) : null,
    // Internal sums for the totals; stripped before sending.
    _pcts: pcts,
    _completed: completed,
    _issued: c.issued,
    _evaluated: c.evaluated,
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

  const evaluated = full.reduce((a, r) => a + r._evaluated, 0);
  const rows = full
    .map(({ _pcts, _completed, _issued, _evaluated, ...r }) => r)
    .sort((a, b) => a.batch_code.localeCompare(b.batch_code));
  return {
    total_programs,
    total_batches: list.length,
    total_students: distinct.size,
    avg_attendance_pct: allPcts.length ? round1(allPcts.reduce((a, z) => a + z, 0) / allPcts.length) : null,
    completion_pct: enrolments ? round1((full.reduce((a, r) => a + r._completed, 0) / enrolments) * 100) : null,
    certification_rate_pct: evaluated ? round1((full.reduce((a, r) => a + r._issued, 0) / evaluated) * 100) : null,
    rows,
    generated_at: new Date().toISOString(),
  };
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Epic 5 (ELAM-439): the CSV starts with the six metrics (header row + one row, the same numbers as GET /api/admin/reports
 * for the same filters), then a blank line, then the per-batch rows.
 */
function toCsv(report: ReturnType<typeof buildReport>, scope: { program: string; institution: string }) {
  const metrics: (string | number | null)[][] = [
    ["program", "institution", "total_programs", "total_batches", "total_students", "avg_attendance_pct", "completion_pct", "certification_rate_pct"],
    [scope.program, scope.institution, report.total_programs, report.total_batches, report.total_students, report.avg_attendance_pct, report.completion_pct, report.certification_rate_pct],
  ];
  const header = ["batch_code", "program", "institution", "students", "attendance_pct", "completion_pct", "certification_pct"];
  const lines = [...metrics, [], header, ...report.rows.map((r) => [r.batch_code, r.program_name, r.institution_name, r.students, r.attendance_pct, r.completion_pct, r.certification_pct])];
  return "\uFEFF" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const slug = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

/** Scope names and the download name: edunet-report-<yyyy-mm-dd>[-<program>][-<institution>].csv */
function exportMeta(url: string) {
  const sp = new URL(url).searchParams;
  const program = seed.programs.find((p) => same(p.id, sp.get("program_id")));
  const institution = seed.institutions.find((i) => same(i.id, sp.get("institution_id")));
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, "0");
  const day = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const filename = ["edunet-report", day, program ? slug(program.name) : "", institution ? slug(institution.code) : ""].filter(Boolean).join("-") + ".csv";
  return { filename, scope: { program: program?.name ?? "All programs", institution: institution?.name ?? "All institutions" } };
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
    const meta = exportMeta(request.url);
    const headers: Record<string, string> = { "Content-Type": "text/csv; charset=utf-8", "Access-Control-Expose-Headers": "Content-Disposition" };
    // admin-export-no-filename: no Content-Disposition, so the page uses its own fallback name.
    if (!mockFailing("admin-export-no-filename")) headers["Content-Disposition"] = `attachment; filename="${meta.filename}"`;
    return new HttpResponse(toCsv(buildReport(request.url), meta.scope), { status: 200, headers });
  }),
];
