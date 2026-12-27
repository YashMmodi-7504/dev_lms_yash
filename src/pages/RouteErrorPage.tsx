import { useRouteError } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { isChunkLoadError } from "@/lib/lazyPage";

/**
 * Shown when a route throws (for example a page file that can't load after a new deploy, once the one automatic
 * reload has been used). Plain words only; no error details.
 */
export function RouteErrorPage() {
  const error = useRouteError();
  const update = isChunkLoadError(error);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center" data-testid="route-error">
      <h1 className="text-2xl font-semibold">{update ? "A new version is available" : "Something went wrong"}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        {update ? "This page was updated while it was open. Reload to get the latest version." : "This page couldn't be shown. Reload to try again."}
      </p>
      <Button onClick={() => window.location.reload()}>Reload</Button>
    </div>
  );
}
