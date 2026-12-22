import { useRef, useState, type DragEvent } from "react";
import { AlertCircle, CheckCircle2, Download, FileText, Loader2, RotateCw, Upload, XCircle, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { fetchErrorCsv, UNEXPECTED_RESPONSE, useImportStudents } from "@/api/users";
import type { ApiError } from "@/api/client";
import { ErrorCode } from "@/api/errorCodes";
import type { Batch, EntityId } from "@/types/admin";
import type { ImportResult, ImportRow, ImportRowStatus } from "@/types/users";
import { csvBlob, downloadBlob, fileStamp, formatBytes, formatDateTime, toCsv } from "@/lib/download";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** Assumed limit until the backend confirms it. */
const MAX_BYTES = 5 * 1024 * 1024;
const COLUMNS = ["full_name", "email", "phone", "year", "branch", "gender"];
const PAGE = 50;

interface Selection { file: File; batchId: EntityId }

/** Plain-words title and message for a failed request (never the raw code). */
function describeRequestError(e: ApiError): { title: string; message: string } {
  const missing = Array.isArray(e.details?.missing) ? (e.details.missing as unknown[]).map(String) : [];
  switch (e.code) {
    case ErrorCode.CSV_MISSING_COLUMNS:
      return { title: "The file is missing required columns", message: missing.length ? `Add these columns and upload again: ${missing.join(", ")}.` : e.message };
    case ErrorCode.CSV_EMPTY:
      return { title: "The file has no students", message: "Add one student per row under the header row, then upload again." };
    case UNEXPECTED_RESPONSE:
      return { title: "We couldn't read the server's reply", message: "The import may or may not have worked. Check the batch's student count before trying again." };
    case "NETWORK_ERROR":
      return { title: "Can't reach the server", message: e.message };
  }
  if (e.code === ErrorCode.BATCH_CLOSED || e.status === 409) return { title: "This batch is closed", message: e.message };
  if (e.status >= 500) return { title: "The server had a problem", message: "Nothing was imported. Try again in a moment." };
  return { title: "The upload didn't work", message: e.message };
}

function downloadTemplate() {
  downloadBlob(csvBlob(toCsv([COLUMNS, ["Ananya Sharma", "ananya.sharma@example.com", "9876543210", 2, "Computer Science", "Female"]])), "student-import-template.csv");
}

/**
 * ELAM-137 · T15 — StudentCsvUploader on /admin/batches/:id (ELAM-148–154).
 * Sends the file to POST /api/batches/:id/import-students (multipart field `file`) and shows the server's
 * result as sent: counts are never recalculated here. Request failures (bad file, closed batch, network,
 * server error, unreadable reply) show an error box with Retry; row problems come back inside a successful
 * response and appear in the results table. Old results are cleared as soon as a new file is chosen or a
 * new upload starts.
 */
export function StudentCsvUploader({ batch }: { batch: Batch }) {
  const importer = useImportStudents(batch.id);
  const inputRef = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const closed = batch.status === "CLOSED";
  const busy = importer.isPending;
  const disabled = closed || busy;

  const pick = (file: File | undefined) => {
    if (!file || disabled) return;
    importer.reset();
    setSelection(null);
    if (!/\.csv$/i.test(file.name)) {
      setFileError(`"${file.name}" isn't a CSV file. Choose a file that ends in .csv.`);
      return;
    }
    if (file.size > MAX_BYTES) {
      setFileError(`"${file.name}" is ${formatBytes(file.size)}. Files can be up to 5 MB.`);
      return;
    }
    setFileError(null);
    setSelection({ file, batchId: batch.id });
  };

  const choose = () => inputRef.current?.click();

  const remove = () => {
    if (busy) return;
    importer.reset();
    setSelection(null);
    setFileError(null);
  };

  // A ref, not state: a second click can arrive before React re-renders the disabled button.
  const inFlight = useRef(false);
  const upload = () => {
    if (!selection || disabled || inFlight.current || String(selection.batchId) !== String(batch.id)) return;
    inFlight.current = true;
    importer.reset();
    importer.mutate(selection.file, {
      onSuccess: () => setSelection(null),
      onSettled: () => { inFlight.current = false; },
    });
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    pick(e.dataTransfer.files[0]);
  };

  const requestError = importer.error ? describeRequestError(importer.error as ApiError) : null;

  return (
    <Card className="mt-4">
      <CardHeader>
        <h2 className="text-lg font-semibold leading-none tracking-tight">Import students</h2>
        <CardDescription>
          Add students to batch <span className="font-mono font-medium text-foreground">{batch.batch_code}</span> from a CSV file.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {closed && (
          <Alert variant="warning">
            <AlertTriangle />
            <AlertTitle>This batch is closed</AlertTitle>
            <AlertDescription>Students can't be added to a closed batch.</AlertDescription>
          </Alert>
        )}

        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            The first row must have these columns:{" "}
            <code className="break-words rounded bg-muted px-1 py-0.5 text-xs text-foreground">{COLUMNS.join(",")}</code>
          </li>
          <li>One student per row. Year is 1–4; gender is Female, Male or Other.</li>
          <li>Each imported student gets an email with a temporary password.</li>
        </ul>

        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          tabIndex={-1}
          aria-label="CSV file"
          disabled={disabled}
          onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }}
        />

        <div
          onDragOver={(e) => { e.preventDefault(); if (!disabled) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "rounded-lg border-2 border-dashed p-4 transition-colors",
            dragging ? "border-primary bg-primary/5" : "border-border",
            disabled && "opacity-60",
          )}
          data-testid="csv-drop-zone"
        >
          {selection ? (
            <div className="flex flex-wrap items-center gap-3">
              <FileText className="size-8 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1 basis-40">
                <p className="break-all text-sm font-medium" data-testid="csv-file-name">{selection.file.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatBytes(selection.file.size)} · Last changed {formatDateTime(selection.file.lastModified)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={choose} disabled={disabled}>Replace</Button>
                <Button type="button" variant="outline" size="sm" onClick={remove} disabled={busy}>Remove</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <Upload className="size-7 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm">Drag a CSV file here, or</p>
              <Button type="button" variant="outline" size="sm" onClick={choose} disabled={disabled}>Choose file</Button>
              <p className="text-xs text-muted-foreground">CSV only, up to 5 MB.</p>
            </div>
          )}
        </div>

        {fileError && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>That file can't be used</AlertTitle>
            <AlertDescription>{fileError}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={upload} disabled={!selection || disabled}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
            {busy ? "Uploading…" : "Upload"}
          </Button>
          <Button type="button" variant="outline" onClick={downloadTemplate}>
            <Download aria-hidden="true" /> Download template
          </Button>
        </div>

        {busy && (
          <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Uploading and checking…
          </p>
        )}

        {requestError && (
          <Alert variant="destructive" data-testid="import-request-error">
            <AlertCircle />
            <AlertTitle>{requestError.title}</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{requestError.message}</p>
              {selection && !closed && (
                <Button type="button" size="sm" variant="outline" onClick={upload} disabled={busy}>
                  <RotateCw aria-hidden="true" /> Retry
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}

        {importer.data && <ImportResults result={importer.data} batchCode={batch.batch_code} />}
      </CardContent>
    </Card>
  );
}

const STATUS_BADGE: Record<ImportRowStatus, { label: string; variant: "success" | "destructive" | "warning" }> = {
  IMPORTED: { label: "Imported", variant: "success" },
  REJECTED: { label: "Rejected", variant: "destructive" },
  DUPLICATE: { label: "Duplicate", variant: "warning" },
};

type Tab = "ALL" | "REJECTED" | "IMPORTED";
const TABS: { value: Tab; label: string }[] = [
  { value: "ALL", label: "All" },
  // Rejected and duplicate rows together. Named "Not imported" so it never reads as the server's Rejected count.
  { value: "REJECTED", label: "Not imported" },
  { value: "IMPORTED", label: "Imported" },
];

function Stat({ label, value, tone }: { label: string; value: number; tone?: "success" | "destructive" | "warning" }) {
  return (
    <div className="rounded-lg border p-3" data-testid={`stat-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums",
        tone === "success" && "text-[oklch(0.42_0.12_150)]", tone === "destructive" && "text-destructive", tone === "warning" && "text-[oklch(0.45_0.1_70)]")}>
        {value}
      </p>
    </div>
  );
}

/** ELAM-151 (rows), ELAM-152 (summary) and ELAM-153 (error CSV). */
function ImportResults({ result, batchCode }: { result: ImportResult; batchCode: string }) {
  const [tab, setTab] = useState<Tab>("ALL");
  const [shown, setShown] = useState(PAGE);
  const [downloading, setDownloading] = useState(false);

  const notImported = result.rows.filter((r) => r.status !== "IMPORTED");
  const hasProblems = result.rejected > 0 || (result.duplicates ?? 0) > 0 || notImported.length > 0;
  const allIn = result.total_rows > 0 && result.imported === result.total_rows;
  const tone = allIn ? "success" : result.imported > 0 ? "warning" : "destructive";

  const visible = result.rows.filter((r) => tab === "ALL" || (tab === "IMPORTED" ? r.status === "IMPORTED" : r.status !== "IMPORTED"));

  const downloadErrors = async () => {
    if (downloading) return;
    setDownloading(true);
    const filename = `${batchCode}-import-errors-${fileStamp()}.csv`;
    try {
      const blob = result.error_csv_url
        ? await fetchErrorCsv(result.error_csv_url)
        : csvBlob(toCsv([["row", "email", "full_name", "reason"], ...notImported.map((r: ImportRow) => [r.row, r.email, r.full_name ?? "", r.errors.join("; ")])]));
      downloadBlob(blob, filename);
    } catch {
      toast.error("Couldn't download the error file. Try again.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section aria-label="Import results" className="space-y-4 border-t pt-4" data-testid="import-results">
      <Alert variant={tone} data-testid="import-overall">
        {tone === "success" ? <CheckCircle2 /> : tone === "warning" ? <AlertTriangle /> : <XCircle />}
        <AlertTitle>
          {tone === "success" ? "All students were imported" : tone === "warning" ? "Some students were imported" : "No students were imported"}
        </AlertTitle>
        <AlertDescription>
          {tone === "success"
            ? `${result.imported} ${result.imported === 1 ? "student was" : "students were"} added to ${batchCode}. Each one gets an email with a temporary password.`
            : tone === "warning"
              ? `${result.imported} of ${result.total_rows} rows were imported. Fix the rows that weren't, then upload just those rows again.`
              : "Fix the rows listed below, then upload the file again."}
        </AlertDescription>
      </Alert>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Total processed" value={result.total_rows} />
        <Stat label="Imported" value={result.imported} tone="success" />
        <Stat label="Rejected" value={result.rejected} tone={result.rejected ? "destructive" : undefined} />
        {result.duplicates !== undefined && <Stat label="Duplicates" value={result.duplicates} tone={result.duplicates ? "warning" : undefined} />}
      </div>

      {hasProblems && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented ariaLabel="Show rows" options={TABS} value={tab} onChange={(t) => { setTab(t); setShown(PAGE); }} />
            <Button type="button" variant="outline" size="sm" onClick={downloadErrors} disabled={downloading}>
              {downloading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
              Download rejected and duplicate rows
            </Button>
          </div>
          {!result.hasAllRows && <p className="text-xs text-muted-foreground">The server listed only the rows that weren't imported.</p>}
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-14">Row</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 ? (
                  <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">No rows to show here.</TableCell></TableRow>
                ) : (
                  visible.slice(0, shown).map((r, i) => (
                    <TableRow key={`${r.row}-${i}`} data-testid="import-row">
                      <TableCell className="tabular-nums">{r.row}</TableCell>
                      <TableCell className="min-w-32 break-words">{r.full_name || "—"}</TableCell>
                      <TableCell className="min-w-40 break-all">{r.email || "—"}</TableCell>
                      <TableCell><Badge variant={STATUS_BADGE[r.status].variant}>{STATUS_BADGE[r.status].label}</Badge></TableCell>
                      <TableCell className="min-w-48">
                        {r.errors.length ? (
                          <ul className="space-y-0.5 text-sm">{r.errors.map((m, j) => <li key={j}>{m}</li>)}</ul>
                        ) : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          {visible.length > shown && (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>Show more</Button>
              <span className="text-xs text-muted-foreground">Showing {shown} of {visible.length} rows</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}
