/**
 * Epic 4 (ELAM-4) — capstone project shapes: batch project configuration (ELAM-25 / API ELAM-24), team and solo
 * participation (ELAM-27 / API ELAM-26), submissions (ELAM-333 / API ELAM-87) and trainer review (ELAM-351 / API ELAM-342).
 * Every shape is assumed by the frontend until the backend confirms it (see docs/API_CONTRACT.md §2.14).
 * The server decides eligibility, permissions, deadlines and review status; the frontend only shows them.
 */
import type { EntityId } from "./admin";

export type ProjectMode = "SOLO" | "TEAM" | "BOTH";

/** Program rules the project follows. Set by the program (Super Admin); read-only on every Epic 4 screen. */
export interface ProjectRules {
  project_mode: ProjectMode;
  /** Includes the leader. Null when the mode is SOLO. */
  max_team_size: number | null;
  project_required: boolean;
}

/** Project fields carried by the batch (assumed on GET /trainer/batches and GET /student/enrollments). */
export interface BatchProjectFields {
  project_title?: string | null;
  project_brief?: string | null;
  /** ISO date-time. */
  project_deadline?: string | null;
  project_rules?: ProjectRules | null;
  /**
   * Trainer permission for Solo inside a BOTH program (assumed, API_CONTRACT §2.16). Default false.
   * Only meaningful when the program's mode is BOTH; SOLO and TEAM programs ignore it.
   */
  allow_solo?: boolean | null;
  /** Students already registered Solo in this batch (trainer view only, assumed). */
  solo_participant_count?: number | null;
}

/** Body of PATCH /api/batches/:id/project-config (ELAM-295). `allow_solo` is sent only when the program mode is BOTH. */
export interface ProjectConfigInput {
  project_title: string;
  project_brief: string;
  project_deadline: string;
  allow_solo?: boolean;
}

// ---------- Participation (ELAM-27) ----------
export type TeamRole = "LEADER" | "MEMBER";

export interface TeamMember {
  student_id: EntityId;
  full_name: string;
  email: string;
  role: TeamRole;
}

export interface Team {
  id: EntityId;
  team_code: string;
  leader_id: EntityId;
  members: TeamMember[];
}

/**
 * What the student may choose, as the backend decides it (assumed, API_CONTRACT §2.16):
 * solo_allowed = mode == SOLO || (mode == BOTH && allow_solo). The frontend never works this out itself
 * unless the flags are missing — see getParticipationOptions() in api/projects.ts.
 */
export interface ParticipationInfo {
  project_mode?: ProjectMode | null;
  allow_solo?: boolean | null;
  solo_allowed?: boolean | null;
  team_allowed?: boolean | null;
}

/** GET /api/batches/:id/my-team (assumed). mode null = not registered yet. */
export interface MyTeam extends ParticipationInfo {
  mode: "TEAM" | "SOLO" | null;
  team?: Team | null;
}

/** GET /api/batches/:id/available-students: batchmates not yet in a team or solo. */
export interface AvailableStudent {
  student_id: EntityId;
  full_name: string;
  email: string;
  year?: number | null;
  branch?: string | null;
}

// ---------- Submissions (ELAM-333 / ELAM-351) ----------
export type ReviewStatus = "SUBMITTED" | "UNDER_REVIEW" | "NEEDS_CHANGES" | "APPROVED";

export interface SubmissionVersion {
  id: EntityId;
  version: number;
  file_name?: string | null;
  file_url?: string | null;
  repo_url?: string | null;
  submitted_at: string;
  /** Who uploaded it (a name, or an object with a name). */
  submitted_by?: string | { student_id?: EntityId; full_name: string } | null;
  status: ReviewStatus;
  feedback?: string | null;
  score?: number | null;
  reviewed_at?: string | null;
}

/** GET /api/batches/:id/my-submission (ELAM-340, assumed shape). */
export interface MySubmission {
  mode: "TEAM" | "SOLO" | null;
  team_code?: string | null;
  submission: SubmissionVersion | null;
  /** Earlier versions (newest first when shown). */
  history?: SubmissionVersion[];
  deadline?: string | null;
  /** When sent, these decide which buttons show (the backend has the final say). */
  can_submit?: boolean | null;
  can_resubmit?: boolean | null;
  reason?: string | null;
}

/** Trainer list row: the latest submission per team or solo student (assumed). */
export interface SubmissionListItem {
  id: EntityId;
  kind: "TEAM" | "SOLO";
  team_code?: string | null;
  leader_name?: string | null;
  student_name?: string | null;
  version: number;
  submitted_at: string;
  status: ReviewStatus;
  score?: number | null;
}

/** GET /api/project-submissions/:id (assumed). */
export interface SubmissionDetail extends SubmissionVersion {
  batch_id?: EntityId;
  kind: "TEAM" | "SOLO";
  team_code?: string | null;
  leader?: { student_id: EntityId; full_name: string; email?: string } | null;
  members?: TeamMember[];
  student?: { student_id: EntityId; full_name: string; email?: string } | null;
  history?: SubmissionVersion[];
  /** Server limits for the score, when sent. Default 0–100. */
  score_min?: number | null;
  score_max?: number | null;
}

/** Body of POST /api/project-submissions/:id/review (assumed). */
export interface ReviewInput {
  score: number;
  feedback: string;
  status: "APPROVED" | "NEEDS_CHANGES";
  /** The version the trainer reviewed; lets the server reject a stale review (NOT_LATEST_VERSION). Assumed. */
  version?: number;
}
