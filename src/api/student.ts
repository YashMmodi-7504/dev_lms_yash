import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { EntityId } from "@/types/admin";
import type { CompleteModuleResult, Enrollment, MyAttendanceSummary, StudentCourse, StudentSummary } from "@/types/learning";

/**
 * Epic 3 student hooks: dashboard (ELAM-17), course learning (ELAM-19) and own attendance (ELAM-23).
 * Every shape is assumed until the backend confirms it. Each dashboard section is its own query,
 * so one failing section never hides the others.
 */

const keys = {
  enrollments: ["student", "enrollments"] as const,
  summary: ["student", "summary"] as const,
  course: (batchId: EntityId) => ["student", "course", String(batchId)] as const,
  attendance: (batchId: EntityId) => ["student", "attendance", String(batchId)] as const,
};

// ---------- Dashboard (ELAM-210) ----------
export const useEnrollments = () => useQuery({ queryKey: keys.enrollments, queryFn: () => api.get<Enrollment[]>("/student/enrollments") });

export const useStudentSummary = () => useQuery({ queryKey: keys.summary, queryFn: () => api.get<StudentSummary>("/student/dashboard/summary") });

// ---------- Course learning (ELAM-218) ----------
export const useStudentCourse = (batchId: EntityId) =>
  useQuery({ queryKey: keys.course(batchId), queryFn: () => api.get<StudentCourse>(`/student/batches/${batchId}/course`) });

/**
 * POST /api/student/modules/:id/complete (idempotent). The server's progress_pct replaces the cached one;
 * nothing is recalculated here.
 */
export function useCompleteModule(batchId: EntityId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (moduleId: EntityId) => api.post<CompleteModuleResult>(`/student/modules/${moduleId}/complete`),
    onSuccess: (res, moduleId) => {
      qc.setQueryData<StudentCourse>(keys.course(batchId), (old) =>
        old
          ? {
              ...old,
              progress_pct: res.progress_pct,
              completed_count: res.completed_count ?? old.completed_count,
              total_modules: res.total_modules ?? old.total_modules,
              modules: old.modules.map((m) => (String(m.id) === String(res.module_id ?? moduleId) ? { ...m, completed: true } : m)),
            }
          : old,
      );
      return Promise.all([
        qc.invalidateQueries({ queryKey: keys.course(batchId) }),
        qc.invalidateQueries({ queryKey: keys.enrollments }),
      ]);
    },
  });
}

// ---------- Own attendance (ELAM-237 / ELAM-241) ----------
export const useMyAttendance = (batchId: EntityId) =>
  useQuery({ queryKey: keys.attendance(batchId), queryFn: () => api.get<MyAttendanceSummary>(`/student/batches/${batchId}/attendance-summary`) });
