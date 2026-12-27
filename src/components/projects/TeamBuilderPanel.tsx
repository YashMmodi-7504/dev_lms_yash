import { useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Crown, Info, Loader2, Search, UserMinus, Users, User as UserIcon } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import {
  explainProjectError, getParticipationOptions, ProjectError, projectKeys, SOLO_TURNED_OFF, useAvailableStudents, useCreateTeam,
  useRegisterSolo, useRemoveMember, withPlainMessage, type ParticipationOptions,
} from "@/api/projects";
import type { EntityId } from "@/types/admin";
import type { MyTeam, ProjectRules, Team, TeamMember } from "@/types/projects";
import { ConfirmActionDialog } from "@/components/admin/ConfirmActionDialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { ListSkeleton, SectionError } from "@/components/learning/shared";
import { cn } from "@/lib/utils";

/**
 * ELAM-27 · T40 — Team or solo participation (ELAM-76, 77, 303–308; API ELAM-26).
 * What shows comes from getParticipationOptions() (the server's solo_allowed / team_allowed — trainer Solo permission,
 * API_CONTRACT §2.16): Solo only → "Participate solo"; Team only → the team builder (plus a quiet note when the
 * program allows both but the trainer hasn't opened Solo); both → a choice. A student already registered Solo always
 * keeps the Solo view, even if the trainer later turns Solo off.
 * The server has the final say on every rule (team size, who is free, deadlines); errors are shown in plain words.
 */
export function TeamBuilderPanel({
  batchId, rules, myTeam, meId, locked, lockReason,
}: {
  batchId: EntityId;
  rules: ProjectRules;
  myTeam: MyTeam;
  meId: EntityId | undefined;
  /** True when the batch is closed or the deadline has passed: registration actions are hidden. */
  locked: boolean;
  lockReason?: string | null;
}) {
  if (myTeam.mode === "TEAM" && myTeam.team) return <TeamCard batchId={batchId} team={myTeam.team} meId={meId} locked={locked} />;
  if (myTeam.mode === "SOLO") {
    return (
      <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-4" data-testid="solo-registered">
        <UserIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <p className="font-medium">You're participating solo</p>
          <p className="text-sm text-muted-foreground">You'll submit the project yourself.</p>
        </div>
      </div>
    );
  }
  if (locked) {
    return (
      <Alert data-testid="participation-locked">
        <AlertTriangle />
        <AlertTitle>Registration is closed</AlertTitle>
        <AlertDescription>{lockReason ?? "You can no longer join a team or register solo for this project."}</AlertDescription>
      </Alert>
    );
  }
  return <Register batchId={batchId} rules={rules} options={getParticipationOptions(rules, myTeam)} />;
}

function Register({ batchId, rules, options }: { batchId: EntityId; rules: ProjectRules; options: ParticipationOptions }) {
  const [choice, setChoice] = useState<"SOLO" | "TEAM">(options.team ? "TEAM" : "SOLO");
  const both = options.solo && options.team;
  const mode = both ? choice : options.solo ? "SOLO" : "TEAM";
  if (!options.solo && !options.team) {
    return (
      <Alert data-testid="participation-unavailable">
        <Info />
        <AlertTitle>Registration isn't open</AlertTitle>
        <AlertDescription>Neither solo nor team participation is open for this batch right now. Talk to your trainer.</AlertDescription>
      </Alert>
    );
  }
  return (
    <div className="space-y-4">
      {options.soloOffByTrainer && options.team && (
        <div className="flex items-start gap-2 rounded-md bg-muted/50 p-3 text-sm text-muted-foreground" data-testid="solo-off-note">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>Solo participation isn't enabled for this batch. Talk to your trainer if you need to work alone.</p>
        </div>
      )}
      {both && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium" id="mode-choice-label">How do you want to take part?</p>
          <Segmented
            ariaLabel="How do you want to take part?"
            options={[{ value: "TEAM", label: "Create a team" }, { value: "SOLO", label: "Participate solo" }] as const}
            value={choice}
            onChange={setChoice}
          />
        </div>
      )}
      {mode === "SOLO" ? <SoloRegister batchId={batchId} trainerControlled={rules.project_mode === "BOTH"} /> : <TeamCreate batchId={batchId} maxSize={rules.max_team_size} />}
    </div>
  );
}

