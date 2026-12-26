/**
 * Epic 3 (ELAM-3) — learning, attendance and assessments, shared by the trainer and student screens.
 * Every shape here is assumed by the frontend until the backend confirms it (see docs/API_CONTRACT.md).
 * Numbers and statuses (progress %, attendance %, eligibility, is_flagged, counts) come from the server;
 * the frontend never recalculates them.
 */
import type { BatchStatus, EntityId, MaterialType } from "./admin";
import type { BatchProjectFields } from "./projects";

export type Eligibility = "MEETS_REQUIREMENT" | "BELOW_REQUIREMENT" | "NOT_EVALUATED";
export type AttendanceStatus = "PRESENT" | "ABSENT";

/**
 * Batch as the trainer and student screens see it (a subset of the admin Batch). Epic 4: may also carry the project
 * configuration and the program's project rules (assumed; see types/projects.ts).
 */
export interface LearningBatch extends BatchProjectFields {
  id: EntityId;
  batch_code: string;
  program_id?: EntityId;
  program_name: string;
  institution_name: string;
  course_id?: EntityId;
  course_title: string;
  trainer_name?: string;
  start_date: string;
  end_date: string;
  status: BatchStatus;
  student_count?: number;
}

// ---------- Trainer dashboard (ELAM-15 / ELAM-16) ----------
export interface TrainerSummary {
  total_batches: number;
  active_batches: number;
  closed_batches: number;
  total_students: number;
}

// ---------- Attendance (ELAM-21 / ELAM-22) ----------
export interface AttendanceSession {
  id: EntityId;
  batch_id: EntityId;
  date: string;
  topic: string;
}

export interface SessionStudent {
  student_id: EntityId;
  full_name: string;
  email: string;
  status: AttendanceStatus | null;
}

export interface AttendanceSessionDetail extends AttendanceSession {
  students: SessionStudent[];
}

export interface AttendanceRecordInput {
  student_id: EntityId;
  status: AttendanceStatus;
}

// ---------- Attendance summary (ELAM-23 / ELAM-86) ----------
export interface StudentAttendanceRow {
  student_id: EntityId;
  full_name: string;
  email: string;
  present: number;
  absent: number;
  total_recorded: number;
  attendance_pct: number | null;
  eligibility: Eligibility;
  is_flagged: boolean;
}

export interface BatchAttendanceSummary {
  batch: LearningBatch;
  min_attendance_pct: number;
  total_sessions: number;
  /** Optional: shown only when the server sends it. */
  average_attendance_pct?: number | null;
  students: StudentAttendanceRow[];
}

export interface MyAttendanceSession {
  date: string;
  topic: string;
  status: AttendanceStatus | null;
}

export interface MyAttendanceSummary {
  batch: LearningBatch;
  min_attendance_pct: number;
  present: number;
  absent: number;
  total_recorded: number;
  attendance_pct: number | null;
  eligibility: Eligibility;
  sessions?: MyAttendanceSession[];
}

// ---------- Question bank (ELAM-189 / ELAM-190) ----------
export type OptionKey = "A" | "B" | "C" | "D";

export interface QuestionInput {
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_option: OptionKey;
}

export interface Question extends QuestionInput {
  id: EntityId;
  created_at?: string;
}

// ---------- Student dashboard (ELAM-17 / ELAM-18) ----------
export interface Enrollment {
  batch: LearningBatch;
  program: { id?: EntityId; name: string };
  progress_pct?: number | null;
  attendance_pct?: number | null;
  min_attendance_pct?: number | null;
  eligibility?: Eligibility | null;
}

export type CertificateStatus = "ELIGIBLE" | "NOT_ELIGIBLE" | "PENDING";
export interface CertificateInfo {
  batch_code: string;
  program_name?: string;
  status: CertificateStatus;
}

export interface StudentSummary {
  total_programs: number;
  total_batches: number;
  active_batches: number;
  closed_batches: number;
  /** Optional: missing means "not available yet". Upcoming tests now come from GET /api/student/tests (types/tests.ts). */
  certificates?: CertificateInfo[];
}

// ---------- Course learning (ELAM-19 / ELAM-20) ----------
export interface Material {
  type: MaterialType;
  url: string;
  title?: string;
}

export interface LearningModule {
  id: EntityId;
  title: string;
  sequence_order: number;
  material_type?: MaterialType | null;
  material_url?: string | null;
  materials?: Material[];
  completed: boolean;
}

export interface StudentCourse {
  batch: LearningBatch;
  course: { id: EntityId; title: string; description: string; is_published?: boolean };
  modules: LearningModule[];
  progress_pct: number;
  completed_count?: number;
  total_modules?: number;
}

export interface CompleteModuleResult {
  module_id: EntityId;
  completed: true;
  progress_pct: number;
  completed_count?: number;
  total_modules?: number;
}
