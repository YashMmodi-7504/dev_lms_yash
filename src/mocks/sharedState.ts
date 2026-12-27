/**
 * Mock-only state shared by the auth mock (handlers.ts) and the admin mock (adminHandlers.ts).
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