/** `trainerControlled`: a BOTH program, where the trainer opens or closes Solo (so a refusal means they turned it off). */
function SoloRegister({ batchId, trainerControlled }: { batchId: EntityId; trainerControlled: boolean }) {
  const [open, setOpen] = useState(false);
  const solo = useRegisterSolo(batchId);
  const qc = useQueryClient();
  const register = async () => {
    try {
      return await solo.mutateAsync(undefined);
    } catch (e) {
      // The trainer turned Solo off after this page loaded: say so, reload what the student may choose, close the dialog.
      if (trainerControlled && e instanceof ApiError && e.code === ProjectError.SOLO_NOT_ALLOWED) {
        setOpen(false);
        toast.error(SOLO_TURNED_OFF);
        void qc.invalidateQueries({ queryKey: projectKeys.myTeam(batchId) });
        void qc.invalidateQueries({ queryKey: projectKeys.enrollments });
      }
      return withPlainMessage(e);
    }
  };
  return (
    <div className="space-y-3 rounded-lg border p-4" data-testid="solo-option">
      <div>
        <p className="font-medium">Participate solo</p>
        <p className="text-sm text-muted-foreground">You'll work on the project on your own and submit it yourself. You can't join a team afterwards.</p>
      </div>
      <Button type="button" onClick={() => setOpen(true)}>
        <UserIcon aria-hidden="true" /> Participate solo
      </Button>
      <ConfirmActionDialog
        open={open}
        onOpenChange={setOpen}
        title="Participate solo?"
        description={<p>You'll work on this project on your own. You won't be able to join or create a team afterwards.</p>}
        confirmLabel="Yes, participate solo"
        entityLabel="project"
        onConfirm={register}
        successMessage="You're registered solo"
      />
    </div>
  );
}

