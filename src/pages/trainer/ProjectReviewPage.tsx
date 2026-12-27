import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertTriangle, Loader2, Lock, RotateCcw, Search, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { explainProjectError, useProjectSubmissions, useReviewSubmission, useSubmissionDetail } from "@/api/projects";
import type { EntityId } from "@/types/admin";
import type { ReviewInput, ReviewStatus, SubmissionDetail, SubmissionListItem } from "@/types/projects";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/ui/states";
import { BatchAccessState, ListSkeleton, SectionError } from "@/components/learning/shared";
import {
  REVIEW_STATUSES, ReviewStatusBadge, SubmissionContent, SubmissionHistory, formatDateTime, reviewLabel, scoreText, submittedByName,
} from "@/components/projects/shared";
import { cn } from "@/lib/utils";
import { TrainerBatchPicker, useTrainerBatch } from "./TrainerBatchPicker";

const isResubmitted = (s: { version: number; status: ReviewStatus }) => s.version > 1 && s.status === "SUBMITTED";

/**
 * ELAM-351 · T48 — Trainer project review at /trainer/batches/:id/projects (ELAM-352–360; API ELAM-342, all assumed).
 * The list shows each team's or solo student's latest submission; the details panel (a drawer on desktop, full screen on
 * phones) shows every version and the review form. The server decides who can review and which status is allowed.
 */
export function ProjectReviewPage() {
  const { id = "" } = useParams();
  const { batch, batches } = useTrainerBatch(id);

  if (batches.isSuccess && !batch) {
    return BatchAccessState({ error: new ApiError(403, "BATCH_ACCESS_DENIED", ""), home: "/trainer" });
  }

  return (
    <div>
      <PageHeader
        title="Project reviews"
        description="Review your batch's capstone submissions, give a score and feedback, and approve or ask for changes."
        actions={batch && (
          <Button asChild variant="outline">
            <Link to={`/trainer/batches/${batch.id}/project`}><Settings2 aria-hidden="true" /> Project setup</Link>
          </Button>
        )}
      />
      <TrainerBatchPicker batchId={id} section="projects" />
      {batches.isLoading ? <Card><ListSkeleton rows={4} label="Loading…" /></Card>
        : batches.isError ? <Card><SectionError title="Couldn't load your batches" error={batches.error} onRetry={() => batches.refetch()} /></Card>
        : batch ? (
          <>
            {batch.status === "CLOSED" && (
              <Alert className="mb-4" data-testid="review-closed-note">
                <Lock />
                <AlertTitle>This batch is closed</AlertTitle>
                <AlertDescription>Submissions and reviews are kept, but reviews can't be changed any more.</AlertDescription>
              </Alert>
            )}
            <SubmissionsList key={String(batch.id)} batchId={batch.id} closed={batch.status === "CLOSED"} />
          </>
        ) : null}
    </div>
  );
}

function SubmissionsList({ batchId, closed }: { batchId: EntityId; closed: boolean }) {
  const list = useProjectSubmissions(batchId);
  const [status, setStatus] = useState<ReviewStatus | "ALL">("ALL");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<EntityId | null>(null);
  const access = BatchAccessState({ error: list.error, home: "/trainer" });

  const rows = list.data ?? [];
  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: rows.length };
    for (const s of REVIEW_STATUSES) c[s] = rows.filter((r) => r.status === s).length;
    return c;
  }, [rows]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => (status === "ALL" || r.status === status) && (!needle || [r.team_code, r.leader_name, r.student_name].some((v) => v?.toLowerCase().includes(needle))));
  }, [rows, status, q]);

  if (access) return access;

  return (
    <Card className="overflow-hidden">
      <div className="space-y-3 border-b p-4">
        <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2" data-testid="status-chips">
          {(["ALL", ...REVIEW_STATUSES] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={status === s}
              onClick={() => setStatus(s)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                status === s ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
              )}
            >
              {s === "ALL" ? "All" : reviewLabel(s)} <span className="ml-1 opacity-80">{list.isSuccess ? counts[s] : ""}</span>
            </button>
          ))}
        </div>
        <label className="relative block sm:max-w-sm">
          <span className="sr-only">Search submissions</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by team code or name" className="pl-8" aria-label="Search submissions" />
        </label>
      </div>

      {list.isLoading ? <ListSkeleton rows={5} label="Loading submissions…" />
        : list.isError ? <SectionError title="Couldn't load the submissions" error={list.error} onRetry={() => list.refetch()} />
        : !rows.length ? <EmptyState title="No submissions yet" description="Submissions from teams and solo students will appear here." />
        : !shown.length ? <EmptyState title="No submissions match" description="Try another status or search." />
        : (
          <div className="overflow-x-auto">
            <Table data-testid="submissions-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Team / student</TableHead>
                  <TableHead>Submitted</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Score</TableHead>
                  <TableHead><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((r) => <SubmissionRow key={String(r.id)} r={r} onOpen={() => setOpenId(r.id)} />)}
              </TableBody>
            </Table>
          </div>
        )}

      <DetailsDrawer id={openId} batchId={batchId} closed={closed} onClose={() => setOpenId(null)} />
    </Card>
  );
}

