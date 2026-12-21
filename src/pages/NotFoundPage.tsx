import { ErrorPageBack, ErrorPageHomeButton } from "./ErrorPageActions";

export function NotFoundPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-4 p-6 pt-16 text-center">
      <ErrorPageBack />
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-sm text-muted-foreground">The page you're looking for doesn't exist.</p>
      <ErrorPageHomeButton />
    </div>
  );
}
