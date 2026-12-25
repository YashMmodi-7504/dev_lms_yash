import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Building2, CalendarDays, ChevronRight, GraduationCap, Layers, Search, SearchX, UserRound, Users } from "lucide-react";
import { useInstitutions, usePrograms, useProgramBatches } from "@/api/admin";
import { useBatchRoster } from "@/api/users";
import type { ApiError } from "@/api/client";
import type { Batch, EntityId, Institution, Program } from "@/types/admin";
import type { User } from "@/types/users";
import { BatchStatusPill, InfoList, ListSkeleton, SectionError } from "@/components/learning/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/catalog";
import { InviteBadge, UserStatusBadges } from "./UserBadges";
import type { useUserActions } from "./UserActions";

/** URL keys of the browse position. Cleared when switching back to All Users. */
export const BROWSE_KEYS = ["view", "program", "institution", "batch"] as const;

type Actions = ReturnType<typeof useUserActions>;
const same = (a: unknown, b: unknown) => String(a) === String(b);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isNotFound = (e: unknown) => (e as ApiError | null)?.status === 404;

/** Builds a browse URL. Only the levels given are kept, so a link always points one clear place. */
function browseHref(level: { program?: EntityId; institution?: EntityId; batch?: EntityId } = {}) {
  const p = new URLSearchParams({ view: "browse" });
  if (level.program !== undefined) p.set("program", String(level.program));
  if (level.institution !== undefined) p.set("institution", String(level.institution));
  if (level.batch !== undefined) p.set("batch", String(level.batch));
  return `/admin/users?${p.toString()}`;
}

/**
 * ELAM-139 "Browse by Program" mode (ELAM-321–324): Programs › Institutions › Batches › roster.
 * No search, filters or paging at the hierarchy levels; the roster has its own name/email search.
 * Every value is shown as the server sent it. Each level has its own loading, empty, error and not-found state.
 */
