import type { EntityId } from "./admin";

/**
 * ELAM-179 (frontend) / ELAM-178 (backend) — admin reports, from the older spec ELAM-31 / ELAM-84 / ELAM-85.
 * Assumed by frontend — please confirm. Every field may be missing or null: the screens show "—" for that,
 * and 0 stays 0. Percentages are shown exactly as the server sends them, never recalculated in the browser.
 */

/** Filters for GET /api/admin/reports and GET /api/admin/reports/export.csv. Empty means "all". */
export interface ReportFilters {
  program_id?: string;
  institution_id?: string;
}

/** One row of the optional per-batch breakdown. */
export interface ReportRow {
  batch_id: EntityId;
  batch_code: string;
  program_name: string;
  institution_name: string;
  students: number | null;
  attendance_pct: number | null;
  completion_pct: number | null;
  certification_pct: number | null;
}

export interface Report {
  total_programs: number | null;
  total_batches: number | null;
  total_students: number | null;
  avg_attendance_pct: number | null;
  completion_pct: number | null;
  certification_rate_pct: number | null;
  /** Optional: the breakdown table is only shown when the server sends it. */
  rows?: ReportRow[];
  /** Optional ISO time the numbers were worked out. */
  generated_at?: string;
}
