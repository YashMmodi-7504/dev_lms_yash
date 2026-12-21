import { ShieldAlert } from "lucide-react";
import { ErrorPageBack, ErrorPageHomeButton } from "./ErrorPageActions";

export function ForbiddenPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-4 p-6 pt-16 text-center">
      <ErrorPageBack />
      <ShieldAlert className="size-10 text-destructive" aria-hidden="true" />
      <h1 className="text-2xl font-semibold">Access denied</h1>
      <p className="max-w-sm text-sm text-muted-foreground">You don't have permission to open this page.</p>
      <ErrorPageHomeButton />
    </div>
  );
}