export function BrowseByProgram({ actions, onView }: { actions: Actions; onView: (u: User) => void }) {
  const [sp] = useSearchParams();
  const programId = sp.get("program") || undefined;
  const institutionId = sp.get("institution") || undefined;
  const batchId = sp.get("batch") || undefined;

  const programs = usePrograms();
  const institutions = useInstitutions();
  const batches = useProgramBatches(programId);

  const program = programs.data?.find((p) => same(p.id, programId));
  const institution = institutions.data?.find((i) => same(i.id, institutionId));
  const batchFromList = batches.data?.find((b) => same(b.id, batchId));

  const crumbs: { label: string; href?: string }[] = [{ label: "Users", href: programId ? browseHref() : undefined }];
  if (programId) crumbs.push({ label: program?.name ?? "Program", href: institutionId ? browseHref({ program: programId }) : undefined });
  if (programId && institutionId) {
    crumbs.push({
      label: institution?.name ?? batches.data?.find((b) => same(b.institution_id, institutionId))?.institution_name ?? "Institution",
      href: batchId ? browseHref({ program: programId, institution: institutionId }) : undefined,
    });
  }
  if (programId && institutionId && batchId) crumbs.push({ label: batchFromList?.batch_code ?? "Batch" });

  let level: ReactNode;
  if (!programId) level = <ProgramsLevel query={programs} />;
  else if (!institutionId) level = <InstitutionsLevel programId={programId} programs={programs} batches={batches} institutions={institutions} />;
  else if (!batchId) level = <BatchesLevel programId={programId} institutionId={institutionId} programs={programs} batches={batches} institutions={institutions} />;
  else level = <RosterLevel programId={programId} institutionId={institutionId} batchId={batchId} actions={actions} onView={onView} />;

  return (
    <div data-testid="browse-by-program">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex flex-wrap items-center gap-1 text-sm" data-testid="browse-breadcrumbs">
            {crumbs.map((c, i) => (
              <li key={i} className="flex min-w-0 items-center gap-1">
                {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                {c.href ? (
                  <Link to={c.href} className="break-words text-primary underline-offset-4 hover:underline">{c.label}</Link>
                ) : (
                  <span aria-current="page" className="break-words font-medium">{c.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
        <Link to="/admin/users" className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline">
          <ArrowLeft className="size-3.5" aria-hidden="true" /> Back to All Users
        </Link>
      </div>
      {level}
    </div>
  );
}

// ---------- shared bits ----------
type Query<T> = { data?: T; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };

function NotFound({ title, description, up, upLabel }: { title: string; description: string; up: string; upLabel: string }) {
  return (
    <Card className="flex flex-col items-center gap-2 px-4 py-12 text-center" data-testid="browse-not-found">
      <SearchX className="size-8 text-muted-foreground" aria-hidden="true" />
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
      <Button asChild variant="outline" className="mt-2"><Link to={up}>{upLabel}</Link></Button>
    </Card>
  );
}

function LevelTitle({ children, count }: { children: ReactNode; count?: string }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-lg font-semibold tracking-tight">{children}</h2>
      {count && <p className="text-sm text-muted-foreground">{count}</p>}
    </div>
  );
}

function CardGrid({ children, testid }: { children: ReactNode; testid: string }) {
  return <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid={testid}>{children}</ul>;
}

/** A whole card that opens the next level. */
function LinkCard({ to, label, testid, children }: { to: string; label: string; testid: string; children: ReactNode }) {
  return (
    <li data-testid={testid}>
      <Link
        to={to}
        aria-label={label}
        className="group block h-full rounded-xl border bg-card p-4 shadow-sm transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {children}
      </Link>
    </li>
  );
}

function Fact({ icon: Icon, children }: { icon: typeof Users; children: ReactNode }) {
  return (
    <p className="flex min-w-0 items-start gap-1.5 text-sm text-muted-foreground">
      <Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

const Skeleton = ({ label }: { label: string }) => <Card><ListSkeleton rows={4} label={label} /></Card>;

// ---------- ELAM-321 Programs ----------
function ProgramsLevel({ query }: { query: Query<Program[]> }) {
  if (query.isLoading) return <Skeleton label="Loading programs…" />;
  if (query.isError) return <Card><SectionError title="Couldn't load programs" error={query.error} onRetry={() => query.refetch()} /></Card>;
  const list = query.data ?? [];
  if (!list.length) return <Card><EmptyState title="No programs yet" description="Programs you add under Programs show up here." /></Card>;
  return (
    <section aria-labelledby="browse-programs-title">
      <LevelTitle count={plural(list.length, "program")}><span id="browse-programs-title">Programs</span></LevelTitle>
      <CardGrid testid="program-cards">
        {list.map((p) => {
          const archived = p.status === "ARCHIVED";
          const counts = [
            typeof p.institution_count === "number" ? plural(p.institution_count, "institution") : null,
            typeof p.batch_count === "number" ? plural(p.batch_count, "batch", "batches") : null,
          ].filter(Boolean).join(" · ");
          return (
            <LinkCard key={String(p.id)} to={browseHref({ program: p.id })} label={`Open ${p.name}${archived ? " (archived)" : ""}`} testid="program-card">
              <div className="flex items-start justify-between gap-2">
                <h3 className="min-w-0 break-words font-medium group-hover:text-primary">{p.name}</h3>
                {archived ? <Badge variant="muted">Archived</Badge> : <Badge variant="success">Active</Badge>}
              </div>
              <div className="mt-2 space-y-1">
                {p.sponsor && <Fact icon={Building2}>Sponsor: {p.sponsor}</Fact>}
                {counts && <Fact icon={Layers}><span data-testid="program-counts">{counts}</span></Fact>}
              </div>
            </LinkCard>
          );
        })}
      </CardGrid>
    </section>
  );
}

// ---------- ELAM-322 Institutions ----------
interface LevelProps {
  programId: string;
  programs: Query<Program[]>;
  batches: Query<Batch[]>;
  institutions: Query<Institution[]>;
}

/** Shared loading / error / not-found for the levels under a program. Returns null when the level can render. */
function programGate({ programId, programs, batches, institutions }: LevelProps, label: string): ReactNode | null {
  if (programs.isLoading || batches.isLoading || institutions.isLoading) return <Skeleton label={label} />;
  if (programs.isError) return <Card><SectionError title="Couldn't load programs" error={programs.error} onRetry={() => programs.refetch()} /></Card>;
  if (!programs.data?.some((p) => same(p.id, programId))) {
    return <NotFound title="Program not found" description="This program doesn't exist, or it may have been removed." up={browseHref()} upLabel="Back to programs" />;
  }
  if (batches.isError) return <Card><SectionError title="Couldn't load this program's batches" error={batches.error} onRetry={() => batches.refetch()} /></Card>;
  if (institutions.isError) return <Card><SectionError title="Couldn't load institutions" error={institutions.error} onRetry={() => institutions.refetch()} /></Card>;
  return null;
}

function InstitutionsLevel(props: LevelProps) {
  const gate = programGate(props, "Loading institutions…");
  const program = props.programs.data?.find((p) => same(p.id, props.programId));
  /** The program's institutions, taken from its batches (assumed: there is no institutions-by-program endpoint). */
  const rows = useMemo(() => {
    const byInst = new Map<string, { id: EntityId; name: string; batchCount: number }>();
    for (const b of props.batches.data ?? []) {
      const key = String(b.institution_id);
      const row = byInst.get(key) ?? { id: b.institution_id, name: b.institution_name, batchCount: 0 };
      row.batchCount += 1;
      byInst.set(key, row);
    }
    return [...byInst.values()].map((r) => ({ ...r, details: props.institutions.data?.find((i) => same(i.id, r.id)) }));
  }, [props.batches.data, props.institutions.data]);

  if (gate) return gate;
  if (!rows.length) {
    return <Card><EmptyState title="No institutions in this program yet" description="Institutions appear here once a batch is created for this program." /></Card>;
  }
  return (
    <section aria-labelledby="browse-institutions-title">
      <LevelTitle count={plural(rows.length, "institution")}>
        <span id="browse-institutions-title">Institutions in {program?.name}</span>
      </LevelTitle>
      <CardGrid testid="institution-cards">
        {rows.map((r) => {
          const name = r.details?.name ?? r.name;
          const place = [r.details?.district, r.details?.state].filter(Boolean).join(", ");
          return (
            <LinkCard key={String(r.id)} to={browseHref({ program: props.programId, institution: r.id })} label={`Open ${name}`} testid="institution-card">
              <div className="flex items-start justify-between gap-2">
                <h3 className="min-w-0 break-words font-medium group-hover:text-primary">{name}</h3>
                {r.details?.status === "ARCHIVED" && <Badge variant="muted">Archived</Badge>}
              </div>
              <div className="mt-2 space-y-1">
                {r.details?.code && <Fact icon={Building2}>Code: {r.details.code}</Fact>}
                {place && <Fact icon={Building2}>{place}</Fact>}
                <Fact icon={Layers}><span data-testid="institution-batch-count">{plural(r.batchCount, "batch", "batches")} in this program</span></Fact>
              </div>
            </LinkCard>
          );
        })}
      </CardGrid>
    </section>
  );
}

// ---------- ELAM-323 Batches ----------
function BatchesLevel(props: LevelProps & { institutionId: string }) {
  const gate = programGate(props, "Loading batches…");
  if (gate) return gate;
  const program = props.programs.data?.find((p) => same(p.id, props.programId));
  const institution = props.institutions.data?.find((i) => same(i.id, props.institutionId));
  const list = (props.batches.data ?? []).filter((b) => same(b.institution_id, props.institutionId));
  if (!institution && !list.length) {
    return (
      <NotFound
        title="Institution not found"
        description="This institution doesn't exist, or it may have been removed."
        up={browseHref({ program: props.programId })}
        upLabel="Back to institutions"
      />
    );
  }
  const name = institution?.name ?? list[0]?.institution_name;
  if (!list.length) {
    return <Card><EmptyState title="No batches here yet" description={`${name} has no batches in ${program?.name}.`} /></Card>;
  }
  return (
    <section aria-labelledby="browse-batches-title">
      <LevelTitle count={plural(list.length, "batch", "batches")}>
        <span id="browse-batches-title">Batches at {name}</span>
      </LevelTitle>
      <CardGrid testid="batch-cards">
        {list.map((b) => (
          <LinkCard key={String(b.id)} to={browseHref({ program: props.programId, institution: props.institutionId, batch: b.id })} label={`Open batch ${b.batch_code}`} testid="batch-card">
            <div className="flex items-start justify-between gap-2">
              <h3 className="min-w-0 break-all font-medium group-hover:text-primary">{b.batch_code}</h3>
              <BatchStatusPill status={b.status} />
            </div>
            <div className="mt-2 space-y-1">
              <Fact icon={GraduationCap}>{b.course_title}</Fact>
              <Fact icon={CalendarDays}>{formatDate(b.start_date)} – {formatDate(b.end_date)}</Fact>
              <Fact icon={UserRound}>Trainer: {b.trainer_name}</Fact>
              <Fact icon={Users}><span data-testid="batch-student-count">{plural(b.student_count, "student")}</span></Fact>
            </div>
          </LinkCard>
        ))}
      </CardGrid>
    </section>
  );
}

// ---------- ELAM-324 Roster ----------
function RosterLevel({ programId, institutionId, batchId, actions, onView }: { programId: string; institutionId: string; batchId: string; actions: Actions; onView: (u: User) => void }) {
  const roster = useBatchRoster(batchId);
  const [text, setText] = useState("");
  const up = browseHref({ program: programId, institution: institutionId });

  if (roster.isLoading) return <Skeleton label="Loading the roster…" />;
  const data = roster.data;
  // A batch that doesn't exist, or that isn't in the program and institution in the URL, is "not found".
  if (isNotFound(roster.error) || (data && (!same(data.batch.program_id, programId) || !same(data.batch.institution_id, institutionId)))) {
    return <NotFound title="Batch not found" description="This batch doesn't exist here, or it may have been removed." up={up} upLabel="Back to batches" />;
  }
  if (roster.isError || !data) return <Card><SectionError title="Couldn't load the roster" error={roster.error} onRetry={() => roster.refetch()} /></Card>;

  const b = data.batch;
  const q = text.trim().toLowerCase();
  const students = q ? data.students.filter((u) => u.full_name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)) : data.students;

  return (
    <div className="space-y-5">
      <Card className="p-4" data-testid="roster-batch">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="break-all text-lg font-semibold tracking-tight">{b.batch_code}</h2>
          <BatchStatusPill status={b.status} />
        </div>
        <InfoList
          items={[
            ["Program", b.program_name],
            ["Institution", b.institution_name],
            ["Course", b.course_title],
            ["Dates", `${formatDate(b.start_date)} – ${formatDate(b.end_date)}`],
            ["Trainer", b.trainer_name],
            ["Students", <span data-testid="roster-student-count">{b.student_count}</span>],
          ]}
        />
      </Card>

      <section aria-labelledby="roster-trainers-title">
        <LevelTitle><span id="roster-trainers-title">Trainers</span></LevelTitle>
        <Card className="overflow-hidden">
          {data.trainers.length ? (
            <PeopleTable people={data.trainers} rowTestid="roster-trainer-row" actions={actions} onView={onView} />
          ) : (
            <EmptyState title="No trainer assigned" description="Assign a trainer from the batch's Edit form." />
          )}
        </Card>
      </section>

      <section aria-labelledby="roster-students-title">
        <LevelTitle count={q ? `${plural(students.length, "match", "matches")}` : undefined}>
          <span id="roster-students-title">Students</span>
        </LevelTitle>
        {data.students.length > 0 && (
          <div className="relative mb-3 w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name or email" aria-label="Search students by name or email" className="pl-8" />
          </div>
        )}
        <Card className="overflow-hidden">
          {!data.students.length ? (
            <EmptyState title="No students in this batch yet" description="Import students from the batch's page." />
          ) : !students.length ? (
            <EmptyState title="No students match" description="Try a different name or email." action={<Button variant="outline" onClick={() => setText("")}>Clear search</Button>} />
          ) : (
            <PeopleTable people={students} rowTestid="roster-student-row" actions={actions} onView={onView} />
          )}
        </Card>
      </section>
    </div>
  );
}

function PeopleTable({ people, rowTestid, actions, onView }: { people: User[]; rowTestid: string; actions: Actions; onView: (u: User) => void }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Email</TableHead>
          <TableHead>Account</TableHead>
          <TableHead>Invite</TableHead>
          <TableHead className="sr-only">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {people.map((u) => (
          <TableRow key={String(u.id)} data-testid={rowTestid}>
            <TableCell className="min-w-36 font-medium">
              <button type="button" onClick={() => onView(u)} className="text-left text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {u.full_name}
              </button>
              {actions.isMe(u) && <span className="ml-1 text-xs font-normal text-muted-foreground">(you)</span>}
            </TableCell>
            <TableCell className="min-w-44 break-all">{u.email}</TableCell>
            <TableCell className="min-w-28"><UserStatusBadges user={u} /></TableCell>
            <TableCell><InviteBadge status={u.email_status} /></TableCell>
            <TableCell>{actions.rowActions(u, () => onView(u))}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
