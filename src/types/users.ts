/**
 * User directory (ELAM-139 / backend ELAM-138) and student CSV import (ELAM-137 / backend ELAM-136).
 * Shapes are assumed by the frontend until the backend confirms them.
 * `User` never carries sensitive fields: no password, password hash, temporary password or failed-attempt count.
 */
import type { Batch, EntityId } from "./admin";
import type { Role } from "./auth";

export type EmailStatus = "PENDING" | "SENT" | "FAILED";
export type Gender = "FEMALE" | "MALE" | "OTHER";

export interface User {
  id: EntityId;
  full_name: string;
  email: string;
  phone: string;
  role: Role;
  is_active: boolean;
  is_locked: boolean;
  is_first_login: boolean;
  /** Null when no invite has been sent yet. */
  email_status: EmailStatus | null;
  /** Students only. */
  year?: number | null;
  branch?: string | null;
  gender?: Gender | null;
  created_at?: string | null;
}

/** Body of POST /api/users and PUT /api/users/:id. Student fields are sent only when role is STUDENT. */
export interface UserInput {
  full_name: string;
  email: string;
  phone: string;
  role: Role;
  year?: number;
  branch?: string;
  gender?: Gender;
}

/** Query string of GET /api/users. Empty values are left out. `email_status=NONE` means "not sent yet" (assumed). */
export interface UserListQuery {
  q?: string;
  role?: Role;
  is_active?: "true" | "false";
  is_locked?: "true" | "false";
  email_status?: EmailStatus | "NONE";
  page: number;
  limit: number;
}

export interface UserListPage {
  items: User[];
  total: number;
  page: number;
  limit: number;
}

export type ImportRowStatus = "IMPORTED" | "REJECTED" | "DUPLICATE";

export interface ImportRow {
  row: number;
  email: string;
  full_name?: string;
  status: ImportRowStatus;
  errors: string[];
}

/** POST /api/batches/:id/import-students, after the frontend has checked and normalised the shape. */
export interface ImportResult {
  total_rows: number;
  imported: number;
  rejected: number;
  /** Only when the server sends it. */
  duplicates?: number;
  rows: ImportRow[];
  /** True when the server listed every row (`rows`), false for the older `errors`-only shape. */
  hasAllRows: boolean;
  error_csv_url?: string;
}

/**
 * ELAM-139 Browse by Program roster. Assumed: GET /api/batches/:id/roster → { batch, trainers, students }.
 * The server leaves Super Admins out; a student in several batches is listed in each roster.
 */
export interface BatchRoster {
  batch: Batch;
  trainers: User[];
  students: User[];
}
