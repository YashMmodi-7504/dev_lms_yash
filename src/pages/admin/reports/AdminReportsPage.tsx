import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import type { ApiError } from "@/api/client";
import { useInstitutions, usePrograms } from "@/api/admin";
import { EXPORT_NOT_CSV, exportReportCsv, fallbackReportName, reportPct, useReport } from "@/api/reports";
import type { Institution, Program } from "@/types/admin";
import type { ReportFilters, ReportRow } from "@/types/reports";
import { formatDateTime, isoDay, saveBlob } from "@/lib/download";
import { PageHeader } from "@/components/layout/PageHeader";
import { ReportCards, ReportCardsSkeleton } from "@/components/admin/ReportCards";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ListSkeleton, SectionTitle } from "@/components/learning/shared";

type Named = Pick<Program, "id" | "name" | "status"> | Pick<Institution, "id" | "name" | "status">;

/** Active first, then archived; both are listed so old results can still be reported. */
const byStatusThenName = (a: Named, b: Named) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "ACTIVE" ? -1 : 1);
const optionLabel = (x: Named) => (x.status === "ARCHIVED" ? `${x.name} (archived)` : x.name);

const fromParams = (sp: URLSearchParams): ReportFilters => ({
  program_id: sp.get("program_id") || undefined,
  institution_id: sp.get("institution_id") || undefined,
});

type SortKey = "batch_code" | "program_name" | "institution_name" | "students" | "attendance_pct" | "completion_pct" | "certification_pct";
const COLUMNS: { key: SortKey; label: string; numeric?: boolean }[] = [
  { key: "batch_code", label: "Batch" },
  { key: "program_name", label: "Program" },
  { key: "institution_name", label: "Institution" },
  { key: "students", label: "Enrolled", numeric: true }, // enrolments in this batch (a student in two batches counts in both)
  { key: "attendance_pct", label: "Attendance", numeric: true },
  { key: "completion_pct", label: "Completion", numeric: true },
  { key: "certification_pct", label: "Certification", numeric: true },
];

/** Sorting only reorders the server's rows; missing values always go last. */
function sortRows(rows: ReportRow[], key: SortKey, dir: "asc" | "desc") {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    if (x === null || x === "") return y === null || y === "" ? 0 : 1;
    if (y === null || y === "") return -1;
    return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sign;
  });
}

function exportErrorMessage(e: unknown) {
  const err = e as ApiError | null;
  if (err?.code === EXPORT_NOT_CSV) return err.message;
  if (err?.status === 403) return "You don't have permission to export reports.";
  if (err?.status === 0) return "Can't reach the server. Check your connection and try again.";
  return "Couldn't export the report. Please try again.";
}

/**
 * ELAM-179 · T19 — Reports at /admin/reports (older spec ELAM-84 AdminAnalyticsDashboard, F22–23).
 * Program and institution filters live in the URL (?program_id=&institution_id=); changing one refetches.
 * Export CSV downloads GET /api/admin/reports/export.csv with the same filters.
 * Epic 5 (ELAM-420 / ELAM-439 check): percentages are shown exactly as sent; the CSV name comes from Content-Disposition.
 */
