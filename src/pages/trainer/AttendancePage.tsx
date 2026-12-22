import { useEffect, useMemo, useRef, useState } from "react";
import { useBlocker, useParams, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, AlertTriangle, CalendarPlus, Check, Loader2, Lock, Save, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useCreateSession, useSaveAttendance, useSession, useSessions } from "@/api/trainer";
import type { ApiError } from "@/api/client";
import { ErrorCode } from "@/api/errorCodes";
import type { EntityId } from "@/types/admin";
import type { AttendanceSession, AttendanceStatus } from "@/types/learning";
import { formatDate } from "@/lib/catalog";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BatchAccessState, ListSkeleton, SectionError } from "@/components/learning/shared";
import { TrainerBatchPicker, useTrainerBatch } from "./TrainerBatchPicker";

/** Today as YYYY-MM-DD in the trainer's own time zone. */
function today() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const sessionSchema = z.object({
  date: z.string().min(1, "Pick a date").refine((d) => d <= today(), "The date can't be in the future"),
  topic: z.string().trim().min(1, "Enter the topic").max(200, "Keep it under 200 characters"),
});
type SessionValues = z.infer<typeof sessionSchema>;

type Draft = Record<string, AttendanceStatus | null>;
const sameDraft = (a: Draft, b: Draft) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => (a[k] ?? null) === (b[k] ?? null));
};

/**
 * ELAM-22 · T27 — Attendance at /trainer/batches/:id/attendance (ELAM-66 layout, ELAM-67 batch and session,
 * ELAM-224 student list, ELAM-225 marking, ELAM-226 APIs, ELAM-227 states).
 * The open session is kept in the URL (?session=). Unsaved marks block leaving, switching session or batch.
 */
