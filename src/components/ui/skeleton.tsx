import { cn } from "@/lib/utils";

/** Grey placeholder block shown while content loads. Hidden from screen readers; pair it with a status label. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)} />;
}
