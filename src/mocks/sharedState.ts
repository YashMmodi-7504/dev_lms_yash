/**
 * Mock-only state shared by the mock handlers. Frontend testing only — not backend code.
 *
 * Batch status: every handler (admin, trainer, student, tests, projects, certificates, reports) reads the SAME seed batch
 * objects (`seed.batches` in adminHandlers.ts), so a status change is seen everywhere at once. Closing a batch is also
 * recorded below in sessionStorage, so the closure, its date and its eligibility check survive a page reload and logging
 * out and in as another role in the same tab — as a real server would. To start over:
 * sessionStorage.removeItem("edunet.mock.batches.v1") and reload.
 *
 * Demo logins: the auth mock (handlers.ts) and the admin mock (adminHandlers.ts) share `deactivatedEmails`.
 * When a Super Admin deactivates one of the demo login accounts in the user directory, its email
 * is added here and the login mock answers AUTH_ACCOUNT_INACTIVE. Resets on page reload.
 */
export const deactivatedEmails = new Set<string>();

/**
 * Epic 5: set by certificatesHandlers.ts at start-up, read by learningHandlers.ts. Kept here so the learning mock
 * doesn't import the certificates mock (which imports it), avoiding an import cycle.
 */
export const certificateHooks: {
  /** The `certificate` field for one student's enrollment in a batch (null until the batch is closed). */
  forEnrollment: ((batchId: unknown, studentId: number) => unknown) | null;
  /** Course progress recorded when a past batch was closed, if any (shown instead of live progress). */
  closedProgress: ((batchId: unknown, studentId: number) => number | undefined) | null;
} = { forEnrollment: null, closedProgress: null };

/**
 * True when `name` is in localStorage.mockFail (a comma-separated list of test switches).
 * Read on every request, so a test can turn a switch on or off without reloading.
 */
export function mockFailing(name: string) {
  try {
    return (localStorage.getItem("mockFail") ?? "").split(",").map((x) => x.trim()).includes(name);
  } catch {
    return false;
  }
}

/** A batch closed in this tab: when, and when its eligibility check finishes (ms since epoch). */
export interface BatchClosure { closed_at: string; check_completes_at: number }

const CLOSURES_KEY = "edunet.mock.batches.v1";
function readClosures(): Record<string, BatchClosure> {
  try {
    const raw = sessionStorage.getItem(CLOSURES_KEY);
    const data = raw ? (JSON.parse(raw) as unknown) : null;
    return data && typeof data === "object" ? (data as Record<string, BatchClosure>) : {};
  } catch {
    return {};
  }
}

/** Batches closed through POST /api/admin/batches/:id/close, kept across reloads (sessionStorage). */
export const batchClosures = {
  all: (): Record<string, BatchClosure> => readClosures(),
  get: (batchId: unknown): BatchClosure | undefined => readClosures()[String(batchId)],
  record(batchId: unknown, closure: BatchClosure) {
    try {
      sessionStorage.setItem(CLOSURES_KEY, JSON.stringify({ ...readClosures(), [String(batchId)]: closure }));
    } catch { /* storage blocked: the closure lasts until a reload */ }
  },
};