function SubmissionRow({ r, onOpen }: { r: SubmissionListItem; onOpen: () => void }) {
  const who = r.kind === "TEAM" ? r.team_code ?? "Team" : r.student_name ?? "Student";
  return (
    <TableRow data-testid="submission-row" className="cursor-pointer" onClick={onOpen}>
      <TableCell className="min-w-44">
        <span className="block font-medium">
          {r.kind === "TEAM" ? <span className="font-mono">{r.team_code}</span> : r.student_name}
        </span>
        <span className="block text-xs text-muted-foreground">
          {r.kind === "TEAM" ? `Team · led by ${r.leader_name ?? "—"}` : "Solo"}
        </span>
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {formatDateTime(r.submitted_at)}
        <span className="block text-xs text-muted-foreground">Version {r.version}</span>
      </TableCell>
      <TableCell>
        <div className="flex flex-col items-start gap-1">
          <ReviewStatusBadge status={r.status} />
          {isResubmitted(r) && <span className="text-xs font-medium text-primary" data-testid="resubmitted">Resubmitted — needs review</span>}
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap text-right" data-testid="row-score">{scoreText(r.score)}</TableCell>
      <TableCell className="text-right">
        <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); onOpen(); }} aria-label={`Open the submission from ${who}`}>Open</Button>
      </TableCell>
    </TableRow>
  );
}