export function AttendancePage() {
  const { id = "" } = useParams();
  const [sp, setSp] = useSearchParams();
  const sessionId = sp.get("session") ?? undefined;
  const { batch } = useTrainerBatch(id);
  const sessions = useSessions(id);
  const closed = batch?.status === "CLOSED";

  const openSession = (sid: EntityId) => setSp({ session: String(sid) });

  if (sessions.isError) {
    const access = BatchAccessState({ error: sessions.error, home: "/trainer" });
    if (access) return access;
  }

  const sorted = [...(sessions.data ?? [])].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div>
      <PageHeader title="Attendance" description="Create a session for each class, then mark who was there." />
      <TrainerBatchPicker batchId={id} section="attendance" />

      {closed && (
        <Alert variant="warning" className="mb-4" data-testid="closed-note">
          <Lock />
          <AlertTitle>This batch is closed</AlertTitle>
          <AlertDescription>Attendance can be viewed but not changed.</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="space-y-4">
          <NewSessionForm batchId={id} disabled={closed} sessions={sorted} onOpen={openSession} />
          <Card>
            <h2 className="border-b px-4 py-3 text-sm font-semibold">Sessions</h2>
            {sessions.isLoading ? (
              <ListSkeleton label="Loading sessions…" />
            ) : sessions.isError ? (
              <SectionError title="Couldn't load sessions" error={sessions.error} onRetry={() => sessions.refetch()} />
            ) : sorted.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No sessions yet. {closed ? "" : "Create the first one above."}</p>
            ) : (
              <ul className="max-h-96 divide-y overflow-y-auto" aria-label="Sessions">
                {sorted.map((s) => {
                  const selected = String(s.id) === sessionId;
                  return (
                    <li key={String(s.id)}>
                      <button
                        type="button"
                        onClick={() => openSession(s.id)}
                        aria-current={selected || undefined}
                        className={cn("w-full px-4 py-2.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none", selected && "bg-accent font-medium")}
                      >
                        <div>{formatDate(s.date)}</div>
                        <div className="truncate text-xs text-muted-foreground">{s.topic}</div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        {sessionId ? (
          <SessionPanel key={sessionId} batchId={id} sessionId={sessionId} readOnly={closed} />
        ) : (
          <Card><EmptyState title="Pick a session" description={closed ? "Choose a session to see who was there." : "Choose a session from the list, or create a new one."} /></Card>
        )}
      </div>
    </div>
  );
}

function NewSessionForm({ batchId, disabled, sessions, onOpen }: { batchId: EntityId; disabled: boolean; sessions: AttendanceSession[]; onOpen: (id: EntityId) => void }) {
  const create = useCreateSession(batchId);
  const [duplicate, setDuplicate] = useState<{ id?: EntityId; date: string } | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<SessionValues>({
    resolver: zodResolver(sessionSchema),
    defaultValues: { date: today(), topic: "" },
  });

  const onSubmit = async (v: SessionValues) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setDuplicate(null);
    setServerError(null);
    try {
      const s = await create.mutateAsync({ date: v.date, topic: v.topic });
      toast.success(`Session for ${formatDate(s.date)} created`);
      reset({ date: today(), topic: "" });
      onOpen(s.id);
    } catch (e) {
      const err = e as ApiError;
      if (err.code === ErrorCode.DUPLICATE_SESSION || err.code === ErrorCode.DUPLICATE_ATTENDANCE_DATE) {
        const fromServer = err.details?.session_id as EntityId | undefined;
        setDuplicate({ id: fromServer ?? sessions.find((s) => s.date.slice(0, 10) === v.date)?.id, date: v.date });
      } else {
        setServerError(err.message);
      }
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <Card>
      <h2 className="border-b px-4 py-3 text-sm font-semibold">New session</h2>
      <CardContent className="pt-4">
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <fieldset disabled={disabled || create.isPending} className="space-y-3">
            {duplicate && (
              <Alert variant="warning">
                <AlertTriangle />
                <AlertTitle>A session already exists for this date</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>There's already a session on {formatDate(duplicate.date)}. Open it to update its attendance.</p>
                  {duplicate.id !== undefined && (
                    <Button type="button" size="sm" variant="outline" onClick={() => { onOpen(duplicate.id!); setDuplicate(null); }}>Open it</Button>
                  )}
                </AlertDescription>
              </Alert>
            )}
            {serverError && <Alert variant="destructive"><AlertCircle /><AlertDescription>{serverError}</AlertDescription></Alert>}
            <FormField id="session-date" label="Date" error={errors.date?.message}>
              <Input id="session-date" type="date" max={today()} aria-invalid={!!errors.date} {...register("date")} />
            </FormField>
            <FormField id="session-topic" label="Topic" error={errors.topic?.message}>
              <Input id="session-topic" maxLength={200} placeholder="e.g. Introduction to solar energy" aria-invalid={!!errors.topic} {...register("topic")} />
            </FormField>
            <Button type="submit" className="w-full">
              {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CalendarPlus aria-hidden="true" />}
              {create.isPending ? "Creating…" : "Create session"}
            </Button>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  );
}

function SessionPanel({ batchId, sessionId, readOnly }: { batchId: EntityId; sessionId: EntityId; readOnly: boolean }) {
  const detail = useSession(sessionId);
  const save = useSaveAttendance(batchId);
  const [draft, setDraft] = useState<Draft>({});
  const [query, setQuery] = useState("");
  const inFlight = useRef(false);

  const saved = useMemo<Draft>(
    () => Object.fromEntries((detail.data?.students ?? []).map((s) => [String(s.student_id), s.status])),
    [detail.data],
  );
  // Follow the server's copy (first load, after saving) only while the trainer has no unsaved marks,
  // so a background refetch (e.g. on window focus) never wipes their changes.
  const prevSaved = useRef<Draft | null>(null);
  useEffect(() => {
    const prev = prevSaved.current;
    prevSaved.current = saved;
    setDraft((d) => (!prev || sameDraft(d, prev) ? saved : d));
  }, [saved]);

  const students = detail.data?.students ?? [];
  const dirty = students.some((s) => (draft[String(s.student_id)] ?? null) !== (saved[String(s.student_id)] ?? null));
  // No prompt while a save is in flight: it finishes even if the trainer moves on.
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirty && !save.isPending && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (detail.isLoading) return <Card><ListSkeleton rows={5} label="Loading session…" /></Card>;
  if (detail.isError || !detail.data) {
    const notFound = (detail.error as ApiError | null)?.status === 404;
    return (
      <Card>
        {notFound
          ? <EmptyState title="Session not found" description="It may have been removed. Pick another session." />
          : <SectionError title="Couldn't load this session" error={detail.error} onRetry={() => detail.refetch()} />}
      </Card>
    );
  }

  const s = detail.data;
  const q = query.trim().toLowerCase();
  const shown = students.filter((st) => !q || `${st.full_name} ${st.email}`.toLowerCase().includes(q));
  // Counts of the marks on screen (the trainer's own unsaved choices), not server statistics.
  const marks = students.map((st) => draft[String(st.student_id)] ?? null);
  const present = marks.filter((m) => m === "PRESENT").length;
  const absent = marks.filter((m) => m === "ABSENT").length;
  const unmarked = marks.length - present - absent;

  const setAll = (status: AttendanceStatus) => setDraft(Object.fromEntries(students.map((st) => [String(st.student_id), status])));
  const setOne = (sid: EntityId, status: AttendanceStatus) => setDraft((d) => ({ ...d, [String(sid)]: status }));

  const onSave = async () => {
    if (inFlight.current || readOnly) return;
    inFlight.current = true;
    const records = students.flatMap((st) => {
      const status = draft[String(st.student_id)];
      return status ? [{ student_id: st.student_id, status }] : [];
    });
    try {
      await save.mutateAsync({ sessionId, records });
      toast.success("Attendance saved");
    } catch (e) {
      toast.error((e as ApiError).message || "Couldn't save attendance. Try again.");
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <Card className="min-w-0" data-testid="session-panel">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4">
        <div className="min-w-0">
          <h2 className="font-semibold">{formatDate(s.date)}</h2>
          <p className="break-words text-sm text-muted-foreground">{s.topic}</p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs" aria-live="polite" data-testid="attendance-counts">
          <Badge variant="success">Present {present}</Badge>
          <Badge variant="destructive">Absent {absent}</Badge>
          <Badge variant="muted">Not marked {unmarked}</Badge>
        </div>
      </div>

      {students.length === 0 ? (
        <EmptyState title="No students in this batch yet" description="Students appear here once they're imported into the batch." />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or email" aria-label="Search students" className="pl-8" />
            </div>
            <Button variant="outline" size="sm" onClick={() => setAll("PRESENT")} disabled={readOnly || save.isPending}><Check aria-hidden="true" /> Mark all present</Button>
            <Button variant="outline" size="sm" onClick={() => setAll("ABSENT")} disabled={readOnly || save.isPending}><X aria-hidden="true" /> Mark all absent</Button>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Mark</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.length === 0 ? (
                <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">No students match.</TableCell></TableRow>
              ) : shown.map((st) => {
                const status = draft[String(st.student_id)] ?? null;
                return (
                  <TableRow key={String(st.student_id)} data-testid="attendance-row">
                    <TableCell className="min-w-44">
                      <div className="font-medium">{st.full_name}</div>
                      <div className="break-all text-xs text-muted-foreground">{st.email}</div>
                    </TableCell>
                    <TableCell>
                      {status === "PRESENT" ? <Badge variant="success">Present</Badge> : status === "ABSENT" ? <Badge variant="destructive">Absent</Badge> : <Badge variant="muted">Not marked</Badge>}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1" role="group" aria-label={`Attendance for ${st.full_name}`}>
                        {(["PRESENT", "ABSENT"] as const).map((v) => (
                          <button
                            key={v}
                            type="button"
                            aria-pressed={status === v}
                            disabled={readOnly || save.isPending}
                            onClick={() => setOne(st.student_id, v)}
                            className={cn(
                              "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
                              status === v ? (v === "PRESENT" ? "border-success bg-success text-white" : "border-destructive bg-destructive text-white") : "bg-background hover:bg-accent",
                            )}
                          >
                            {v === "PRESENT" ? "Present" : "Absent"}
                          </button>
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center justify-end gap-3 border-t p-3">
            {dirty && <span className="text-sm text-muted-foreground" data-testid="unsaved-note">You have unsaved changes.</span>}
            <Button onClick={onSave} disabled={readOnly || save.isPending || !dirty}>
              {save.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
              {save.isPending ? "Saving…" : "Save attendance"}
            </Button>
          </div>
        </>
      )}

      <Dialog open={blocker.state === "blocked"} onOpenChange={(o) => { if (!o && blocker.state === "blocked") blocker.reset(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave without saving?</DialogTitle>
            <DialogDescription>Your attendance marks for this session haven't been saved. If you leave now, they'll be lost.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => blocker.state === "blocked" && blocker.reset()} autoFocus>Stay and save</Button>
            <Button variant="destructive" onClick={() => blocker.state === "blocked" && blocker.proceed()}>Leave without saving</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
