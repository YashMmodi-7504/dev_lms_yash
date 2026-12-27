import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, ApiError } from "./client";
import { getFile } from "@/lib/download";
import type { Report, ReportFilters, ReportRow } from "@/types/reports";

/**
 * ELAM-179 — admin dashboard and reports (backend: ELAM-178, older spec ELAM-85).
 * Assumed by frontend — please confirm:
 *   GET /api/admin/reports?program_id=&institution_id=      → Report (wrapped in { success, data })
 *   GET /api/admin/reports/export.csv?program_id=&institution_id= → text/csv file (not wrapped)
 */

export const reportKeys = {
  all: ["admin-reports"] as const,
  report: (f: ReportFilters) => ["admin-reports", f.program_id ?? "", f.institution_id ?? ""] as const,
};

/** Drops empty filters so "all" is sent as no parameter at all. */
export const reportParams = (f: ReportFilters) =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== "")) as Record<string, string>;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));

/** Accepts missing or odd fields: anything that isn't a number becomes null (shown as "—"). */
export function toReport(body: unknown): Report {
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const rows = Array.isArray(o.rows)
    ? o.rows.map((r): ReportRow => {
        const x = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
        return {
          batch_id: (x.batch_id as ReportRow["batch_id"]) ?? str(x.batch_code),
          batch_code: str(x.batch_code),
          program_name: str(x.program_name),
          institution_name: str(x.institution_name),
          students: num(x.students),
          attendance_pct: num(x.attendance_pct),
          completion_pct: num(x.completion_pct),
          certification_pct: num(x.certification_pct),
        };
      })
    : undefined;
  return {
    total_programs: num(o.total_programs),
    total_batches: num(o.total_batches),
    total_students: num(o.total_students),
    avg_attendance_pct: num(o.avg_attendance_pct),
    completion_pct: num(o.completion_pct),
    certification_rate_pct: num(o.certification_rate_pct),
    rows,
    generated_at: typeof o.generated_at === "string" ? o.generated_at : undefined,
  };
}

export const useReport = (f: ReportFilters) =>
  useQuery({
    queryKey: reportKeys.report(f),
    queryFn: async () => toReport(await api.get<unknown>("/admin/reports", reportParams(f))),
    placeholderData: keepPreviousData,
  });

/** Code used when the export answered with something that isn't a CSV file (e.g. a JSON body). */
export const EXPORT_NOT_CSV = "EXPORT_NOT_CSV";

/**
 * Downloads the CSV as a raw file through the API client (getFile: sends the token, skips the { success, data } unwrap,
 * reads JSON error bodies). The file name comes from Content-Disposition when the server sends a readable one (null
 * otherwise). A JSON body instead of CSV is refused with a clear error, even when the status is 200.
 * Epic 5 (ELAM-439) moved this onto the shared getFile helper.
 */
export async function exportReportCsv(f: ReportFilters): Promise<{ blob: Blob; filename: string | null }> {
  const { blob, filename, contentType } = await getFile("/admin/reports/export.csv", reportParams(f));
  const type = contentType.toLowerCase();
  const head = blob instanceof Blob ? (await blob.slice(0, 64).text()).replace(/^\uFEFF/, "").trimStart() : "";
  if (!(blob instanceof Blob) || type.includes("json") || head.startsWith("{") || head.startsWith("[")) {
    throw new ApiError(200, EXPORT_NOT_CSV, "The server didn't send a CSV file. Please try again; if it keeps happening, contact support.");
  }
  return { blob, filename };
}

/** Fallback download name: edunet-report-<yyyy-mm-dd>[-<program>][-<institution>].csv */
export const fallbackReportName = (day: string, program?: string, institution?: string) =>
  ["edunet-report", day, program ? slugify(program) : "", institution ? slugify(institution) : ""].filter(Boolean).join("-") + ".csv";

/** A report percentage exactly as the server sent it (the mock already rounds to 1 decimal); missing → "—". */
export const reportPct = (v: number | null | undefined) => (typeof v === "number" ? `${v}%` : "—");

/** Lower-case, hyphens only, for file names: "Skills4Future — Foundation Course" → "skills4future-foundation-course". */
export const slugify = (s: string) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "all";
