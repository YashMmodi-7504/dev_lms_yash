import type { LifecycleStatus } from "@/types/admin";
import { Badge } from "@/components/ui/badge";

/** ELAM-6 lifecycle status as a badge. */
export function StatusBadge({ status }: { status: LifecycleStatus }) {
  return status === "ACTIVE" ? <Badge variant="success">Active</Badge> : <Badge variant="muted">Archived</Badge>;
}
