import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { EntityId } from "@/types/admin";
import type {
  Attempt, AttemptStatusInfo, AutosaveResult, SavedAnswer, StudentTest, StudentTestResults, StudentTestStatus, TestInput, TrainerTest, TrainerTestResults,
} from "@/types/tests";

/**
 * Epic 3 assessments (frontend ELAM-192, 194, 195, 196; backend ELAM-191, 192, 193).
 * Named in Jira: POST/GET /api/batches/:id/tests, POST /api/tests/:id/start,
 * PATCH /api/test-attempts/:id/autosave, POST /api/test-attempts/:id/submit, the results endpoints.
 * Assumed by frontend — please confirm: GET /api/student/tests, GET /api/student/tests/:id, GET /api/test-attempts/:id,
 * the response shapes in types/tests.ts and the error codes below.
 * Removed (ELAM-192 rework, 24 Dec 2026): PATCH /api/tests/:id/publish — tests are published when created, and their
 * status (SCHEDULED / OPEN / CLOSED) always comes from the server.
 */

/** Error codes the screens explain in plain words. Assumed names unless the backend confirms them. */
export const TestError = {
  INSUFFICIENT_BANK_QUESTIONS: "INSUFFICIENT_BANK_QUESTIONS",
  ATTENDANCE_BELOW_REQUIREMENT: "ATTENDANCE_BELOW_REQUIREMENT",
  TEST_NOT_OPEN: "TEST_NOT_OPEN",
  TEST_CLOSED: "TEST_CLOSED",
  NO_ATTEMPTS_LEFT: "NO_ATTEMPTS_LEFT",
  TEST_ALREADY_PASSED: "TEST_ALREADY_PASSED",
  ATTEMPT_IN_PROGRESS: "ATTEMPT_IN_PROGRESS",
  ATTEMPT_TIME_EXPIRED: "ATTEMPT_TIME_EXPIRED",
  ATTEMPT_ALREADY_SUBMITTED: "ATTEMPT_ALREADY_SUBMITTED",
  BATCH_CLOSED: "BATCH_CLOSED",
} as const;

export const testKeys = {
  batchTests: (batchId: EntityId) => ["tests", "batch", String(batchId)] as const,
  trainerResults: (testId: EntityId) => ["tests", "trainer-results", String(testId)] as const,
  studentTests: ["tests", "student"] as const,
  studentTest: (testId: EntityId) => ["tests", "student", String(testId)] as const,
  studentResults: (testId: EntityId) => ["tests", "student-results", String(testId)] as const,
  attempt: (attemptId: EntityId) => ["tests", "attempt", String(attemptId)] as const,
};

/**
 * ELAM-275 student label, mapped from two server values only — the test's status and the student's attempt state.
 * Eligibility, scores and time are never worked out here.
 *   attempt in progress → Ongoing · a submitted attempt → Completed · otherwise SCHEDULED → Upcoming,
 *   OPEN → Available, CLOSED → Closed (closed and never attempted).
 * A closed batch (the server's batch.status) can't take tests any more: anything not yet submitted shows Closed.
 */
export function studentLabel(info: Pick<AttemptStatusInfo, "test_status" | "attempt_status"> & { batch?: { status?: string } }): StudentTestStatus {
  if (info.attempt_status === "SUBMITTED") return "COMPLETED";
  if (info.batch?.status === "CLOSED") return "CLOSED";
  if (info.attempt_status === "IN_PROGRESS") return "ONGOING";
  if (info.test_status === "SCHEDULED") return "UPCOMING";
  if (info.test_status === "OPEN") return "AVAILABLE";
  return "CLOSED";
}

// ---------- Trainer (ELAM-191) ----------
export const useBatchTests = (batchId: EntityId) =>
  useQuery({ queryKey: testKeys.batchTests(batchId), queryFn: () => api.get<TrainerTest[]>(`/batches/${batchId}/tests`) });

export function useCreateTest(batchId: EntityId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TestInput) => api.post<TrainerTest>(`/batches/${batchId}/tests`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: testKeys.batchTests(batchId) }),
  });
}

export const useTrainerTestResults = (testId: EntityId) =>
  useQuery({ queryKey: testKeys.trainerResults(testId), queryFn: () => api.get<TrainerTestResults>(`/trainer/tests/${testId}/results`) });

// ---------- Student (ELAM-192 backend) ----------
/** Assumed — please confirm: GET /api/student/tests lists the student's published tests across their batches. */
export const useStudentTests = () => useQuery({ queryKey: testKeys.studentTests, queryFn: () => api.get<StudentTest[]>("/student/tests") });

/** Assumed — please confirm: GET /api/student/tests/:id (same shape as one list item). */
export const useStudentTest = (testId: EntityId) =>
  useQuery({ queryKey: testKeys.studentTest(testId), queryFn: () => api.get<StudentTest>(`/student/tests/${testId}`) });

/** Starts (or retakes) a test. The returned attempt is put in the cache so the runner opens without another request. */
export function useStartTest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (testId: EntityId) => api.post<Attempt>(`/tests/${testId}/start`),
    // A refusal can mean the test or its batch changed (e.g. 409 BATCH_CLOSED): refetch so the page shows the new state.
    onError: (_e, testId) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: testKeys.studentTests }),
        qc.invalidateQueries({ queryKey: testKeys.studentTest(testId) }),
      ]),
    onSuccess: (attempt, testId) => {
      qc.setQueryData(testKeys.attempt(attempt.attempt_id), attempt);
      return Promise.all([
        qc.invalidateQueries({ queryKey: testKeys.studentTests }),
        qc.invalidateQueries({ queryKey: testKeys.studentTest(testId) }),
      ]);
    },
  });
}

/**
 * Assumed — please confirm: GET /api/test-attempts/:id returns the start shape plus saved_answers (used to resume).
 * Never refetched in the background: the runner keeps its own answers while the attempt is open.
 */
export const useAttempt = (attemptId: EntityId) =>
  useQuery({
    queryKey: testKeys.attempt(attemptId),
    queryFn: () => api.get<Attempt>(`/test-attempts/${attemptId}`),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

export const autosaveAttempt = (attemptId: EntityId, answers: SavedAnswer[]) =>
  api.patch<AutosaveResult>(`/test-attempts/${attemptId}/autosave`, { answers });

export const submitAttempt = (attemptId: EntityId, answers: SavedAnswer[]) =>
  api.post<unknown>(`/test-attempts/${attemptId}/submit`, { answers });

export const useStudentTestResults = (testId: EntityId) =>
  useQuery({ queryKey: testKeys.studentResults(testId), queryFn: () => api.get<StudentTestResults>(`/student/tests/${testId}/results`) });

/** After a submit, drop every cached view of this test so the lists and results show the server's new numbers. */
export function useForgetTest() {
  const qc = useQueryClient();
  return (testId: EntityId, attemptId?: EntityId) => {
    if (attemptId !== undefined) qc.removeQueries({ queryKey: testKeys.attempt(attemptId) });
    return Promise.all([
      qc.invalidateQueries({ queryKey: testKeys.studentTests }),
      qc.invalidateQueries({ queryKey: testKeys.studentTest(testId) }),
      qc.invalidateQueries({ queryKey: testKeys.studentResults(testId) }),
    ]);
  };
}
