import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * Epic 2 (ELAM-2) — dialog shell for create/edit forms.
 * - Asks before discarding unsaved changes (Cancel, X, Escape or clicking outside).
 * - Can't be closed while saving; the submit button shows a pending state and blocks double submits.
 * The form inside must have id={formId}; the footer's submit button is linked to it.
 */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  formId,
  submitLabel,
  dirty,
  saving,
  wide,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  formId: string;
  submitLabel: string;
  dirty: boolean;
  saving: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  useEffect(() => { if (open) setConfirmDiscard(false); }, [open]);

  const requestClose = () => {
    if (saving) return;
    if (dirty) setConfirmDiscard(true);
    else onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : requestClose())}>
      <DialogContent className={cn(wide && "max-w-2xl")} hideClose={saving}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogBody>{children}</DialogBody>
        {confirmDiscard ? (
          <DialogFooter key="discard" className="items-stretch sm:items-center" role="alertdialog" aria-label="Discard changes?">
            <p className="text-sm font-medium sm:mr-auto">Discard your changes?</p>
            <Button type="button" variant="outline" onClick={() => setConfirmDiscard(false)} autoFocus>Keep editing</Button>
            <Button type="button" variant="destructive" onClick={() => onOpenChange(false)}>Discard</Button>
          </DialogFooter>
        ) : (
          // Separate keys: if React reused a footer button, a click on "Keep editing" could land on the submit button.
          <DialogFooter key="actions">
            <Button type="button" variant="outline" onClick={requestClose} disabled={saving}>Cancel</Button>
            <Button type="submit" form={formId} disabled={saving}>
              {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
              {saving ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
