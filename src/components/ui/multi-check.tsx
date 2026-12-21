import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface Option<T extends string | number> { value: T; label: string; }

/** Chip-style multi-select built from real checkboxes, so keyboard and screen readers just work. */
export function MultiCheck<T extends string | number>({
  id,
  options,
  value,
  onChange,
  ariaLabel,
  invalid,
  disabled,
}: {
  id?: string;
  options: readonly Option<T>[];
  value: readonly T[];
  onChange: (next: T[]) => void;
  ariaLabel: string;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const toggle = (v: T) => {
    const next = value.includes(v) ? value.filter((x) => x !== v) : [...value, v];
    // Keep the original option order so the saved value is stable.
    onChange(options.map((o) => o.value).filter((x) => next.includes(x)));
  };
  return (
    <div id={id} role="group" aria-label={ariaLabel} aria-invalid={invalid || undefined} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const checked = value.includes(o.value);
        return (
          <label
            key={String(o.value)}
            className={cn(
              "relative inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              checked ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background hover:bg-accent",
              invalid && !checked && "border-destructive/60",
              disabled && "pointer-events-none opacity-50",
            )}
          >
            <input type="checkbox" className="sr-only" checked={checked} disabled={disabled} onChange={() => toggle(o.value)} />
            {checked && <Check className="size-3.5" aria-hidden="true" />}
            {o.label}
          </label>
        );
      })}
    </div>
  );
}
