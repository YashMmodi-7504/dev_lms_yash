import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { explainCloseError, useCloseBatch } from "@/api/certification";
import type { Batch } from "@/types/admin";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * ELAM-29 · subtask 81 — confirm step for closing a batch (Super Admin). Cancel sends nothing; Confirm sends one
 * request (double clicks are ignored) and stays disabled while it runs. "Closed" is only shown after the server
 * confirms it: on success the batch is refetched and the page shows the eligibility panel.
 */
export function CloseBatchDialog({ batch, open, onOpenChange }: { batch: Batch; open: boolean; onOpenChange: (open: boolean) => void }) {
  const close = useCloseBatch(batch.id);
  const qc = useQueryClient();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => { if (open) setProblem(null); }, [open]);

  const confirm = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setProblem(null);
    try {
      await close.mutateAsync();
      toast.success(`Batch ${batch.batch_code} closed`, { description: "Certificate eligibility checks have started." });
      onOpenChange(false);
    } catch (e) {
      setProblem(explainCloseError(e));
      // Already closed elsewhere: refresh so the page shows the real status.
      if (e instanceof ApiError && e.code === "BATCH_ALREADY_CLOSED") void qc.invalidateQueries({ queryKey: ["batch", String(batch.id)] });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  const rows: [string, string | number][] = [
    ["Batch", batch.batch_code],
    ["Program", batch.program_name],
    ["Institution", batch.institution_name],
    ["Students", batch.student_count],
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!pending) onOpenChange(o); }}>
      <DialogContent
        data-testid="close-batch-dialog"
        hideClose={pending}
        onEscapeKeyDown={(e) => { if (pending) e.preventDefault(); }}
        onInteractOutside={(e) => { if (pending) e.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle>Close batch {batch.batch_code}?</DialogTitle>
          <DialogDescription>
            Closing this batch is permanent and starts certificate eligibility checks for all enrolled students.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-md border bg-muted/40 p-3 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className={k === "Batch" ? "break-words font-mono font-medium" : "break-words font-medium"}>{v}</dd>
              </div>
            ))}
          </dl>
          {problem && (
            <Alert variant="destructive" data-testid="close-batch-error">
              <AlertTriangle />
              <AlertDescription>{problem}</AlertDescription>
            </Alert>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>Cancel</Button>
          <Button type="button" variant="destructive" onClick={() => void confirm()} disabled={pending} aria-busy={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Lock aria-hidden="true" />}
            {pending ? "Closing…" : "Close batch"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
