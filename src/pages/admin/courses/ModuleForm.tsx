import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, FileText, Loader2, Plus, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { useSaveModule } from "@/api/admin";
import type { ApiError } from "@/api/client";
import type { CourseModule, EntityId, MaterialType } from "@/types/admin";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";

/** Assumed upload limit — confirm with the backend. */
const MAX_PDF_MB = 25;

const schema = z
  .object({
    title: z.string().trim().min(1, "Enter a module title").max(200, "Keep it under 200 characters"),
    material_type: z.enum(["PDF", "VIDEO_LINK"]),
    material_url: z.string().trim(),
  })
  .superRefine((v, ctx) => {
    if (v.material_type !== "VIDEO_LINK") return;
    let ok = false;
    try {
      const url = new URL(v.material_url);
      ok = (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".");
    } catch { ok = false; }
    if (!ok) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["material_url"], message: "Enter a full link starting with http:// or https://" });
  });
type FormValues = z.infer<typeof schema>;

export const formatBytes = (n?: number) =>
  n === undefined ? "" : n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

function checkPdf(file: File): string | null {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) return `"${file.name}" isn't a PDF. Choose a .pdf file.`;
  if (file.size > MAX_PDF_MB * 1024 * 1024) return `"${file.name}" is ${formatBytes(file.size)}. PDFs can be up to ${MAX_PDF_MB} MB.`;
  return null;
}

/**
 * ELAM-12 · T11 — module material (ELAM-128) and module editing (ELAM-129).
 * Add: POST /api/courses/:id/modules (multipart). Edit: PUT …/modules/:moduleId (assumed; `file` only when replacing).
 * The whole form is locked while saving, so nothing typed is lost during a slow upload.
 */
export function ModuleForm({
  courseId,
  module,
  formId,
  onSaved,
  onStateChange,
  showSubmit = true,
}: {
  courseId: EntityId;
  module?: CourseModule;
  formId: string;
  onSaved?: () => void;
  onStateChange?: (s: { dirty: boolean; saving: boolean }) => void;
  showSubmit?: boolean;
}) {
  const save = useSaveModule(courseId);
  const fileInputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const defaults: FormValues = module
    ? { title: module.title, material_type: module.material_type, material_url: module.material_type === "VIDEO_LINK" ? module.material_url : "" }
    : { title: "", material_type: "PDF", material_url: "" };
  const { register, control, handleSubmit, reset, watch, formState: { errors, isDirty } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });
  const type: MaterialType = watch("material_type");
  const keepsCurrentPdf = module?.material_type === "PDF" && type === "PDF" && !file;
  const saving = save.isPending;

  useEffect(() => { onStateChange?.({ dirty: isDirty || !!file, saving }); }, [isDirty, file, saving, onStateChange]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    const problem = checkPdf(f);
    setFileError(problem);
    setFile(problem ? null : f);
    if (fileInput.current) fileInput.current.value = "";
  };
  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
    if (!saving) pick(e.dataTransfer.files[0]);
  };

  const onSubmit = async (v: FormValues) => {
    setServerError(null);
    if (v.material_type === "PDF" && !file && !(module?.material_type === "PDF")) {
      setFileError("Choose a PDF file to upload.");
      return;
    }
    try {
      await save.mutateAsync({
        moduleId: module?.id,
        input: {
          title: v.title.trim(),
          material_type: v.material_type,
          ...(v.material_type === "PDF" ? { file: file ?? undefined } : { material_url: v.material_url.trim() }),
        },
      });
      toast.success(module ? "Module saved" : `Module "${v.title.trim()}" added`);
      if (!module) reset({ title: "", material_type: v.material_type, material_url: "" });
      setFile(null);
      setFileError(null);
      onSaved?.();
    } catch (e) {
      setServerError((e as ApiError).message);
    }
  };

  return (
    <form id={formId} onSubmit={handleSubmit(onSubmit)} noValidate>
      <fieldset disabled={saving} className="space-y-4">
        {serverError && <Alert variant="destructive"><AlertCircle /><AlertDescription>{serverError}</AlertDescription></Alert>}
        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <FormField id={`${formId}-title`} label="Module title" error={errors.title?.message}>
            <Input id={`${formId}-title`} aria-invalid={!!errors.title} {...register("title")} />
          </FormField>
          <FormField id={`${formId}-type`} label="Material">
            <Controller control={control} name="material_type" render={({ field }) => (
              <Segmented id={`${formId}-type`} ariaLabel="Material type" value={field.value} onChange={(v) => { field.onChange(v); setFileError(null); }} disabled={saving}
                options={[{ value: "PDF", label: "PDF" }, { value: "VIDEO_LINK", label: "Video link" }]} />
            )} />
          </FormField>
        </div>

        {type === "PDF" ? (
          <div className="space-y-1.5">
            <label
              htmlFor={fileInputId}
              onDragOver={(e) => { e.preventDefault(); if (!saving) setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed px-4 py-5 text-center text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                dragging ? "border-primary bg-primary/5" : "border-input hover:bg-accent/50",
                fileError && "border-destructive/60",
                saving && "pointer-events-none opacity-60",
              )}
            >
              <Upload className="size-5 text-muted-foreground" aria-hidden="true" />
              <span><span className="font-medium text-primary">Choose a PDF</span> or drop it here</span>
              <span className="text-xs text-muted-foreground">PDF only, up to {MAX_PDF_MB} MB{module?.material_type === "PDF" ? ". Optional — leave empty to keep the current file." : ""}</span>
              <input id={fileInputId} ref={fileInput} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="PDF file"
                onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            {file && (
              <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(file.size)}</span>
                <button type="button" onClick={() => setFile(null)} aria-label={`Remove ${file.name}`} className="rounded p-0.5 text-muted-foreground hover:text-foreground">
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            )}
            {keepsCurrentPdf && module?.file_name && <p className="text-xs text-muted-foreground">Current: <span className="font-medium text-foreground">{module.file_name}</span></p>}
            {fileError && <p role="alert" className="text-xs text-destructive">{fileError}</p>}
          </div>
        ) : (
          <FormField id={`${formId}-url`} label="Video link" error={errors.material_url?.message} hint="A full link, e.g. https://www.youtube.com/watch?v=…">
            <Input id={`${formId}-url`} type="url" inputMode="url" placeholder="https://" aria-invalid={!!errors.material_url} {...register("material_url")} />
          </FormField>
        )}

        {showSubmit && (
          <div className="flex justify-end">
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {saving ? (type === "PDF" ? "Uploading…" : "Saving…") : "Add module"}
            </Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}
