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
} as const;

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];

export const isDuplicateAttendance = (code?: string) =>
  code === ErrorCode.DUPLICATE_ATTENDANCE_DATE || code === ErrorCode.DUPLICATE_SESSION;

export const isInsufficientQuestions = (code?: string) =>
  code === ErrorCode.INSUFFICIENT_BANK_QUESTIONS || code === ErrorCode.INSUFFICIENT_QUESTIONS;