function TeamCreate({ batchId, maxSize }: { batchId: EntityId; maxSize: number | null }) {
  const students = useAvailableStudents(batchId);
  const create = useCreateTeam(batchId);
  const [selected, setSelected] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null);
  const inFlight = useRef(false);

  const list = students.data ?? [];
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? list.filter((s) => s.full_name.toLowerCase().includes(needle) || s.email.toLowerCase().includes(needle)) : list;
  }, [list, q]);
  const count = selected.length + 1; // the leader (you) counts
  const full = maxSize != null && count >= maxSize;
  const over = maxSize != null && count > maxSize;

  const toggle = (id: string) => {
    setProblem(null);
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : full ? cur : [...cur, id]));
  };

  const submit = async () => {
    if (inFlight.current || !selected.length || over) return;
    inFlight.current = true;
    setProblem(null);
    try {
      await create.mutateAsync(selected);
      toast.success("Team created", { description: "You're the Team Leader." });
    } catch (e) {
      setProblem(explainProjectError(e)); // the selection is kept
      void students.refetch();
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-4" data-testid="team-builder">
      <div>
        <p className="font-medium">Create a team</p>
        <p className="text-sm text-muted-foreground">Pick batchmates who aren't in a team yet. You'll be the Team Leader.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn("text-sm font-medium", over && "text-destructive")} data-testid="team-count" aria-live="polite">
          {maxSize != null ? `${count} of ${maxSize} members (including you)` : `${count} members (including you)`}
        </p>
        {full && !over && <span className="text-xs text-muted-foreground">Your team is full.</span>}
      </div>
      <label className="relative block">
        <span className="sr-only">Search batchmates</span>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email" className="pl-8" aria-label="Search batchmates" />
      </label>

      {students.isLoading ? (
        <ListSkeleton rows={3} label="Loading batchmates…" />
      ) : students.isError ? (
        <SectionError title="Couldn't load your batchmates" error={students.error} onRetry={() => students.refetch()} />
      ) : !list.length ? (
        <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground" data-testid="no-available">Everyone else in this batch is already in a team or participating solo.</p>
      ) : !shown.length ? (
        <p className="p-3 text-sm text-muted-foreground">No batchmates match "{q}".</p>
      ) : (
        <ul className="max-h-72 divide-y overflow-y-auto rounded-md border" aria-label="Available batchmates" data-testid="available-list">
          {shown.map((s) => {
            const id = String(s.student_id);
            const on = selected.includes(id);
            const blocked = !on && full;
            return (
              <li key={id}>
                <label className={cn("flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm", blocked && "cursor-not-allowed opacity-60", on && "bg-primary/5")}>
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-[var(--color-primary)]"
                    checked={on}
                    disabled={blocked || create.isPending}
                    onChange={() => toggle(id)}
                    aria-label={`Add ${s.full_name}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{s.full_name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{s.email}</span>
                  </span>
                  {on && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {problem && (
        <Alert variant="destructive" data-testid="team-error">
          <AlertTriangle />
          <AlertTitle>{problem.title}</AlertTitle>
          <AlertDescription>{problem.message}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={submit} disabled={!selected.length || over || create.isPending}>
          {create.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Users aria-hidden="true" />}
          {create.isPending ? "Creating team…" : "Create team"}
        </Button>
        {!selected.length && <span className="text-xs text-muted-foreground">Pick at least one batchmate.</span>}
      </div>
    </div>
  );
}

function TeamCard({ batchId, team, meId, locked }: { batchId: EntityId; team: Team; meId: EntityId | undefined; locked: boolean }) {
  const isLeader = meId !== undefined && String(team.leader_id) === String(meId);
  const remove = useRemoveMember(batchId);
  const [target, setTarget] = useState<TeamMember | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(team.team_code);
      toast.success("Team code copied");
    } catch {
      toast.error("Couldn't copy", { description: "Select the code and copy it yourself." });
    }
  };

  return (
    <div className="space-y-4" data-testid="team-card">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 p-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Team code</p>
          <p className="break-all font-mono text-2xl font-semibold" data-testid="team-code">{team.team_code}</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={copy} aria-label={`Copy team code ${team.team_code}`}>
          <Copy aria-hidden="true" /> Copy
        </Button>
      </div>
      {isLeader
        ? <p className="flex items-center gap-2 text-sm font-medium" data-testid="leader-note"><Crown className="size-4 text-primary" aria-hidden="true" /> You are the Team Leader</p>
        : <p className="text-sm text-muted-foreground" data-testid="member-note">You're a member of this team.</p>}
      <ul className="divide-y rounded-md border" aria-label="Team members" data-testid="team-members">
        {team.members.map((m) => {
          const self = meId !== undefined && String(m.student_id) === String(meId);
          return (
            <li key={String(m.student_id)} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm" data-testid="team-member">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{m.full_name}{self && " (you)"}</span>
                <span className="block truncate text-xs text-muted-foreground">{m.email}</span>
              </span>
              <Badge variant={m.role === "LEADER" ? "default" : "muted"}>{m.role === "LEADER" ? "Team Leader" : "Member"}</Badge>
              {isLeader && !self && m.role !== "LEADER" && !locked && (
                <Button type="button" size="sm" variant="ghost" onClick={() => setTarget(m)} aria-label={`Remove ${m.full_name}`}>
                  <UserMinus aria-hidden="true" /> Remove
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmActionDialog
        open={!!target}
        onOpenChange={(o) => { if (!o) setTarget(null); }}
        title={`Remove ${target?.full_name ?? "this member"}?`}
        description={<p>They'll leave team {team.team_code} and can join another team or participate solo.</p>}
        confirmLabel="Remove member"
        tone="destructive"
        entityLabel="team member"
        onConfirm={() => (target ? remove.mutateAsync({ teamId: team.id, studentId: target.student_id }).catch(withPlainMessage) : Promise.resolve())}
        successMessage="Member removed"
      />
    </div>
  );
}
