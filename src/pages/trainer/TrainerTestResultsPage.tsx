import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, MinusCircle, Search, XCircle } from "lucide-react";
import { useTrainerTestResults } from "@/api/tests";
import type { TrainerResultRow } from "@/types/tests";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ListSkeleton, pct, SectionError, SummaryCard, SummaryCardsSkeleton } from "@/components/learning/shared";
import { ResultBadge, TestAccessState, when } from "@/components/tests/shared";

/** Sorting only reorders the server's rows; students with no score always go last. */
function byScore(rows: TrainerResultRow[], dir: "asc" | "desc") {
  return [...rows].sort((a, b) => {
    if (a.best_score_pct === null) return b.best_score_pct === null ? a.full_name.localeCompare(b.full_name) : 1;
    if (b.best_score_pct === null) return -1;
    return (dir === "asc" ? 1 : -1) * (a.best_score_pct - b.best_score_pct) || a.full_name.localeCompare(b.full_name);
  });
}

/**
 * ELAM-195 · Assessment Results UI, trainer side at /trainer/tests/:id/results (ELAM-282 table, search, sort and
 * counts; ELAM-283 badges; ELAM-284 API GET /api/trainer/tests/:id/results). Scores and pass/fail are the server's.
 */
export function TrainerTestResultsPage() {
  const { id = "" } = useParams();
  const results = useTrainerTestResults(id);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"name" | "desc" | "asc">("name");
  const data = results.data;

  const rows = useMemo(() => {
    const all = data?.students ?? [];
    const q = query.trim().toLowerCase();
    const list = q ? all.filter((s) => `${s.full_name} ${s.email}`.toLowerCase().includes(q)) : all;
    return sort === "name" ? [...list].sort((a, b) => a.full_name.localeCompare(b.full_name)) : byScore(list, sort);
  }, [data, query, sort]);

  if (results.isError) {
    const access = TestAccessState({ error: results.error, home: "/trainer" });
    if (access) return access;
  }

  // The server's counts when sent; otherwise the badges below are counted, for display only.
  const all = data?.students ?? [];
  const counts = data?.summary ?? {
    passed: all.filter((s) => s.passed === true).length,
    failed: all.filter((s) => s.passed === false).length,
    not_attempted: all.filter((s) => s.passed === null).length,
  };
  const SortIcon = sort === "name" ? ArrowUpDown : sort === "desc" ? ArrowDown : ArrowUp;
  const batchId = data?.test.batch_id;

  return (
    <div>
      <PageHeader
        title={data ? `Results: ${data.test.title}` : "Test results"}
        description={data ? (
          <>
            {data.test.batch_code && <span className="font-mono">{data.test.batch_code}</span>}
            {data.test.batch_code && " · "}Pass mark {pct(data.pass_pct)}
            {batchId !== undefined && <> · <Link to={`/trainer/batches/${batchId}/tests`} className="text-primary underline-offset-4 hover:underline">All tests in this batch</Link></>}
          </>
        ) : "Best scores and pass/fail for every student in the batch."}
      />

      <section aria-labelledby="results-summary">
        <h2 id="results-summary" className="sr-only">Summary</h2>
        {results.isLoading ? (
          <SummaryCardsSkeleton count={3} label="Loading results summary…" />
        ) : results.isError ? (
          <Card><SectionError title="Couldn't load the results" error={results.error} onRetry={() => results.refetch()} /></Card>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <SummaryCard label="Passed" value={counts.passed} icon={CheckCircle2} />
            <SummaryCard label="Failed" value={counts.failed} icon={XCircle} />
            <SummaryCard label="Not attempted" value={counts.not_attempted} icon={MinusCircle} />
          </div>
        )}
      </section>

      {!results.isError && (
        <Card className="mt-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or email" aria-label="Search students" className="pl-8" />
            </div>
            {data && <p className="text-xs text-muted-foreground" aria-live="polite" data-testid="results-count">{rows.length} of {all.length} students</p>}
          </div>
          {results.isLoading ? (
            <ListSkeleton rows={5} label="Loading results…" />
          ) : all.length === 0 ? (
            <EmptyState title="No students in this batch yet" description="Results appear here once students are enrolled and take the test." />
          ) : rows.length === 0 ? (
            <EmptyState title="No students match your search" action={<Button variant="outline" size="sm" onClick={() => setQuery("")}>Clear search</Button>} />
          ) : (
            <Table data-testid="results-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead className="text-right">Attempts</TableHead>
                  <TableHead className="text-right" aria-sort={sort === "name" ? "none" : sort === "asc" ? "ascending" : "descending"}>
                    <button
                      type="button"
                      onClick={() => setSort((s) => (s === "desc" ? "asc" : "desc"))}
                      className="inline-flex items-center gap-1 rounded-sm uppercase hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Best score <SortIcon className="size-3" aria-hidden="true" />
                    </button>
                  </TableHead>
                  <TableHead>Last attempt</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s) => (
                  <TableRow key={String(s.student_id)} data-testid="result-row">
                    <TableCell className="min-w-48">
                      <div className="font-medium">{s.full_name}</div>
                      <div className="break-all text-xs text-muted-foreground">{s.email}</div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s.attempts_used}</TableCell>
                    <TableCell className="text-right tabular-nums" data-testid="result-score">{pct(s.best_score_pct)}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{when(s.last_attempt_at)}</TableCell>
                    <TableCell><ResultBadge passed={s.passed} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}
