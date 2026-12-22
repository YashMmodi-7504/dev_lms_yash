import type { ComponentType, SVGProps } from "react";
import { Archive, ArchiveRestore, Eye, Pencil, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

function IconAction({ icon: I, label, onClick, disabledReason, tone }: { icon: Icon; label: string; onClick: () => void; disabledReason?: string; tone?: "destructive" }) {
  const disabled = !!disabledReason;
  return (
    <button
      type="button"
      aria-label={disabled ? `${label} (${disabledReason})` : label}
      title={disabledReason ?? label}
      aria-disabled={disabled || undefined}
      onClick={() => { if (!disabled) onClick(); }}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        disabled ? "cursor-not-allowed opacity-40" : tone === "destructive" ? "hover:bg-destructive/10 hover:text-destructive" : "hover:bg-accent hover:text-foreground",
      )}
    >
      <I className="size-4" aria-hidden="true" />
    </button>
  );
}

/**
 * Icon buttons for a table row. Only the actions passed in are shown.
 * `name` makes each aria-label specific, e.g. "Archive PSG College".
 * Edit stays focusable when disabled so its reason can be read in the tooltip.
 */
export function RowActions({
  name,
  onView,
  onEdit,
  editDisabledReason,
  extra,
  onArchive,
  onReactivate,
  onDelete,
}: {
  name: string;
  onView?: () => void;
  onEdit?: () => void;
  editDisabledReason?: string;
  /** More actions after Edit, e.g. Deactivate or Resend invite. Labels get the row name added. */
  extra?: { key: string; icon: Icon; label: string; onClick: () => void; disabledReason?: string; tone?: "destructive" }[];
  onArchive?: () => void;
  onReactivate?: () => void;
  onDelete?: () => void;
}) {
  return (
    <div className="flex items-center justify-end gap-0.5">
      {onView && <IconAction icon={Eye} label={`View ${name}`} onClick={onView} />}
      {onEdit && <IconAction icon={Pencil} label={`Edit ${name}`} onClick={onEdit} disabledReason={editDisabledReason} />}
      {extra?.map((a) => <IconAction key={a.key} icon={a.icon} label={`${a.label} ${name}`} onClick={a.onClick} disabledReason={a.disabledReason} tone={a.tone} />)}
      {onArchive && <IconAction icon={Archive} label={`Archive ${name}`} onClick={onArchive} />}
      {onReactivate && <IconAction icon={ArchiveRestore} label={`Reactivate ${name}`} onClick={onReactivate} />}
      {onDelete && <IconAction icon={Trash2} label={`Delete ${name}`} onClick={onDelete} tone="destructive" />}
    </div>
  );
}
