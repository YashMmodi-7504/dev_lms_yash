import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, ClipboardList, Layers, MailWarning, Upload, UserPlus } from "lucide-react";
import { useBatches } from "@/api/admin";
import { useReport } from "@/api/reports";
import { useFailedInviteCount } from "@/api/users";
import type { Batch } from "@/types/admin";
import { formatDate } from "@/lib/catalog";
import { PageHeader } from "@/components/layout/PageHeader";
import { ReportCards, ReportCardsSkeleton } from "@/components/admin/ReportCards";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BatchStatusPill, ListSkeleton, SectionError, SectionTitle } from "@/components/learning/shared";

/**
 * Quick actions only open the list page (the Programs, Batches and Users screens are unchanged);
 * the label says where each one goes and which button to use there.
 */
const QUICK_ACTIONS = [
  { to: "/admin/programs", label: "Programs → New program", hint: "Use “New program” on the Programs page", icon: Layers },
  { to: "/admin/batches", label: "Batches → New batch", hint: "Use “New batch” on the Batches page", icon: ClipboardList },
  { to: "/admin/batches", label: "Batches → Import students", hint: "Open a batch to import students into it", icon: Upload },
  { to: "/admin/users", label: "Users → Add user", hint: "Use “New user” on the Users page", icon: UserPlus },
];

/** Latest first by start date; the order and the cut to 5 are only for display. */
const latest = (list: Batch[]) => [...list].sort((a, b) => b.start_date.localeCompare(a.start_date) || String(b.id).localeCompare(String(a.id))).slice(0, 5);

/**
 * ELAM-179 · T19 — Admin dashboard at /admin (older spec ELAM-31 / F9 AdminDashboard).
 * Each section loads and fails on its own: KPI cards (GET /api/admin/reports, unfiltered),
 * recent batches (GET /api/batches) and failed invites (GET /api/users?email_status=FAILED).
 */
export function AdminDashboardPage() {
  const report = useReport({});
  const batches = useBatches();
  const failed = useFailedInviteCount();
  const recent = batches.data ? latest(batches.data) : [];
  const failedCount = failed.data;

  return (
    <div>
      <PageHeader title="Dashboard" description="Programs, batches, students and results across all of Edunet at a glance." />

      <section aria-labelledby="kpi-heading">
        <SectionTitle action={<Button asChild variant="link" size="sm" className="px-0"><Link to="/admin/reports">Open reports <ArrowRight aria-hidden="true" /></Link></Button>}>
          <span id="kpi-heading">Key numbers</span>
        </SectionTitle>
        {report.isLoading ? (
          <ReportCardsSkeleton label="Loading key numbers…" />
        ) : report.isError ? (
          <Card><SectionError title="Couldn't load the key numbers" error={report.error} onRetry={() => report.refetch()} /></Card>
        ) : (
          <ReportCards report={report.data} linked />
        )}
      </section>

      <section aria-labelledby="actions-heading">
        <SectionTitle><span id="actions-heading">Quick actions</span></SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="quick-actions">
          {QUICK_ACTIONS.map(({ to, label, hint, icon: Icon }) => (
            <Link
              key={label}
              to={to}
              className="flex items-start gap-3 rounded-lg border bg-card p-4 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">{hint}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="recent-heading">
        <SectionTitle action={<Button asChild variant="link" size="sm" className="px-0"><Link to="/admin/batches">View all batches <ArrowRight aria-hidden="true" /></Link></Button>}>
          <span id="recent-heading">Recent batches</span>
        </SectionTitle>
        <Card className="overflow-hidden">
          {batches.isLoading ? (
            <ListSkeleton label="Loading recent batches…" />
          ) : batches.isError ? (
            <SectionError title="Couldn't load recent batches" error={batches.error} onRetry={() => batches.refetch()} />
          ) : !recent.length ? (
            <EmptyState title="No batches yet" description="Batches you create will appear here." action={<Button asChild variant="outline" size="sm"><Link to="/admin/batches">Go to Batches</Link></Button>} />
          ) : (
            <>
              <ul className="divide-y md:hidden" aria-label="Recent batches">
                {recent.map((b) => (
                  <li key={String(b.id)} className="space-y-1 p-4" data-testid="recent-batch">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/admin/batches/${b.id}`} className="font-mono font-medium text-primary underline-offset-4 hover:underline">{b.batch_code}</Link>
                      <BatchStatusPill status={b.status} endDate={b.end_date} />
                    </div>
                    <div className="text-sm">{b.program_name}</div>
                    <div className="text-sm text-muted-foreground">{b.institution_name}</div>
                    <div className="text-xs text-muted-foreground">{formatDate(b.start_date)} – {formatDate(b.end_date)} · {b.student_count ?? "—"} enrolled</div>
                  </li>
                ))}
              </ul>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Batch</TableHead>
                      <TableHead>Program and institution</TableHead>
                      <TableHead>Dates</TableHead>
                      <TableHead className="text-right">Enrolled</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recent.map((b) => (
                      <TableRow key={String(b.id)} data-testid="recent-batch-row">
                        <TableCell className="whitespace-nowrap">
                          <Link to={`/admin/batches/${b.id}`} className="font-mono font-medium text-primary underline-offset-4 hover:underline">{b.batch_code}</Link>
                          <div className="mt-1"><BatchStatusPill status={b.status} endDate={b.end_date} /></div>
                        </TableCell>
                        <TableCell className="min-w-48"><div>{b.program_name}</div><div className="text-xs text-muted-foreground">{b.institution_name}</div></TableCell>
                        <TableCell className="whitespace-nowrap text-xs">{formatDate(b.start_date)} – {formatDate(b.end_date)}</TableCell>
                        <TableCell className="text-right tabular-nums">{b.student_count ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </Card>
      </section>

      <section aria-labelledby="invites-heading">
        <SectionTitle><span id="invites-heading">Invites needing attention</span></SectionTitle>
        <Card data-testid="failed-invites">
          {failed.isLoading ? (
            <ListSkeleton rows={1} label="Loading invites…" />
          ) : failed.isError ? (
            <SectionError title="Couldn't check invites" error={failed.error} onRetry={() => failed.refetch()} />
          ) : typeof failedCount !== "number" ? (
            <p className="p-4 text-sm text-muted-foreground">Invite numbers aren't available right now (—).</p>
          ) : failedCount === 0 ? (
            <div className="flex items-center gap-3 p-4 text-sm">
              <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden="true" />
              <span>No failed invites. Every invite email was sent or is on its way.</span>
            </div>
          ) : (
            <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <MailWarning className="size-5 shrink-0 text-destructive" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="font-medium" data-testid="failed-invites-count">{failedCount} {failedCount === 1 ? "invite" : "invites"} failed</p>
                <p className="text-sm text-muted-foreground">These people didn't get their sign-in email. Check the address, then resend.</p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link to="/admin/users?email_status=FAILED">Review failed invites</Link>
              </Button>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}
