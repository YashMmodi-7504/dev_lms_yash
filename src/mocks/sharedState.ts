/**
 * Mock-only state shared by the auth mock (handlers.ts) and the admin mock (adminHandlers.ts).
 * When a Super Admin deactivates one of the demo login accounts in the user directory, its email
 * is added here and the login mock answers AUTH_ACCOUNT_INACTIVE. Resets on page reload.
 */
export const deactivatedEmails = new Set<string>();
