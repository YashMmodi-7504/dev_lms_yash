import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { EntityId } from "@/types/admin";
import type {
  Attempt, AutosaveResult, SavedAnswer, StudentTest, StudentTestResults, TestInput, TestState, TrainerTest, TrainerTestResults,
} from "@/types/tests";

/**
 * Epic 3 assessments (frontend ELAM-192, 194, 195, 196; backend ELAM-191, 192, 193).
 * Named in Jira: POST/GET /api/batches/:id/tests, PATCH /api/tests/:id/publish, POST /api/tests/:id/start,
 * PATCH /api/test-attempts/:id/autosave, POST /api/test-attempts/:id/submit, the results endpoints.
 * Assumed by frontend — please confirm: GET /api/student/tests, GET /api/student/tests/:id, GET /api/test-attempts/:id,
 * the response shapes in types/tests.ts and the error codes below.
 */

/** Error codes the screens explain in plain words. Assumed names unless the backend confirms them. */
export const TestError = {
  INSUFFICIENT_BANK_QUESTIONS: "INSUFFICIENT_BANK_QUESTIONS",
  TEST_ALREADY_PUBLISHED: "TEST_ALREADY_PUBLISHED",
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
 * The status shown for a trainer's test: the server's when sent; otherwise derived for display only from
 * is_published and the window (assumed rule: draft → scheduled → open → closed).
 */
export function testState(t: TrainerTest, now = Date.now()): TestState {
  if (t.status) return t.status;
  if (!t.is_published) return "DRAFT";
  const opens = Date.parse(t.opens_at);
  const closes = Date.parse(t.closes_at);
  if (Number.isFinite(opens) && now < opens) return "SCHEDULED";
  if (Number.isFinite(closes) && now >= closes) return "CLOSED";
  return "OPEN";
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

export function usePublishTest(batchId: EntityId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (testId: EntityId) => api.patch<TrainerTest>(`/tests/${testId}/publish`),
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
