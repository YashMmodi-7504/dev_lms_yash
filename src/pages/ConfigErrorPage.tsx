/** Shown instead of the app when it was built without a backend address and without mocks (see src/config/env.ts). */
export function ConfigErrorPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center" data-testid="config-error">
      <h1 className="text-2xl font-semibold">API URL not configured</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        This site was built without a backend address. Set <code className="rounded bg-muted px-1">VITE_API_BASE_URL</code> (or
        {" "}<code className="rounded bg-muted px-1">VITE_USE_MOCKS=true</code> for demo mode) and deploy again.
      </p>
    </main>
  );
}
