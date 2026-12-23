/**
 * Mock-only state shared by the auth mock (handlers.ts) and the admin mock (adminHandlers.ts).
 * When a Super Admin deactivates one of the demo login accounts in the user directory, its email
 * is added here and the login mock answers AUTH_ACCOUNT_INACTIVE. Resets on page reload.
 */
export const deactivatedEmails = new Set<string>();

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
