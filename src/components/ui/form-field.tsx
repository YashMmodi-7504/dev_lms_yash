import * as React from "react";
import { Label } from "./label";

type DescribedProps = { "aria-describedby"?: string };

/**
 * Label + control + inline error or hint, used by every react-hook-form screen.
 * The error (or hint) is linked to the control with aria-describedby, so screen readers
 * read it with the field. The control is the direct child (Input, PasswordInput, NativeSelect…).
 */
export function FormField({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control =
    describedBy && React.isValidElement<DescribedProps>(children)
      ? React.cloneElement(children, {
          "aria-describedby": [children.props["aria-describedby"], describedBy].filter(Boolean).join(" "),
        })
      : children;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {control}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
