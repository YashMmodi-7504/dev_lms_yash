import type { EntityId } from "./admin";

/**
 * Epic 5 (ELAM-5) — certification. Every shape here is assumed by the frontend until the backend confirms it
 * (see docs/API_CONTRACT.md §2.15 and questions 85–93). Eligibility and certificate validity are always decided by
 * the server: the screens only show what it sends.
 */

// ---------- ELAM-29 batch closure & eligibility (Super Admin) ----------
export type EligibilityRunStatus = "PENDING" | "COMPLETED";
export type StudentEligibility = "ELIGIBLE" | "NOT_ELIGIBLE";

/** Known reason codes; any other code is still shown, with the server's message. */
export type IneligibilityCode = "ATTENDANCE_BELOW_MIN" | "ASSESSMENT_BELOW_MIN" | "COURSE_INCOMPLETE" | "PROJECT_NOT_APPROVED" | (string & {});

export interface IneligibilityReason {
  code: IneligibilityCode;
  /** Shown exactly as sent. */
  message: string;
  /** Optional numbers, only used for a small "62% / 75%" chip. */
  required?: number | null;
  actual?: number | null;
}

export interface CloseBatchResult {
  batch: { id: EntityId; status: "CLOSED"; closedAt: string };
  eligibility: { status: EligibilityRunStatus };
}

export interface EligibilityStudent {
  studentId: EntityId;
  name: string;
  email: string;
  status: StudentEligibility;
  reasons: IneligibilityReason[];
}

export interface EligibilityResults {
  status: EligibilityRunStatus;
  summary: { evaluated: number; eligible: number; notEligible: number };
  students: EligibilityStudent[];
}

// ---------- ELAM-31 student certificates ----------
export type CertificateStatus = "NOT_ELIGIBLE" | "ELIGIBLE" | "ISSUED" | "REVOKED";

/** Carried by each item of GET /api/student/enrollments. `null` (or missing) means the batch isn't closed yet. */
export interface BatchCertificate {
  status: CertificateStatus | null;
  certificateUid?: string | null;
  issuedAt?: string | null;
  reasons?: { code: string; message: string }[] | null;
}

// ---------- ELAM-402 public verification ----------
export type VerifyStatus = "VALID" | "NOT_FOUND" | (string & {});

export interface VerifyResult {
  status: VerifyStatus;
  /** Only present (and only shown) when status is VALID. */
  certificate?: { studentName: string; programName: string; issuedAt: string } | null;
}
