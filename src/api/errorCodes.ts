/**
 * Machine-readable error codes from the blueprint (§3 tables and §4).
 * The two sections spell some codes differently; both spellings are kept
 * until the backend dev confirms which one the API actually returns.
 */
export const ErrorCode = {
  // Auth
  AUTH_ACCOUNT_LOCKED: "AUTH_ACCOUNT_LOCKED", // 423, 5 failed attempts
  AUTH_INVALID_CREDENTIALS: "AUTH_INVALID_CREDENTIALS", // assumed name — confirm
  AUTH_ACCOUNT_INACTIVE: "AUTH_ACCOUNT_INACTIVE", // assumed name — confirm (is_active=false)
  FORCE_PASSWORD_CHANGE: "FORCE_PASSWORD_CHANGE", // 403 on every endpoint until changed
  AUTH_ROLE_MISMATCH: "AUTH_ROLE_MISMATCH", // assumed name — confirm (ELAM-100: picked role ≠ account role)
  RESET_TOKEN_INVALID: "RESET_TOKEN_INVALID", // assumed name — confirm (ELAM-103)
  RESET_TOKEN_EXPIRED: "RESET_TOKEN_EXPIRED", // assumed name — confirm (ELAM-103)
  // Attendance
  DUPLICATE_ATTENDANCE_DATE: "DUPLICATE_ATTENDANCE_DATE", // §4
  DUPLICATE_SESSION: "DUPLICATE_SESSION", // §3 F11
  ATTENDANCE_THRESHOLD_NOT_MET: "ATTENDANCE_THRESHOLD_NOT_MET",
  // Tests
  INSUFFICIENT_BANK_QUESTIONS: "INSUFFICIENT_BANK_QUESTIONS", // §4
  INSUFFICIENT_QUESTIONS: "INSUFFICIENT_QUESTIONS", // §3 F14
  TEST_WINDOW_CLOSED: "TEST_WINDOW_CLOSED",
  // Projects
  TEAM_CONSTRAINT_VIOLATION: "TEAM_CONSTRAINT_VIOLATION",
  PROJECT_DEADLINE_PASSED: "PROJECT_DEADLINE_PASSED",
  // Lifecycle — ELAM-6 (programs, institutions)
  ENTITY_HAS_ACTIVE_BATCHES: "ENTITY_HAS_ACTIVE_BATCHES", // 409, delete/archive blocked
  ENTITY_HAS_CLOSED_BATCHES_ARCHIVE_ONLY: "ENTITY_HAS_CLOSED_BATCHES_ARCHIVE_ONLY", // 409, delete blocked → archive instead
  ENTITY_ARCHIVED_FOR_NEW_BATCH: "ENTITY_ARCHIVED_FOR_NEW_BATCH", // 409, archived program/institution picked for a batch
  CERTIFICATE_GENERATION_IN_PROGRESS: "CERTIFICATE_GENERATION_IN_PROGRESS", // assumed name — confirm
  INSTITUTION_CODE_ARCHIVED: "INSTITUTION_CODE_ARCHIVED", // assumed name — confirm (409 + details.institution_id)
  ENTITY_ARCHIVED: "ENTITY_ARCHIVED", // assumed name — confirm (PUT on an archived record)
  ENTITY_HAS_LINKED_RECORDS: "ENTITY_HAS_LINKED_RECORDS", // assumed name — confirm (linked announcements / pending admin requests)
  // Courses — ELAM-11
  COURSE_IN_USE: "COURSE_IN_USE", // assumed name — confirm
  MODULE_HAS_PROGRESS: "MODULE_HAS_PROGRESS", // assumed name — confirm
  // Batches — ELAM-13
  BATCH_HAS_RECORDS: "BATCH_HAS_RECORDS", // assumed name — confirm
  // Student CSV import — ELAM-136
  CSV_MISSING_COLUMNS: "CSV_MISSING_COLUMNS", // 400, assumed name — confirm (details.missing)
  CSV_EMPTY: "CSV_EMPTY", // 400, empty file or header only — assumed name
  BATCH_CLOSED: "BATCH_CLOSED", // 409, any change to a closed batch (import, edit, delete, attendance, tests, reviews) — assumed name
  // Users — ELAM-138
  USER_EMAIL_EXISTS: "USER_EMAIL_EXISTS", // 409, assumed name — confirm
  USER_PHONE_EXISTS: "USER_PHONE_EXISTS", // 409, assumed name — confirm
  USER_INACTIVE: "USER_INACTIVE", // 409, resend invite to an inactive user — assumed name
  CANNOT_DEACTIVATE_SELF: "CANNOT_DEACTIVATE_SELF", // 403, assumed name
  // Epic 3 — trainer and student batch pages
  BATCH_ACCESS_DENIED: "BATCH_ACCESS_DENIED", // 403, not the trainer's batch / student not enrolled — assumed name
  COURSE_NOT_PUBLISHED: "COURSE_NOT_PUBLISHED", // 409, batch course is a draft — assumed name
  SESSION_NOT_FOUND: "SESSION_NOT_FOUND", // 404 — assumed name
} as const;

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];

export const isDuplicateAttendance = (code?: string) =>
  code === ErrorCode.DUPLICATE_ATTENDANCE_DATE || code === ErrorCode.DUPLICATE_SESSION;

export const isInsufficientQuestions = (code?: string) =>
  code === ErrorCode.INSUFFICIENT_BANK_QUESTIONS || code === ErrorCode.INSUFFICIENT_QUESTIONS;
