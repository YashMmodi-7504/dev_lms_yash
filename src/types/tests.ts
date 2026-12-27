/**
 * Epic 3 (ELAM-3) assessments — tests, test taking, results and retakes.
 * Frontend tickets ELAM-192 (creation and scheduling), ELAM-194 (taking), ELAM-195 (results), ELAM-196 (retakes);
 * backend tickets ELAM-191, ELAM-192 and ELAM-193. Shapes not named in those tickets are assumed by the frontend —
 * please confirm (docs/API_CONTRACT.md §2.13).
 *
 * The server decides scores, pass/fail, eligibility, retake eligibility, time and grading; the frontend only shows them.
 * Nothing the student side receives contains correct answers.
 */
import type { BatchStatus, EntityId } from "./admin";
import type { OptionKey } from "./learning";

// ---------- Trainer: tests per batch (ELAM-191 API, ELAM-192 UI) ----------
/**
 * A test's status, always worked out by the server from its open and close times (ELAM-192, subtasks 311–317).
 * There is no draft or manual publishing: a created test is published straight away.
 */
export type TestState = "SCHEDULED" | "OPEN" | "CLOSED";

export interface TrainerTest {
  id: EntityId;
  batch_id?: EntityId;
  title: string;
  question_count: number;
  /** Optional (assumed): shown only when the server sends it. */
  total_marks?: number | null;
  duration_minutes: number;
  open_at: string;
  close_at: string;
  /** From the server. Never worked out in the browser; a missing value shows "—". */
  status?: TestState | null;
}

/** Body of POST /api/batches/:id/tests. Both question_count and question_ids are sent until the backend confirms which it uses. */
export interface TestInput {
  title: string;
  duration_minutes: number;
  /** ISO date-time with offset. */
  open_at: string;
  close_at: string;
  question_count: number;
  question_ids: EntityId[];
  /** Assumed: sent only when filled in. */
  total_marks?: number;
}

// ---------- Student: tests and retake status (ELAM-194, ELAM-196) ----------
/** Student-facing label (ELAM-275), mapped in the browser from the server's test status and the student's attempt status. */
export type StudentTestStatus = "UPCOMING" | "AVAILABLE" | "ONGOING" | "COMPLETED" | "CLOSED";
/** The student's own attempt state, as the server sends it: an attempt running, at least one submitted, or none. */
export type StudentAttemptState = "IN_PROGRESS" | "SUBMITTED" | null;

/** Fields the TestStatusCard reads (ELAM-286/287). All from the server; missing values show "—". */
export interface AttemptStatusInfo {
  /** The test's own status from the server. */
  test_status: TestState;
  /** The student's attempt state from the server (IN_PROGRESS wins over SUBMITTED). */
  attempt_status?: StudentAttemptState;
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
  /** status (assumed field): CLOSED when the batch has been closed — its tests can no longer be taken. */
  batch: { id: EntityId; batch_code: string; program_name?: string; course_title?: string; status?: BatchStatus };
  opens_at: string;
  closes_at: string;
  duration_minutes: number;
  question_count: number;
  /** Optional (ELAM-275): shown only when the server sends it. */
  total_marks?: number | null;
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
  test: { id: EntityId; title: string; batch_code?: string; question_count?: number; total_marks?: number | null };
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
