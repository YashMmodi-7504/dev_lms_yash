import { useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Circle, FileText, Loader2, PlayCircle, Link2, BookOpen } from "lucide-react";
import { toast } from "sonner";
import { useCompleteModule, useStudentCourse } from "@/api/student";
import type { ApiError } from "@/api/client";
import { ErrorCode } from "@/api/errorCodes";
import type { LearningModule, StudentCourse } from "@/types/learning";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProgressBar } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/states";
import { BatchAccessState, ListSkeleton, pct, SectionError } from "@/components/learning/shared";
import { MaterialViewer, moduleMaterials } from "@/components/learning/MaterialViewer";
import { Skeleton } from "@/components/ui/skeleton";

function typeLabel(m: LearningModule) {
  const list = moduleMaterials(m);
  if (list.length === 0) return { label: "No material yet", icon: Circle };
  if (list.length > 1) return { label: `${list.length} materials`, icon: BookOpen };
  return list[0].type === "PDF" ? { label: "PDF", icon: FileText } : { label: "Video / link", icon: list[0].type === "VIDEO_LINK" ? PlayCircle : Link2 };
}

/**
 * ELAM-20 · T25 — Course learning at /student/batches/:id/learn (ELAM-62 layout, ELAM-63 modules,
 * ELAM-215 material viewer, ELAM-216 mark complete, ELAM-217 progress, ELAM-218 APIs, ELAM-219 states).
 * The open module is kept in the URL (?module=). Progress is always the server's progress_pct.
 */
export function CourseLearningPage() {
  const { id = "" } = useParams();
  const q = useStudentCourse(id);

  if (q.isLoading) {
    return (
      <div role="status" aria-label="Loading course…">
        <Skeleton className="mb-2 h-8 w-64" />
        <Skeleton className="mb-6 h-4 w-96 max-w-full" />
        <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <Card><ListSkeleton rows={4} label="Loading modules…" /></Card>
          <Card className="h-80"><ListSkeleton rows={2} label="Loading material…" /></Card>
        </div>
      </div>
    );
  }

  if (q.isError || !q.data) {
    const access = BatchAccessState({ error: q.error, home: "/student" });
    if (access) return access;
    if ((q.error as ApiError | null)?.code === ErrorCode.COURSE_NOT_PUBLISHED) return <NotPublished />;
    return (
      <div>
        <PageHeader title="Course" />
        <Card><SectionError title="Couldn't load this course" error={q.error} onRetry={() => q.refetch()} /></Card>
      </div>
    );
  }

  if (q.data.course.is_published === false) return <NotPublished />;
  return <CourseView batchId={id} data={q.data} />;
}

function NotPublished() {
  return (
    <Card data-testid="course-not-published">
      <EmptyState
        title="This course isn't published yet"
        description="Your trainer or administrator is still preparing it. Check back later."
        action={<Button asChild variant="outline"><Link to="/student">Go to my dashboard</Link></Button>}
      />
    </Card>
  );
}

function CourseView({ batchId, data }: { batchId: string; data: StudentCourse }) {
  const [sp, setSp] = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
  const complete = useCompleteModule(batchId);
  const inFlight = useRef(false);
  const modules = data.modules; // server order (sequence_order), never re-sorted here

  const header = (
    <PageHeader title={data.course.title} description={data.course.description} meta={<span className="font-mono text-xs text-muted-foreground">{data.batch.batch_code}</span>} />
  );

  if (modules.length === 0) {
    return (
      <div>
        {header}
        <Card><EmptyState title="This course has no modules yet" description="Modules will appear here once they're added." /></Card>
      </div>
    );
  }

  const index = Math.max(0, modules.findIndex((m) => String(m.id) === sp.get("module")));
  const current = modules[index];
  const go = (m: LearningModule) => { setSp({ module: String(m.id) }); setMenuOpen(false); };
  // "X of Y": the server's counts when sent; otherwise the server's own completed flags in the list.
  const done = data.completed_count ?? modules.filter((m) => m.completed).length;
  const total = data.total_modules ?? modules.length;

  const onComplete = async () => {
    if (inFlight.current || current.completed) return;
    inFlight.current = true;
    try {
      await complete.mutateAsync(current.id);
      toast.success("Module marked as complete");
    } catch (e) {
      toast.error((e as ApiError).message || "Couldn't mark this module as complete. Try again.");
    } finally {
      inFlight.current = false;
    }
  };

  const list = (
    <ol className="divide-y" aria-label="Modules">
      {modules.map((m, i) => {
        const t = typeLabel(m);
        const active = i === index;
        return (
          <li key={String(m.id)}>
            <button
              type="button"
              onClick={() => go(m)}
              aria-current={active ? "step" : undefined}
              className={cn("flex w-full items-start gap-3 px-4 py-3 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none", active && "bg-accent")}
              data-testid="module-item"
            >
              <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold", m.completed && "border-success bg-success text-white")}>
                {m.completed ? <CheckCircle2 className="size-4" aria-label="Completed" /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block break-words", active && "font-medium")}>{m.title}</span>
                <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"><t.icon className="size-3" aria-hidden="true" /> {t.label}{m.completed && " · Completed"}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );

  return (
    <div>
      {header}

      {/* ELAM-217: progress header, server values only */}
      <Card className="mb-4 space-y-2 p-4" data-testid="progress-header">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span className="font-medium">Your progress</span>
          <span><strong className="tabular-nums" data-testid="progress-pct">{pct(data.progress_pct)}</strong> <span className="text-muted-foreground" data-testid="progress-count">· {done} of {total} modules completed</span></span>
        </div>
        <ProgressBar value={data.progress_pct} label="Course progress" tone={data.progress_pct >= 100 ? "success" : "primary"} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        {/* Desktop sidebar */}
        <Card className="hidden h-fit overflow-hidden lg:sticky lg:top-4 lg:block">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Modules</h2>
          {list}
        </Card>

        {/* Phone: collapsible module list */}
        <Card className="overflow-hidden lg:hidden">
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="module-list-mobile"
            onClick={() => setMenuOpen((o) => !o)}
            className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold"
          >
            <span>Modules · {index + 1} of {modules.length}</span>
            <ChevronDown className={cn("size-4 transition-transform", menuOpen && "rotate-180")} aria-hidden="true" />
          </button>
          {menuOpen && <div id="module-list-mobile" className="border-t">{list}</div>}
        </Card>

        <Card className="min-w-0 p-4" data-testid="module-viewer">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Module {index + 1} · {typeLabel(current).label}</p>
              <h2 className="break-words text-lg font-semibold">{current.title}</h2>
            </div>
            {current.completed ? (
              <Button variant="outline" disabled data-testid="completed-button"><CheckCircle2 className="text-success" aria-hidden="true" /> Completed</Button>
            ) : (
              <Button onClick={onComplete} disabled={complete.isPending}>
                {complete.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
                {complete.isPending ? "Saving…" : "Mark as complete"}
              </Button>
            )}
          </div>

          <MaterialViewer key={String(current.id)} module={current} />

          <div className="mt-6 flex items-center justify-between gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => go(modules[index - 1])} disabled={index === 0}><ChevronLeft aria-hidden="true" /> Previous</Button>
            <Button variant="outline" onClick={() => go(modules[index + 1])} disabled={index === modules.length - 1}>Next <ChevronRight aria-hidden="true" /></Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
