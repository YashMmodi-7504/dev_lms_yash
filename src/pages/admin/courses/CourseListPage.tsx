import { useState } from "react";
import { Link } from "react-router-dom";
import { Hammer, Plus } from "lucide-react";
import { useCourses, useDeleteCourse } from "@/api/admin";
import type { Course } from "@/types/admin";
import { ConfirmActionDialog } from "@/components/admin/ConfirmActionDialog";
import { RowActions } from "@/components/admin/RowActions";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CourseDetailsDialog } from "./CourseDetailsDialog";

/** Published / Unpublished, shown the same way everywhere. */
export const PublishBadge = ({ published }: { published: boolean }) =>
  published ? <Badge variant="success">Published</Badge> : <Badge variant="warning">Unpublished</Badge>;

/** ELAM-12 · T11 — Course list at /admin/courses (ELAM-45), create (ELAM-46), delete (ELAM-130). */
export function CourseListPage() {
  const { data, isLoading, isError, error, refetch } = useCourses();
  const del = useDeleteCourse();
  const [createOpen, setCreateOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Course | null>(null);
  const courses = data ?? [];

  const newButton = <Button onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" /> New course</Button>;

  return (
    <div>
      <PageHeader
        title="Courses"
        description="Course content that batches follow. Only published courses can be picked for a new batch."
        actions={newButton}
      />
      <Card className="overflow-hidden">
        {isLoading ? (
          <LoadingState label="Loading courses…" />
        ) : isError ? (
          <ErrorState title="Couldn't load courses" message={error.message} onRetry={() => refetch()} />
        ) : courses.length === 0 ? (
          <EmptyState title="No courses yet" description="Create a course, then add its PDF and video modules." action={newButton} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Course</TableHead>
                <TableHead className="text-right">Modules</TableHead>
                <TableHead>Status</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {courses.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="min-w-56">
                    <Link to={`/admin/courses/${c.id}`} className="font-medium hover:underline">{c.title}</Link>
                    {c.description && <p className="line-clamp-2 text-xs text-muted-foreground">{c.description}</p>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{c.module_count}</TableCell>
                  <TableCell><PublishBadge published={c.is_published} /></TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      <Button asChild variant="outline" size="sm">
                        <Link to={`/admin/courses/${c.id}`}><Hammer aria-hidden="true" /> Open builder</Link>
                      </Button>
                      <RowActions name={c.title} onDelete={() => setToDelete(c)} />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <CourseDetailsDialog open={createOpen} onOpenChange={setCreateOpen} />

      {toDelete && (
        <ConfirmActionDialog
          open
          onOpenChange={(o) => { if (!o) setToDelete(null); }}
          entityLabel="course"
          title={`Delete "${toDelete.title}"?`}
          tone="destructive"
          confirmLabel="Delete course"
          successMessage={`"${toDelete.title}" deleted`}
          description={<p>This removes the course and all its modules. A course that any batch uses can't be deleted.</p>}
          onConfirm={() => del.mutateAsync(toDelete.id)}
        />
      )}
    </div>
  );
}
