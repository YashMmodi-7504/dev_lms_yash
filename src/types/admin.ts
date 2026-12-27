/**
 * Epic 2 (ELAM-2) — Super Admin & Onboarding data shapes.
 * Field names follow ELAM-6 (lifecycle) and the API tickets ELAM-90 / 9 / 11 / 13.
 */

/** Backend ids: numbers today, but nothing here depends on that. */
export type EntityId = number | string;

export type LifecycleStatus = "ACTIVE" | "ARCHIVED";

/** ELAM-6 lifecycle fields. Set by the server only; forms never send them. */
export interface Lifecycle {
  status: LifecycleStatus;
  archived_at: string | null;
  archived_by: string | null;
}

type EligibilityGender = "ANY" | "FEMALE" | "MALE";
type ProjectMode = "SOLO" | "TEAM" | "BOTH";

export interface Program extends Lifecycle {
  id: EntityId;
  name: string;
  sponsor: string;
  eligibility_years: number[];
  eligibility_branches: string[];
  eligibility_gender: EligibilityGender;
  min_attendance_pct: number;
  pass_pct: number;
  /** Default 1. */
  max_retakes: number;
  project_mode: ProjectMode;
  /** Null when project_mode is SOLO. */
  max_team_size: number | null;
  project_required: boolean;
  cert_template_id: string;
  /** Not listed in ELAM-6 — kept from the blueprint until the backend confirms it exists. */
  trainer_messaging_enabled: boolean;
  batch_count?: number;
  /** Assumed (ELAM-139 Browse by Program): shown only when the server sends it. */
  institution_count?: number;
}
export type ProgramInput = Omit<Program, "id" | "batch_count" | "institution_count" | keyof Lifecycle>;

export interface Institution extends Lifecycle {
  id: EntityId;
  name: string;
  code: string;
  state: string;
  district: string;
  contact_person: string;
  contact_phone: string;
  contact_email: string;
  batch_count?: number;
}
export type InstitutionInput = Omit<Institution, "id" | "batch_count" | keyof Lifecycle>;

export type MaterialType = "PDF" | "VIDEO_LINK";

export interface Course {
  id: EntityId;
  title: string;
  description: string;
  is_published: boolean;
  module_count: number;
}
export type CourseInput = Pick<Course, "title" | "description">;

export interface CourseModule {
  id: EntityId;
  title: string;
  sequence_order: number;
  material_type: MaterialType;
  material_url: string;
  file_name?: string;
  file_size?: number;
}

export interface CourseDetail extends Course {
  modules: CourseModule[];
}

/** Sent as multipart: `file` for PDF modules, `material_url` for video links. On edit, `file` only when replacing. */
export interface ModuleInput {
  title: string;
  material_type: MaterialType;
  file?: File;
  material_url?: string;
}

/**
 * The server's batch status. "ENDED" is not sent today (API_CONTRACT question): if the backend adds it, it is shown as
 * "Ended — ready to close" instead of the browser's date hint, and the batch is otherwise treated like ACTIVE.
 */
export type BatchStatus = "ACTIVE" | "CLOSED" | "ENDED";

export interface Batch {
  id: EntityId;
  batch_code: string;
  program_id: EntityId;
  program_name: string;
  institution_id: EntityId;
  institution_name: string;
  course_id: EntityId;
  course_title: string;
  trainer_id: EntityId;
  trainer_name: string;
  start_date: string;
  end_date: string;
  status: BatchStatus;
  student_count: number;
  /** Epic 5 (ELAM-29, assumed): whether the server allows closing this batch now. Missing = not sent (treated as allowed for an active batch). */
  can_close?: boolean;
  /** Epic 5 (assumed): why it can't be closed, in plain words, when can_close is false. */
  close_blocked_reason?: string | null;
  /** Epic 5 (assumed): when the batch was closed (ISO). */
  closed_at?: string | null;
  /** Assumed (BATCH_CLOSED rule): whether the batch may be edited / deleted. Missing → worked out from status (CLOSED → no). */
  can_edit?: boolean;
  can_delete?: boolean;
}
export type BatchInput = Pick<Batch, "program_id" | "institution_id" | "course_id" | "trainer_id" | "start_date" | "end_date">;

/** Trainer list for the batch form (assumed: GET /api/users?role=TRAINER). */
export interface Trainer {
  id: EntityId;
  full_name: string;
  email: string;
  is_active: boolean;
}
