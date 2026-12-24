/**
 * Epic 3 (ELAM-3) assessments — tests, test taking, results and retakes.
 * Frontend tickets ELAM-192 (creation and scheduling), ELAM-194 (taking), ELAM-195 (results), ELAM-196 (retakes);
 * backend tickets ELAM-191, ELAM-192 and ELAM-193. Shapes not named in those tickets are assumed by the frontend —
 * please confirm (docs/API_CONTRACT.md §2.13).
 *
 * The server decides scores, pass/fail, eligibility, retake eligibility, time and grading; the frontend only shows them.
 * Nothing the student side receives contains correct answers.
 */
import type { EntityId } from "./admin";
import type { OptionKey } from "./learning";

// ---------- Trainer: tests per batch (ELAM-191 API, ELAM-192 UI) ----------
/** Display status. Sent by the server if it can; otherwise worked out for display only (see testState in api/tests.ts). */
export type TestState = "DRAFT" | "SCHEDULED" | "OPEN" | "CLOSED";

export interface TrainerTest {
  id: EntityId;
  batch_id?: EntityId;
  title: string;
  question_count: number;
  duration_minutes: number;
  opens_at: string;
  closes_at: string;
  is_published: boolean;
  /** Optional: when missing, the UI derives it from is_published and the window (assumed). */
  status?: TestState;
}

export interface TestInput {
  title: string;
  question_count: number;
  duration_minutes: number;
  /** ISO date-time with offset. */
  opens_at: string;
  closes_at: string;
}

// ---------- Student: tests and retake status (ELAM-194, ELAM-196) ----------
export type StudentTestStatus = "UPCOMING" | "OPEN" | "COMPLETED" | "CLOSED";

/** Fields the TestStatusCard reads (ELAM-286/287). All from the server; missing values show "—". */
export interface AttemptStatusInfo {
  status: StudentTestStatus;
  attempts_used?: number | null;
  max_attempts?: number | null;
  best_score_pct?: number | null;
  passed?: boolean | null;
  pass_pct?: number | null;
  /** Retake eligibility, decided by the server. Only meaningful after a first attempt. */
  can_retake?: boolean | null;
  /** Plain-language reason for can_retake (eligible or not). */
  retake_reason?: string | null;
  /** Set when an attempt is still running, so the UI can offer "Resume". */
  in_progress_attempt_id?: EntityId | null;
}

export interface StudentTest extends AttemptStatusInfo {
  id: EntityId;
  title: string;
  batch: { id: EntityId; batch_code: string; program_name?: string; course_title?: string };
  opens_at: string;
  closes_at: string;
  duration_minutes: number;
  question_count: number;
}

// ---------- Attempt (ELAM-192 backend lifecycle) ----------
export interface AttemptQuestion {
  id: EntityId;
  text: string;
  options: Record<OptionKey, string>;
}

export interface SavedAnswer {
  question_id: EntityId;
  selected_option: OptionKey;
}

export type AttemptStatus = "IN_PROGRESS" | "SUBMITTED" | "AUTO_SUBMITTED";

/** Returned by POST /api/tests/:id/start and (assumed) GET /api/test-attempts/:id. */
export interface Attempt {
  attempt_id: EntityId;
  test_id?: EntityId;
  test_title?: string;
  attempt_number: number;
  started_at: string;
  duration_minutes: number;
  deadline_at?: string;
  /** The server's clock when it answered; used to correct the countdown for a wrong device clock. */
  server_time: string;
  status?: AttemptStatus;
  questions: AttemptQuestion[];
  saved_answers?: SavedAnswer[];
}

export interface AutosaveResult {
  saved_at?: string;
}

// ---------- Results (ELAM-193 API, ELAM-195 UI) ----------
export interface AttemptResult {
  attempt_number: number;
  score_pct: number | null;
  correct: number | null;
  total: number | null;
  status: AttemptStatus | string;
  submitted_at: string | null;
}

export interface StudentTestResults extends Partial<AttemptStatusInfo> {
  test: { id: EntityId; title: string; batch_code?: string; question_count?: number };
  best_score_pct: number | null;
  passed: boolean | null;
  pass_pct: number | null;
  attempts: AttemptResult[];
  /** Optional: which attempt is the best one. When missing, the first attempt with the best score is highlighted. */
  best_attempt_number?: number | null;
}

export interface TrainerResultRow {
  student_id: EntityId;
  full_name: string;
  email: string;
  attempts_used: number;
  best_score_pct: number | null;
  /** null = not attempted. */
  passed: boolean | null;
  last_attempt_at: string | null;
}

export interface TrainerTestResults {
  test: { id: EntityId; title: string; batch_id?: EntityId; batch_code?: string; question_count?: number; status?: TestState };
  pass_pct: number | null;
  students: TrainerResultRow[];
  /** Optional server counts. When missing, the badges are counted for display only. */
  summary?: { passed: number; failed: number; not_attempted: number };
}