function DetailsDrawer({ id, batchId, closed, onClose }: { id: EntityId | null; batchId: EntityId; closed: boolean; onClose: () => void }) {
  const detail = useSubmissionDetail(id ?? undefined);
  const d = detail.data;
  return (
    <Dialog open={id !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent
        className="left-0 top-0 h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 rounded-none border-0 sm:left-auto sm:right-0 sm:w-[36rem] sm:border-l"
        data-testid="submission-drawer"
      >
        <DialogHeader className="border-b">
          <DialogTitle>{d ? (d.kind === "TEAM" ? `Team ${d.team_code ?? ""}` : d.student?.full_name ?? "Solo submission") : "Submission"}</DialogTitle>
          <DialogDescription>{d ? (d.kind === "TEAM" ? "Team submission" : "Solo submission") : "Loading…"}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5 py-4">
          {detail.isLoading ? <ListSkeleton rows={4} label="Loading the submission…" />
            : detail.isError ? <SectionError title="Couldn't load this submission" error={detail.error} onRetry={() => detail.refetch()} />
            : d ? <Details d={d} batchId={batchId} closed={closed} key={`${String(d.id)}-${d.version}`} /> : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Details({ d, batchId, closed }: { d: SubmissionDetail; batchId: EntityId; closed: boolean }) {
  return (
    <>
      <section className="space-y-2" aria-label="Who submitted">
        {d.kind === "TEAM" ? (
          <ul className="divide-y rounded-md border text-sm" aria-label="Team members" data-testid="detail-members">
            {(d.members ?? []).map((m) => (
              <li key={String(m.student_id)} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{m.full_name}</span><span className="block truncate text-xs text-muted-foreground">{m.email}</span></span>
                <Badge variant={m.role === "LEADER" ? "default" : "muted"}>{m.role === "LEADER" ? "Team Leader" : "Member"}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm" data-testid="detail-student"><span className="font-medium">{d.student?.full_name}</span>{d.student?.email && <span className="text-muted-foreground"> · {d.student.email}</span>}</p>
        )}
      </section>

      <section className="space-y-3 rounded-lg border p-4" aria-label="Latest submission" data-testid="detail-latest">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium" data-testid="detail-version">Version {d.version}</span>
          <ReviewStatusBadge status={d.status} />
          {isResubmitted(d) && <span className="text-xs font-medium text-primary">Resubmitted — needs review</span>}
        </div>
        <SubmissionContent v={d} />
        <p className="text-sm text-muted-foreground">Submitted {formatDateTime(d.submitted_at)}{submittedByName(d) ? ` by ${submittedByName(d)}` : ""}</p>
        {(d.feedback || typeof d.score === "number") && (
          <div className="space-y-1 rounded-md bg-muted/60 p-3 text-sm" data-testid="detail-review">
            <p className="font-semibold">Latest review · Score {scoreText(d.score)}</p>
            {d.feedback && <p className="whitespace-pre-line break-words">{d.feedback}</p>}
            {d.reviewed_at && <p className="text-xs text-muted-foreground">Reviewed {formatDateTime(d.reviewed_at)}</p>}
          </div>
        )}
      </section>

      {d.status === "APPROVED" ? (
        <Alert data-testid="review-locked">
          <Lock />
          <AlertTitle>Approved</AlertTitle>
          <AlertDescription>This project is approved and locked. The review can't be changed.</AlertDescription>
        </Alert>
      ) : closed ? (
        <Alert data-testid="review-closed">
          <Lock />
          <AlertTitle>This batch is closed</AlertTitle>
          <AlertDescription>The review can't be changed in a closed batch.</AlertDescription>
        </Alert>
      ) : (
        <ReviewForm d={d} batchId={batchId} />
      )}

      <SubmissionHistory history={d.history} />
    </>
  );
}

type Outcome = "APPROVED" | "NEEDS_CHANGES";

function ReviewForm({ d, batchId }: { d: SubmissionDetail; batchId: EntityId }) {
  const min = typeof d.score_min === "number" ? d.score_min : 0;
  const max = typeof d.score_max === "number" ? d.score_max : 100;
  const schema = useMemo(() => z.object({
    score: z.string().trim().min(1, "Enter a score")
      .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), "Enter a number, with up to 2 decimals")
      .refine((v) => Number(v) >= min && Number(v) <= max, `The score must be between ${min} and ${max}`),
    status: z.enum(["APPROVED", "NEEDS_CHANGES"], { errorMap: () => ({ message: "Choose an outcome" }) }),
    feedback: z.string().max(5000, "Keep the feedback under 5,000 characters"),
  }).superRefine((v, ctx) => {
    if (v.status === "NEEDS_CHANGES" && !v.feedback.trim()) ctx.addIssue({ code: "custom", path: ["feedback"], message: "Tell the student what to change" });
  }), [min, max]);
  type Values = z.infer<typeof schema>;

  // Pre-filled from this version's review; a new version (not reviewed yet) starts empty.
  const reviewed = d.status === "NEEDS_CHANGES" || d.status === "APPROVED";
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      score: reviewed && typeof d.score === "number" ? String(d.score) : "",
      status: (reviewed ? d.status : undefined) as Outcome,
      feedback: reviewed ? d.feedback ?? "" : "",
    },
  });
  const review = useReviewSubmission(batchId);
  const [confirm, setConfirm] = useState<Values | null>(null);
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null);
  const inFlight = useRef(false);
  const outcome = form.watch("status");
  const feedbackLen = form.watch("feedback")?.length ?? 0;

  useEffect(() => { setProblem(null); }, [outcome]);

  const send = async () => {
    if (!confirm || inFlight.current) return;
    inFlight.current = true;
    setProblem(null);
    const input: ReviewInput = { score: Number(confirm.score), feedback: confirm.feedback.trim(), status: confirm.status, version: d.version };
    try {
      await review.mutateAsync({ id: d.id, input });
      toast.success(input.status === "APPROVED" ? "Project approved" : "Changes requested", { description: "The student can see your review now." });
      setConfirm(null);
    } catch (e) {
      setConfirm(null);
      const err = e instanceof ApiError ? e : null;
      const fields = (err?.details as { fields?: Record<string, string> } | undefined)?.fields;
      if (err?.code === "SCORE_OUT_OF_RANGE") form.setError("score", { message: explainProjectError(e).message });
      else if (err?.code === "VALIDATION_ERROR" && fields) {
        for (const [k, msg] of Object.entries(fields)) if (k === "score" || k === "feedback" || k === "status") form.setError(k, { message: msg });
      } else setProblem(explainProjectError(e));
    } finally {
      inFlight.current = false;
    }
  };

  const busy = review.isPending;
  return (
    <form className="space-y-4 rounded-lg border p-4" onSubmit={form.handleSubmit((v) => setConfirm(v))} noValidate aria-label="Review" data-testid="review-form">
      <h3 className="font-medium">Your review of version {d.version}</h3>
      <FormField id="review-outcome" label="Outcome" error={form.formState.errors.status?.message}>
        <Segmented
          id="review-outcome"
          ariaLabel="Outcome"
          options={[{ value: "APPROVED", label: "Approved" }, { value: "NEEDS_CHANGES", label: "Needs changes" }] as const}
          value={outcome ?? ("" as Outcome)}
          onChange={(v) => form.setValue("status", v, { shouldValidate: form.formState.isSubmitted })}
          disabled={busy}
        />
      </FormField>
      <FormField id="review-score" label={`Score (${min}–${max})`} error={form.formState.errors.score?.message} hint="Decimals are allowed, e.g. 78.5">
        <Input id="review-score" inputMode="decimal" className="w-32" disabled={busy} aria-invalid={!!form.formState.errors.score || undefined} {...form.register("score")} />
      </FormField>
      <FormField
        id="review-feedback"
        label={outcome === "NEEDS_CHANGES" ? "Feedback (required)" : "Feedback"}
        error={form.formState.errors.feedback?.message}
        hint={<span data-testid="feedback-counter">{feedbackLen.toLocaleString("en-IN")} / 5,000 characters</span>}
      >
        <Textarea id="review-feedback" rows={5} disabled={busy} aria-invalid={!!form.formState.errors.feedback || undefined} {...form.register("feedback")} />
      </FormField>
      {problem && (
        <Alert variant="destructive" data-testid="review-error">
          <AlertTriangle />
          <AlertTitle>{problem.title}</AlertTitle>
          <AlertDescription>{problem.message}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={busy}>
        {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{busy ? "Saving review…" : "Submit review"}
      </Button>

      <Dialog open={!!confirm} onOpenChange={(o) => { if (!o && !busy) setConfirm(null); }}>
        <DialogContent hideClose={busy} onEscapeKeyDown={(e) => { if (busy) e.preventDefault(); }} onInteractOutside={(e) => { if (busy) e.preventDefault(); }}>
          <DialogHeader>
            <DialogTitle>{confirm?.status === "APPROVED" ? "Approve this project?" : "Ask for changes?"}</DialogTitle>
            <DialogDescription>
              {confirm?.status === "APPROVED"
                ? "Approving locks the project; the student can't resubmit."
                : "The student will see your feedback and can resubmit before the deadline."}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p className="text-sm">Score: <span className="font-medium">{confirm ? scoreText(Number(confirm.score)) : ""}</span></p>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirm(null)} disabled={busy}>Cancel</Button>
            <Button type="button" onClick={() => void send()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : confirm?.status === "NEEDS_CHANGES" ? <RotateCcw aria-hidden="true" /> : null}
              {busy ? "Saving…" : confirm?.status === "APPROVED" ? "Approve" : "Ask for changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