export function AdminReportsPage() {
  const [sp, setSp] = useSearchParams();
  const spRef = useRef(sp);
  spRef.current = sp;

  // Local copy so the selects change instantly; the URL follows (and Back/refresh restore it).
  const spKey = sp.toString();
  const [filters, setFilters] = useState<ReportFilters>(() => fromParams(sp));
  useEffect(() => setFilters(fromParams(new URLSearchParams(spKey))), [spKey]);

  const setFilter = (key: keyof ReportFilters, value: string | undefined) => {
    setFilters((f) => ({ ...f, [key]: value || undefined }));
    const next = new URLSearchParams(spRef.current);
    if (value) next.set(key, value); else next.delete(key);
    setSp(next, { replace: true });
  };
  const clearFilters = () => {
    setFilters({});
    const next = new URLSearchParams(spRef.current);
    next.delete("program_id");
    next.delete("institution_id");
    setSp(next, { replace: true });
  };

  const programs = usePrograms();
  const institutions = useInstitutions();
  const report = useReport(filters);

  const programList = useMemo(() => [...(programs.data ?? [])].sort(byStatusThenName), [programs.data]);
  const institutionList = useMemo(() => [...(institutions.data ?? [])].sort(byStatusThenName), [institutions.data]);
  const program = programList.find((p) => String(p.id) === filters.program_id);
  const institution = institutionList.find((i) => String(i.id) === filters.institution_id);

  // An id in the URL that isn't in the list (deleted, mistyped) is dropped, so the page never filters by something unseen.
  useEffect(() => {
    if (programs.data && filters.program_id && !program) setFilter("program_id", undefined);
    if (institutions.data && filters.institution_id && !institution) setFilter("institution_id", undefined);
  }, [programs.data, institutions.data, filters.program_id, filters.institution_id, program, institution]);

  const filtered = !!(filters.program_id || filters.institution_id);
  const scope = `${program ? optionLabel(program) : filters.program_id ? "Selected program" : "All programs"} · ${institution ? optionLabel(institution) : filters.institution_id ? "Selected institution" : "All institutions"}`;

  // ---------- Export CSV ----------
  const [exporting, setExporting] = useState(false);
  const inFlight = useRef(false);
  const runExport = async (f: ReportFilters, names: { program?: string; institution?: string }) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setExporting(true);
    try {
      const { blob, filename: fromServer } = await exportReportCsv(f);
      // Name from Content-Disposition; otherwise edunet-report-<yyyy-mm-dd>[-<program>][-<institution>].csv
      const filename = fromServer ?? fallbackReportName(
        isoDay(),
        f.program_id ? names.program ?? `program-${f.program_id}` : undefined,
        f.institution_id ? names.institution ?? `institution-${f.institution_id}` : undefined,
      );
      saveBlob(blob, filename);
      toast.success("Report downloaded", { description: filename });
    } catch (e) {
      toast.error("Export didn't work", {
        description: exportErrorMessage(e),
        action: { label: "Retry", onClick: () => void runExport(f, names) },
      });
    } finally {
      inFlight.current = false;
      setExporting(false);
    }
  };

  // ---------- Breakdown table ----------
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "batch_code", dir: "asc" });
  const rows = report.data?.rows;
  const shownRows = useMemo(() => {
    if (!rows) return [];
    const q = search.trim().toLowerCase();
    const list = q ? rows.filter((r) => [r.batch_code, r.program_name, r.institution_name].join(" ").toLowerCase().includes(q)) : rows;
    return sortRows(list, sort.key, sort.dir);
  }, [rows, search, sort]);
  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: COLUMNS.find((c) => c.key === key)?.numeric ? "desc" : "asc" }));

  const noData = !!report.data && report.data.total_batches === 0 && (!rows || rows.length === 0);

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Attendance, completion and certification results. Filter by program or institution, then export the same view as a CSV file."
        actions={
          <Button
            onClick={() => void runExport(filters, { program: program?.name, institution: institution?.code ?? institution?.name })}
            disabled={exporting}
            aria-busy={exporting}
            data-testid="export-csv"
          >
            {exporting ? <><Loader2 className="animate-spin" aria-hidden="true" /> Preparing…</> : <><Download aria-hidden="true" /> Export CSV</>}
          </Button>
        }
      />

      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="report-program">Program</Label>
            <NativeSelect
              id="report-program"
              value={filters.program_id ?? ""}
              onChange={(e) => setFilter("program_id", e.target.value)}
              disabled={programs.isLoading || programs.isError}
            >
              <option value="">{programs.isLoading ? "Loading programs…" : programs.isError ? "Couldn't load programs" : "All programs"}</option>
              {programList.map((p) => <option key={String(p.id)} value={String(p.id)}>{optionLabel(p)}</option>)}
            </NativeSelect>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="report-institution">Institution</Label>
            <NativeSelect
              id="report-institution"
              value={filters.institution_id ?? ""}
              onChange={(e) => setFilter("institution_id", e.target.value)}
              disabled={institutions.isLoading || institutions.isError}
            >
              <option value="">{institutions.isLoading ? "Loading institutions…" : institutions.isError ? "Couldn't load institutions" : "All institutions"}</option>
              {institutionList.map((i) => <option key={String(i.id)} value={String(i.id)}>{optionLabel(i)}</option>)}
            </NativeSelect>
          </div>
          <Button variant="outline" onClick={clearFilters} disabled={!filtered}>
            <X aria-hidden="true" /> Clear filters
          </Button>
        </div>
        {(programs.isError || institutions.isError) && (
          <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            Couldn't load the filter lists. The report below still shows all programs and institutions.
            <Button variant="link" size="sm" className="h-auto px-0" onClick={() => { if (programs.isError) programs.refetch(); if (institutions.isError) institutions.refetch(); }}>Retry</Button>
          </div>
        )}
        <p className="mt-3 text-sm" data-testid="report-scope">
          <span className="text-muted-foreground">Showing: </span><span className="font-medium">{scope}</span>
        </p>
      </Card>

      <section aria-labelledby="metrics-heading" aria-busy={report.isFetching}>
        <SectionTitle>
          <span id="metrics-heading">Results</span>
        </SectionTitle>
        {report.isLoading ? (
          <ReportCardsSkeleton label="Loading report…" />
        ) : report.isError ? (
          <Card><ErrorState title="Couldn't load the report" message={(report.error as ApiError | null)?.message} onRetry={() => report.refetch()} /></Card>
        ) : (
          <div className={report.isFetching ? "opacity-60 transition-opacity" : undefined}>
            <ReportCards report={report.data} />
            {report.data?.generated_at && (
              <p className="mt-2 text-xs text-muted-foreground">Figures as of {formatDateTime(new Date(report.data.generated_at))}</p>
            )}
          </div>
        )}
      </section>

      {report.isSuccess && (
        <section aria-labelledby="breakdown-heading">
          <SectionTitle>
            <span id="breakdown-heading">By batch</span>
          </SectionTitle>
          <Card className="overflow-hidden">
            {noData ? (
              <EmptyState
                title="No data for this filter"
                description="No batches match this program and institution. Try another combination, or clear the filters."
                action={filtered ? <Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button> : undefined}
              />
            ) : !rows ? (
              <p className="p-4 text-sm text-muted-foreground">A breakdown by batch isn't available for this report.</p>
            ) : (
              <>
                <div className="border-b p-3">
                  <div className="relative max-w-sm">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input
                      type="search"
                      aria-label="Search batches in this report"
                      placeholder="Search batch, program or institution"
                      className="pl-8"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground" aria-live="polite" data-testid="breakdown-count">
                    {shownRows.length} of {rows.length} {rows.length === 1 ? "batch" : "batches"}
                  </p>
                </div>
                {shownRows.length === 0 ? (
                  <EmptyState title="No batches match your search" action={<Button variant="outline" size="sm" onClick={() => setSearch("")}>Clear search</Button>} />
                ) : (
                  <Table data-testid="breakdown-table">
                    <TableHeader>
                      <TableRow>
                        {COLUMNS.map((c) => {
                          const active = sort.key === c.key;
                          const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
                          return (
                            <TableHead key={c.key} className={c.numeric ? "text-right" : undefined} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                              <button
                                type="button"
                                onClick={() => toggleSort(c.key)}
                                className="inline-flex items-center gap-1 uppercase hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                              >
                                {c.label}
                                <Icon className="size-3" aria-hidden="true" />
                              </button>
                            </TableHead>
                          );
                        })}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shownRows.map((r) => (
                        <TableRow key={String(r.batch_id)} data-testid="breakdown-row">
                          <TableCell className="whitespace-nowrap font-mono font-medium">{r.batch_code || "—"}</TableCell>
                          <TableCell className="min-w-48">{r.program_name || "—"}</TableCell>
                          <TableCell className="min-w-48">{r.institution_name || "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{r.students ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{reportPct(r.attendance_pct)}</TableCell>
                          <TableCell className="text-right tabular-nums">{reportPct(r.completion_pct)}</TableCell>
                          <TableCell className="text-right tabular-nums">{reportPct(r.certification_pct)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </>
            )}
          </Card>
        </section>
      )}
      {report.isLoading && <Card className="mt-6"><ListSkeleton label="Loading breakdown…" /></Card>}
    </div>
  );
}
