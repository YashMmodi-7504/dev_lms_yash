import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Archive, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { explainLifecycleError, type LifecycleExplanation } from "@/lib/lifecycle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Epic 2 (ELAM-2) — the confirm step for delete, archive, reactivate and publish.
 * Blocks double clicks while the request runs. If the server refuses, the dialog stays open and
 * explains why (listing any batch codes it sent). When the server says "archive instead",
 * an Archive instead button appears.
 */
export function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  tone = "default",
  entityLabel,
  onConfirm,
  successMessage,
  onArchiveInstead,
  archiveSuccessMessage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  tone?: "default" | "destructive";
  /** Lower-case noun used in error explanations, e.g. "program". */
  entityLabel: string;
  onConfirm: () => Promise<unknown>;
  successMessage: string;
  onArchiveInstead?: () => Promise<unknown>;
  archiveSuccessMessage?: string;
}) {
  const [pending, setPending] = useState<"confirm" | "archive" | null>(null);
  const [problem, setProblem] = useState<LifecycleExplanation | null>(null);

  useEffect(() => { if (open) { setProblem(null); setPending(null); } }, [open]);

  const run = async (kind: "confirm" | "archive") => {
    if (pending) return;
    setPending(kind);
    try {
      await (kind === "confirm" ? onConfirm() : onArchiveInstead?.());
      toast.success(kind === "confirm" ? successMessage : archiveSuccessMessage ?? "Archived");
      onOpenChange(false);
    } catch (e) {
      setProblem(explainLifecycleError(e, entityLabel));
    } finally {
      setPending(null);
    }
  };

  const showArchiveInstead = !!problem?.canArchiveInstead && !!onArchiveInstead;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!pending) onOpenChange(o); }}>
      <DialogContent hideClose={!!pending} onEscapeKeyDown={(e) => { if (pending) e.preventDefault(); }} onInteractOutside={(e) => { if (pending) e.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2">{description}</div>
          </DialogDescription>
        </DialogHeader>
        {problem && (
          <DialogBody>
            <Alert variant={showArchiveInstead ? "warning" : "destructive"}>
              <AlertTriangle />
              <AlertTitle>{problem.title}</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>{problem.message}</p>
                {problem.batches.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" aria-label="Batches involved">
                    {problem.batches.map((b) => (
                      <li key={b.code}>
                        <Badge variant={b.status === "ACTIVE" ? "default" : "muted"} className="font-mono">
                          {b.code}{b.status ? ` · ${b.status === "ACTIVE" ? "active" : b.status === "CLOSED" ? "closed" : b.status.toLowerCase()}` : ""}
                        </Badge>
                      </li>
                    ))}
                    {problem.moreCount > 0 && <li className="text-xs text-muted-foreground">and {problem.moreCount} more</li>}
                  </ul>
                )}
              </AlertDescription>
            </Alert>
          </DialogBody>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={!!pending}>
            {problem ? "Close" : "Cancel"}
          </Button>
          {showArchiveInstead ? (
            <Button key="archive-instead" onClick={() => run("archive")} disabled={!!pending}>
              {pending === "archive" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Archive aria-hidden="true" />}
              {pending === "archive" ? "Archiving…" : "Archive instead"}
            </Button>
          ) : (
            !problem && (
              <Button key="confirm" variant={tone === "destructive" ? "destructive" : "default"} onClick={() => run("confirm")} disabled={!!pending}>
                {pending === "confirm" && <Loader2 className="animate-spin" aria-hidden="true" />}
                {pending === "confirm" ? "Working…" : confirmLabel}
              </Button>
            )
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
