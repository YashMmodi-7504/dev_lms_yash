import { cn } from "@/lib/utils";

/**
 * Progress bar for a percentage the server sent. The value is only clamped for drawing (0–100);
 * the number shown next to it is always the server's.
 */
export function ProgressBar({ value, label, className, tone = "primary" }: { value: number; label: string; className?: string; tone?: "primary" | "success" | "destructive" }) {
  const width = Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className={cn("h-2 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <div
        className={cn("h-full rounded-full transition-[width] motion-reduce:transition-none",
          tone === "success" ? "bg-success" : tone === "destructive" ? "bg-destructive" : "bg-primary")}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}
