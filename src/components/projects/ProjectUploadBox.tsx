import { useRef, useState, type DragEvent } from "react";
import { AlertTriangle, FileUp, GitBranch, Loader2, RefreshCw, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { explainProjectError, useSubmitProject, type SubmitPayload } from "@/api/projects";
import type { EntityId } from "@/types/admin";
import type { MySubmission } from "@/types/projects";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { ProgressBar } from "@/components/ui/progress";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";
import {
  ReviewStatusBadge, SubmissionContent, SubmissionHistory, dueText, fileExt, formatBytes, formatDateTime, scoreText, submittedByName,
} from "./shared";

export const ACCEPTED_EXTENSIONS = ["pdf", "ppt", "ipynb", "py", "zip"] as const;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const REPO = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/;

/** Quick browser check for a clear message before upload. The server checks again (INVALID_FILE). */
export function checkFile(f: File): string | null {
  if (!(ACCEPTED_EXTENSIONS as readonly string[]).includes(fileExt(f.name))) return "That file type isn't accepted. Upload a .pdf, .ppt, .ipynb, .py or .zip file.";
  if (f.size > MAX_FILE_BYTES) return `That file is ${formatBytes(f.size)}. The limit is 20 MB.`;
  if (f.size === 0) return "That file is empty.";
  return null;
}

/**
 * ELAM-333 · T41 — the student's project submission (ELAM-334–341; API ELAM-87).
 * Shows the current submission, review status and feedback, a countdown, and — only when the server allows it —
 * the upload box (file or GitHub link). `can_submit` / `can_resubmit` / `reason` from the server decide the controls.
 */
export function SubmissionPanel({ batchId, data, teamId }: { batchId: EntityId; data: MySubmission; teamId: EntityId | null }) {
  const sub = data.submission;
  const due = dueText(data.deadline);
  const canSubmit = !!data.can_submit && !sub;
  const canResubmit = !!data.can_resubmit && !!sub;

  return (
    <div className="space-y-4" data-testid="submission-panel">
      {data.deadline && (
        <p className="text-sm" data-testid="deadline">
          <span className="text-muted-foreground">Deadline: </span>
          <span className="font-medium">{formatDateTime(data.deadline)}</span>
          {due && <span className={cn("ml-2 font-medium", due === "Deadline passed" ? "text-destructive" : "text-primary")} data-testid="countdown">· {due}</span>}
        </p>
      )}

      {sub ? (
        <div className="space-y-3 rounded-lg border p-4" data-testid="current-submission">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Version {sub.version}</span>
            <ReviewStatusBadge status={sub.status} />
          </div>
          <SubmissionContent v={sub} />
          <p className="text-sm text-muted-foreground" data-testid="submitted-meta">
            Submitted {formatDateTime(sub.submitted_at)}{submittedByName(sub) ? ` by ${submittedByName(sub)}` : ""}
          </p>
          {(sub.feedback || typeof sub.score === "number") && (
            <div className={cn("space-y-1 rounded-md border-l-4 p-3", sub.status === "NEEDS_CHANGES" ? "border-warning bg-warning/10" : sub.status === "APPROVED" ? "border-success bg-success/10" : "border-primary bg-muted/50")} data-testid="review-feedback">
              <p className="text-sm font-semibold">Trainer feedback{typeof sub.score === "number" && <span className="ml-2 font-normal" data-testid="review-score">· Score {scoreText(sub.score)}</span>}</p>
              {sub.feedback && <p className="whitespace-pre-line break-words text-sm">{sub.feedback}</p>}
              {sub.reviewed_at && <p className="text-xs text-muted-foreground">Reviewed {formatDateTime(sub.reviewed_at)}</p>}
            </div>
          )}
        </div>
      ) : (
        !canSubmit && <p className="text-sm text-muted-foreground" data-testid="no-submission">Nothing has been submitted yet.</p>
      )}

      {canSubmit || canResubmit ? (
        <ProjectUploadBox batchId={batchId} teamId={teamId} resubmit={canResubmit} />
      ) : (
        data.reason && (
          <Alert data-testid="submit-locked">
            <AlertTriangle />
            <AlertTitle>{sub?.status === "APPROVED" ? "Approved" : "Submitting isn't open"}</AlertTitle>
            <AlertDescription>{data.reason}</AlertDescription>
          </Alert>
        )
      )}

      <SubmissionHistory history={data.history} />
    </div>
  );
}

/** File (drag and drop or browse) or GitHub link, with progress, Remove / Replace, and a confirm before a resubmission. */
export function ProjectUploadBox({ batchId, teamId, resubmit }: { batchId: EntityId; teamId: EntityId | null; resubmit: boolean }) {
  const submit = useSubmitProject(batchId);
  const [kind, setKind] = useState<"file" | "repo">("file");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [repo, setRepo] = useState("");
  const [repoError, setRepoError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const busy = submit.isPending;

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    setProblem(null);
    const err = checkFile(f);
    setFileError(err);
    setFile(err ? null : f);
    if (inputRef.current) inputRef.current.value = "";
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!busy) pick(e.dataTransfer.files?.[0]);
  };

  const payload = (): SubmitPayload | null => {
    if (kind === "file") {
      if (!file) { setFileError("Choose a file to upload."); return null; }
      return { kind: "file", file };
    }
    const url = repo.trim();
    if (!REPO.test(url)) { setRepoError("Enter a full GitHub repository link, like https://github.com/owner/repo."); return null; }
    return { kind: "repo", repo_url: url };
  };

  const send = async () => {
    if (inFlight.current) return;
    const p = payload();
    if (!p) { setConfirm(false); return; }
    inFlight.current = true;
    setProblem(null);
    setProgress(p.kind === "file" ? 0 : null);
    try {
      await submit.mutateAsync({ payload: p, teamId, onProgress: setProgress });
      toast.success(resubmit ? "Project resubmitted" : "Project submitted", { description: "Your trainer will review it." });
      setConfirm(false);
      setFile(null);
      setRepo("");
    } catch (e) {
      const x = explainProjectError(e);
      setConfirm(false);
      if ((e as { code?: string })?.code === "INVALID_REPO_URL") setRepoError(x.message);
      else if ((e as { code?: string })?.code === "INVALID_FILE") setFileError((e as { message?: string }).message || x.message);
      else setProblem(x);
    } finally {
      setProgress(null);
      inFlight.current = false;
    }
  };

  const start = () => {
    if (!payload()) return;
    if (resubmit) setConfirm(true);
    else void send();
  };

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby="upload-title" data-testid="upload-box">
      <div>
        <h3 id="upload-title" className="font-medium">{resubmit ? "Resubmit your project" : "Submit your project"}</h3>
        <p className="text-sm text-muted-foreground">Upload a file or share a GitHub repository link.</p>
      </div>
      <Segmented
        ariaLabel="What are you submitting?"
        options={[{ value: "file", label: "Upload a file" }, { value: "repo", label: "GitHub link" }] as const}
        value={kind}
        onChange={(v) => { setKind(v); setProblem(null); }}
        disabled={busy}
      />

      {kind === "file" ? (
        <div className="space-y-2">
          <input
            ref={inputRef}
            type="file"
            className="sr-only"
            accept=".pdf,.ppt,.ipynb,.py,.zip"
            aria-label="Project file"
            onChange={(e) => pick(e.target.files?.[0])}
            disabled={busy}
          />
          {!file ? (
            <div
              onDragOver={(e) => { e.preventDefault(); if (!busy) setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn("flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors", dragging ? "border-primary bg-primary/5" : "border-border")}
              data-testid="drop-zone"
            >
              <FileUp className="size-6 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm">Drag a file here, or</p>
              <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={busy}>Choose a file</Button>
              <p className="text-xs text-muted-foreground">.pdf, .ppt, .ipynb, .py or .zip · up to 20 MB</p>
            </div>
          ) : (
            <div className="space-y-2 rounded-lg border p-3" data-testid="chosen-file">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 break-all text-sm font-medium" data-testid="chosen-name">{file.name}</span>
                <span className="text-xs text-muted-foreground" data-testid="chosen-size">{formatBytes(file.size)}</span>
                {!busy && (
                  <span className="flex gap-1">
                    <Button type="button" size="sm" variant="ghost" onClick={() => inputRef.current?.click()}><RefreshCw aria-hidden="true" /> Replace</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => { setFile(null); setFileError(null); }}><X aria-hidden="true" /> Remove</Button>
                  </span>
                )}
              </div>
              {progress !== null && (
                <div className="space-y-1" data-testid="upload-progress">
                  <ProgressBar value={progress} label="Upload progress" />
                  <p className="text-xs text-muted-foreground" aria-live="polite">{progress < 100 ? `Uploading… ${progress}%` : "Finishing upload…"}</p>
                </div>
              )}
            </div>
          )}
          {fileError && <p className="text-sm text-destructive" role="alert" data-testid="file-error">{fileError}</p>}
        </div>
      ) : (
        <FormField id="repo-url" label="GitHub repository link" error={repoError ?? undefined} hint="For example https://github.com/owner/repo">
          <Input
            id="repo-url"
            type="url"
            inputMode="url"
            value={repo}
            onChange={(e) => { setRepo(e.target.value); setRepoError(null); }}
            placeholder="https://github.com/owner/repo"
            aria-invalid={!!repoError || undefined}
            disabled={busy}
          />
        </FormField>
      )}

      {problem && (
        <Alert variant="destructive" data-testid="submit-error">
          <AlertTriangle />
          <AlertTitle>{problem.title}</AlertTitle>
          <AlertDescription>{problem.message}</AlertDescription>
        </Alert>
      )}

      <Button type="button" onClick={start} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : kind === "file" ? <Upload aria-hidden="true" /> : <GitBranch aria-hidden="true" />}
        {busy ? "Submitting…" : resubmit ? "Resubmit project" : "Submit project"}
      </Button>

      <Dialog open={confirm} onOpenChange={(o) => { if (!busy) setConfirm(o); }}>
        <DialogContent hideClose={busy} onEscapeKeyDown={(e) => { if (busy) e.preventDefault(); }} onInteractOutside={(e) => { if (busy) e.preventDefault(); }}>
          <DialogHeader>
            <DialogTitle>Resubmit your project?</DialogTitle>
            <DialogDescription>This replaces your previous submission. Your trainer will review the new version.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={busy}>Cancel</Button>
            <Button onClick={() => void send()} disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{busy ? "Submitting…" : "Yes, resubmit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
