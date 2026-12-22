import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { EntityId } from "@/types/admin";
import type {
  AttendanceRecordInput, AttendanceSession, AttendanceSessionDetail, BatchAttendanceSummary, LearningBatch,
  Question, QuestionInput, TrainerSummary,
} from "@/types/learning";

/**
 * Epic 3 trainer hooks: dashboard (ELAM-15), attendance (ELAM-21), attendance summary (ELAM-23)
 * and question bank (ELAM-189). Paths marked "assumed" aren't named in the tickets.
 * The dashboard cards and the batch list are separate queries, so each loads and fails on its own.
 */

const keys = {
  batches: ["trainer", "batches"] as const,
  summary: ["trainer", "summary"] as const,
  sessions: (batchId: EntityId) => ["trainer", "sessions", String(batchId)] as const,
  session: (id: EntityId) => ["trainer", "session", String(id)] as const,
  attendanceSummary: (batchId: EntityId) => ["trainer", "attendance-summary", String(batchId)] as const,
  questions: (batchId: EntityId) => ["trainer", "questions", String(batchId)] as const,
};

// ---------- Dashboard (ELAM-202) ----------
export const useTrainerBatches = () => useQuery({ queryKey: keys.batches, queryFn: () => api.get<LearningBatch[]>("/trainer/batches") });

/** Field names assumed: { total_batches, active_batches, closed_batches, total_students }. */
export const useTrainerSummary = () => useQuery({ queryKey: keys.summary, queryFn: () => api.get<TrainerSummary>("/trainer/dashboard/summary") });

// ---------- Attendance (ELAM-226) ----------
/** Assumed — please confirm: GET /api/batches/:id/attendance returns the session list. */
export const useSessions = (batchId: EntityId) =>
  useQuery({ queryKey: keys.sessions(batchId), queryFn: () => api.get<AttendanceSession[]>(`/batches/${batchId}/attendance`) });

/** Assumed — please confirm: GET /api/attendance-sessions/:id returns the session with its students. */
export const useSession = (id: EntityId | undefined) =>
  useQuery({
    queryKey: keys.session(id ?? ""),
    queryFn: () => api.get<AttendanceSessionDetail>(`/attendance-sessions/${id}`),
    enabled: id !== undefined && id !== "",
  });

export function useCreateSession(batchId: EntityId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { date: string; topic: string }) => api.post<AttendanceSession>(`/batches/${batchId}/attendance`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.sessions(batchId) }),
  });
}

export function useSaveAttendance(batchId: EntityId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, records }: { sessionId: EntityId; records: AttendanceRecordInput[] }) =>
      api.put<AttendanceSessionDetail>(`/attendance-sessions/${sessionId}`, { records }),
    onSuccess: (_d, { sessionId }) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.session(sessionId) }),
        qc.invalidateQueries({ queryKey: keys.attendanceSummary(batchId) }),
      ]),
  });
}

// ---------- Attendance summary (ELAM-237) ----------
export const useBatchAttendanceSummary = (batchId: EntityId) =>
  useQuery({ queryKey: keys.attendanceSummary(batchId), queryFn: () => api.get<BatchAttendanceSummary>(`/batches/${batchId}/attendance-summary`) });

// ---------- Question bank (ELAM-251) ----------
export const useQuestions = (batchId: EntityId) =>
  useQuery({ queryKey: keys.questions(batchId), queryFn: () => api.get<Question[]>(`/batches/${batchId}/questions`) });

export function useCreateQuestion(batchId: EntityId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: QuestionInput) => api.post<Question>(`/batches/${batchId}/questions`, input),
    // Show the new question at once, then refetch to stay in step with the server.
    onSuccess: (q) => {
      qc.setQueryData<Question[]>(keys.questions(batchId), (old) => (old ? [q, ...old.filter((x) => String(x.id) !== String(q.id))] : [q]));
      return qc.invalidateQueries({ queryKey: keys.questions(batchId) });
    },
  });
}
