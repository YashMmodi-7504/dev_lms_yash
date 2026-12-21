import type { Lifecycle, LifecycleStatus } from "@/types/admin";
import { Segmented } from "@/components/ui/segmented";

export type StatusFilterValue = "ALL" | LifecycleStatus;

/** All / Active / Archived, with counts. Archived records stay visible under All. */
export function StatusFilter({ value, onChange, items, ariaLabel }: { value: StatusFilterValue; onChange: (v: StatusFilterValue) => void; items: readonly Lifecycle[]; ariaLabel: string }) {
  const active = items.filter((i) => i.status === "ACTIVE").length;
  const options = [
    { value: "ALL" as const, label: `All (${items.length})` },
    { value: "ACTIVE" as const, label: `Active (${active})` },
    { value: "ARCHIVED" as const, label: `Archived (${items.length - active})` },
  ];
  return <Segmented options={options} value={value} onChange={onChange} ariaLabel={ariaLabel} />;
}

export const matchesStatus = (filter: StatusFilterValue, status: LifecycleStatus) => filter === "ALL" || filter === status;
