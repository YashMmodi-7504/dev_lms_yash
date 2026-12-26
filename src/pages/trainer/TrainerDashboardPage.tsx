import { Link } from "react-router-dom";
import { BarChart3, CheckCircle2, ClipboardCheck, FileCheck2, FileQuestion, FolderKanban, Layers, ListChecks, Lock, Users } from "lucide-react";
import { useTrainerBatches, useTrainerSummary } from "@/api/trainer";
import { useAuth } from "@/auth/useAuth";
import type { LearningBatch } from "@/types/learning";
import { formatDate } from "@/lib/catalog";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BatchStatusPill, ListSkeleton, SectionError, SectionTitle, SummaryCard, SummaryCardsSkeleton } from "@/components/learning/shared";

/** The per-batch pages, reached from the batch list (ELAM-54; Tests added for ELAM-192; Project setup / reviews for Epic 4). */
export const trainerBatchLinks = (id: LearningBatch["id"]) => [
  { to: `/trainer/batches/${id}/attendance`, label: "Attendance", icon: ClipboardCheck },
  { to: `/trainer/batches/${id}/attendance-summary`, label: "Attendance summary", icon: BarChart3 },
  { to: `/trainer/batches/${id}/questions`, label: "Question bank", icon: FileQuestion },
  { to: `/trainer/batches/${id}/tests`, label: "Tests", icon: ListChecks },
  { to: `/trainer/batches/${id}/project`, label: "Project setup", icon: FolderKanban },
  { to: `/trainer/batches/${id}/projects`, label: "Project reviews", icon: FileCheck2 },
];

function BatchLinks({ batch }: { batch: LearningBatch }) {
  return (
    <div className="flex flex-wrap gap-2">
      {trainerBatchLinks(batch.id).map(({ to, label, icon: Icon }) => (
        <Button key={to} asChild variant="outline" size="sm">
          <Link to={to} aria-label={`${label} for ${batch.batch_code}`}><Icon aria-hidden="true" /> {label}</Link>
        </Button>
      ))}
    </div>
  );
}

/**
 * ELAM-16 · T21 — Trainer dashboard at /trainer (ELAM-53 layout, ELAM-201 cards, ELAM-54 batch list,
 * ELAM-202 APIs, ELAM-203 states). The cards and the list load and fail separately.
 */
export function TrainerDashboardPage() {
  const { user } = useAuth();
  const summary = useTrainerSummary();
  const batches = useTrainerBatches();
  const s = summary.data;

  return (
    <div>
      <PageHeader title="Dashboard" description={`Welcome${user ? `, ${user.full_name.split(" ")[0]}` : ""}. Your batches, attendance and question banks.`} />

      <section aria-labelledby="summary-heading">
        <h2 id="summary-heading" className="sr-only">Summary</h2>
        {summary.isLoading ? (
          <SummaryCardsSkeleton label="Loading summary…" />
        ) : summary.isError ? (
          <Card><SectionError title="Couldn't load your summary" error={summary.error} onRetry={() => summary.refetch()} /></Card>
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SummaryCard label="Total assigned" value={s?.total_batches} icon={Layers} />
            <SummaryCard label="Active" value={s?.active_batches} icon={CheckCircle2} />
            <SummaryCard label="Closed" value={s?.closed_batches} icon={Lock} />
            <SummaryCard label="Enrolled students" value={s?.total_students} icon={Users} />
          </div>
        )}
      </section>

      <section aria-labelledby="batches-heading">
        <SectionTitle><span id="batches-heading">Assigned batches</span></SectionTitle>
        <Card className="overflow-hidden">
          {batches.isLoading ? (
            <ListSkeleton label="Loading your batches…" />
          ) : batches.isError ? (
            <SectionError title="Couldn't load your batches" error={batches.error} onRetry={() => batches.refetch()} />
          ) : !batches.data?.length ? (
            <EmptyState title="No batches assigned yet" description="When an administrator assigns you to a batch, it will appear here." />
          ) : (
            <>
              {/* Phones: stacked cards */}
              <ul className="divide-y md:hidden" aria-label="Assigned batches">
                {batches.data.map((b) => (
                  <li key={String(b.id)} className="space-y-2 p-4" data-testid="trainer-batch">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-medium">{b.batch_code}</span>
                      <BatchStatusPill status={b.status} />
                    </div>
                    <div className="text-sm">{b.program_name}</div>
                    <div className="text-sm text-muted-foreground">{b.institution_name} · {b.course_title}</div>
                    <div className="text-xs text-muted-foreground">{formatDate(b.start_date)} – {formatDate(b.end_date)} · {b.student_count ?? "—"} students</div>
                    <BatchLinks batch={b} />
                  </li>
                ))}
              </ul>
              {/* Desktop: table */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Batch</TableHead>
                      <TableHead>Program and institution</TableHead>
                      <TableHead>Course</TableHead>
                      <TableHead>Dates</TableHead>
                      <TableHead className="text-right">Students</TableHead>
                      <TableHead>Go to</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {batches.data.map((b) => (
                      <TableRow key={String(b.id)} data-testid="trainer-batch-row">
                        <TableCell className="whitespace-nowrap">
                          <div className="font-mono font-medium">{b.batch_code}</div>
                          <div className="mt-1"><BatchStatusPill status={b.status} /></div>
                        </TableCell>
                        <TableCell className="min-w-48"><div>{b.program_name}</div><div className="text-xs text-muted-foreground">{b.institution_name}</div></TableCell>
                        <TableCell className="min-w-40">{b.course_title}</TableCell>
                        <TableCell className="whitespace-nowrap text-xs">{formatDate(b.start_date)} – {formatDate(b.end_date)}</TableCell>
                        <TableCell className="text-right tabular-nums">{b.student_count ?? "—"}</TableCell>
                        <TableCell className="min-w-64"><BatchLinks batch={b} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </Card>
      </section>
    </div>
  );
}
