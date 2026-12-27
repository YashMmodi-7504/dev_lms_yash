import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { api, ApiError, http } from "./client";
import type { EntityId } from "@/types/admin";
import type { LearningBatch } from "@/types/learning";
import type {
  AvailableStudent, MySubmission, MyTeam, ParticipationInfo, ProjectConfigInput, ProjectRules, ReviewInput, SubmissionDetail,
  SubmissionListItem, Team,
} from "@/types/projects";
import { downloadBlob } from "@/lib/download";

/**
 * Epic 4 (ELAM-4) capstone hooks.
 * - Project configuration (ELAM-25, API ELAM-24): PATCH /batches/:id/project-config (named in Jira). The saved values are read
 *   from the batch data the screens already load (GET /trainer/batches, GET /student/enrollments) — assumed fields.
 * - Participation (ELAM-27, API ELAM-26): my-team, available-students, teams, solo, remove member (named; shapes assumed).
 * - Submission (ELAM-333, API ELAM-87): POST /teams/:id/submit and /batches/:id/project/submit (named in ELAM-87 subtasks
 *   325 / 331), GET /batches/:id/my-submission (named; shape assumed).
 * - Trainer review (ELAM-351, API ELAM-342): every path assumed — please confirm.
 * The server decides eligibility, permissions, deadlines and review status; nothing here works them out.
 */

export const projectKeys = {
  trainerBatches: ["trainer", "batches"] as const, // same key as api/trainer.ts
  enrollments: ["student", "enrollments"] as const, // same key as api/student.ts
  myTeam: (batchId: EntityId) => ["projects", "my-team", String(batchId)] as const,
  available: (batchId: EntityId) => ["projects", "available", String(batchId)] as const,
  mySubmission: (batchId: EntityId) => ["projects", "my-submission", String(batchId)] as const,
  submissions: (batchId: EntityId) => ["projects", "submissions", String(batchId)] as const,
  submission: (id: EntityId) => ["projects", "submission", String(id)] as const,
};

function useInvalidate() {
  const qc = useQueryClient();
  return (...list: QueryKey[]) => Promise.all(list.map((queryKey) => qc.invalidateQueries({ queryKey })));
}

/** Error codes the Epic 4 endpoints are assumed to return (see docs/API_CONTRACT.md §2.14). */
export const ProjectError = {
  PROJECT_NOT_CONFIGURED: "PROJECT_NOT_CONFIGURED",
  DEADLINE_OUT_OF_RANGE: "DEADLINE_OUT_OF_RANGE",
  ALREADY_IN_TEAM: "ALREADY_IN_TEAM",
  STUDENT_NOT_IN_BATCH: "STUDENT_NOT_IN_BATCH",
  TEAM_SIZE_EXCEEDED: "TEAM_SIZE_EXCEEDED",
  SOLO_NOT_ALLOWED: "SOLO_NOT_ALLOWED",
  TEAM_NOT_ALLOWED: "TEAM_NOT_ALLOWED",
  NOT_TEAM_LEADER: "NOT_TEAM_LEADER",
  CANNOT_REMOVE_LEADER: "CANNOT_REMOVE_LEADER",
  DEADLINE_PASSED: "DEADLINE_PASSED",
  ALREADY_APPROVED: "ALREADY_APPROVED",
  INVALID_FILE: "INVALID_FILE",
  INVALID_REPO_URL: "INVALID_REPO_URL",
  RESUBMIT_NOT_ALLOWED: "RESUBMIT_NOT_ALLOWED",
  INVALID_REVIEW_STATUS: "INVALID_REVIEW_STATUS",
  SCORE_OUT_OF_RANGE: "SCORE_OUT_OF_RANGE",
  NOT_LATEST_VERSION: "NOT_LATEST_VERSION",
  BATCH_CLOSED: "BATCH_CLOSED",
  NOT_REGISTERED: "NOT_REGISTERED",
  /** Assumed (API_CONTRACT question 97): allow_solo sent for a program whose mode isn't BOTH. */
  SOLO_SETTING_LOCKED: "SOLO_SETTING_LOCKED",
} as const;

/** The message shown when Solo was turned off by the trainer after the page loaded. */
export const SOLO_TURNED_OFF = "Your trainer has turned off Solo participation for this batch";

export interface ParticipationOptions {
  /** The student may register Solo. */
  solo: boolean;
  /** The student may create or join a team. */
  team: boolean;
  /** BOTH program where Solo is closed (the trainer hasn't allowed it): show the quiet note. */
  soloOffByTrainer: boolean;
}

/**
 * The ONE place the frontend reads who may go Solo or form a team (trainer Solo permission, API_CONTRACT §2.16).
 * Uses the backend's `solo_allowed` / `team_allowed` when sent. If the backend hasn't been updated yet and they're
 * missing, falls back to the program mode plus the batch's `allow_solo` (see API_CONTRACT question 96) — the same
 * rule the backend is expected to apply. A missing `allow_solo` counts as false (the agreed default, question 95).
 */
export function getParticipationOptions(rules: ProjectRules | null | undefined, info?: ParticipationInfo | null): ParticipationOptions {
  const mode = info?.project_mode ?? rules?.project_mode ?? null;
  const solo = typeof info?.solo_allowed === "boolean"
    ? info.solo_allowed
    : mode === "SOLO" || (mode === "BOTH" && info?.allow_solo === true);
  const team = typeof info?.team_allowed === "boolean" ? info.team_allowed : mode === "TEAM" || mode === "BOTH";
  return { solo, team, soloOffByTrainer: mode === "BOTH" && !solo };
}

/** Plain-language title and message for an Epic 4 error. Never shows a raw code. */
export function explainProjectError(err: unknown): { title: string; message: string } {
  const e = err instanceof ApiError ? err : null;
  switch (e?.code) {
    case ProjectError.PROJECT_NOT_CONFIGURED: return { title: "The project isn't published yet", message: "Your trainer hasn't set up the project for this batch yet. Try again later." };
    case ProjectError.DEADLINE_OUT_OF_RANGE: return { title: "Check the deadline", message: "The submission deadline must fall within the batch's start and end dates." };
    case ProjectError.ALREADY_IN_TEAM: return { title: "Already registered", message: "You or a student you picked is already in a team or participating solo. Refresh the list and try again." };
    case ProjectError.STUDENT_NOT_IN_BATCH: return { title: "Student not in this batch", message: "Only students from this batch can join your team." };
    case ProjectError.TEAM_SIZE_EXCEEDED: return { title: "Too many members", message: "That's more members than this program allows, counting you as the leader." };
    case ProjectError.SOLO_NOT_ALLOWED: return { title: "Solo isn't allowed", message: "Solo participation isn't open for this batch. Create a team instead." };
    case ProjectError.SOLO_SETTING_LOCKED: return { title: "Solo is set by the program", message: "This program's project mode decides solo participation, so it can't be changed for this batch." };
    case ProjectError.TEAM_NOT_ALLOWED: return { title: "Teams aren't allowed", message: "This program only allows solo participation." };
    case ProjectError.NOT_TEAM_LEADER: return { title: "Only the Team Leader can do this", message: "Ask your Team Leader to make the change or submit." };
    case ProjectError.CANNOT_REMOVE_LEADER: return { title: "You can't remove yourself", message: "The Team Leader stays in the team." };
    case ProjectError.DEADLINE_PASSED: return { title: "The deadline has passed", message: "Submissions are closed for this project." };
    case ProjectError.ALREADY_APPROVED: return { title: "Already approved", message: "This project has been approved, so it can't be changed or resubmitted." };
    case ProjectError.INVALID_FILE: return { title: "That file can't be used", message: "Upload a .pdf, .ppt, .ipynb, .py or .zip file of up to 20 MB." };
    case ProjectError.INVALID_REPO_URL: return { title: "Check the GitHub link", message: "Enter a full link like https://github.com/owner/repo." };
    case ProjectError.RESUBMIT_NOT_ALLOWED: return { title: "Resubmitting isn't open", message: "You can resubmit only after your trainer asks for changes." };
    case ProjectError.INVALID_REVIEW_STATUS: return { title: "Choose an outcome", message: "Pick Approved or Needs changes." };
    case ProjectError.SCORE_OUT_OF_RANGE: return { title: "Check the score", message: "The score is outside the allowed range." };
    case ProjectError.NOT_LATEST_VERSION: return { title: "A newer version exists", message: "The student has resubmitted since you opened this. Review the latest version." };
    case ProjectError.NOT_REGISTERED: return { title: "Register first", message: "Choose solo or create a team first." };
    case ProjectError.BATCH_CLOSED: return { title: "This batch is closed", message: "Closed batches are read-only." };
    case "BATCH_ACCESS_DENIED":
    case "FORBIDDEN": return { title: "You don't have access", message: "This isn't one of your batches." };
    case "VALIDATION_ERROR": return { title: "Check the form", message: e?.message || "Some fields need fixing." };
    case "NETWORK_ERROR": return { title: "Can't reach the server", message: "Check your connection and try again." };
    default: return { title: "That didn't work", message: "Something went wrong. Please try again." };
  }
}

/** Re-throws an error with its plain-language message, for ConfirmActionDialog (which shows `message`). */
export function withPlainMessage(err: unknown): never {
  const e = err instanceof ApiError ? err : new ApiError(0, "UNKNOWN", "Something went wrong.");
  throw new ApiError(e.status, e.code, explainProjectError(e).message, e.details);
}

const unwrap = <T,>(body: unknown): T =>
  body && typeof body === "object" && "success" in body && "data" in body ? (body as { data: T }).data : (body as T);

// ---------- ELAM-295 project configuration ----------
export function useSaveProjectConfig(batchId: EntityId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ProjectConfigInput) => api.patch<Partial<LearningBatch>>(`/batches/${batchId}/project-config`, input),
    // The form updates from the response: merge the server's values into the cached batch, then refetch.
    onSuccess: (res) => {
      qc.setQueryData<LearningBatch[]>(projectKeys.trainerBatches, (old) =>
        old?.map((b) => (String(b.id) === String(batchId) ? {
          ...b,
          project_title: res.project_title ?? null,
          project_brief: res.project_brief ?? null,
          project_deadline: res.project_deadline ?? null,
          project_rules: res.project_rules ?? b.project_rules,
          allow_solo: res.allow_solo ?? b.allow_solo ?? null,
          solo_participant_count: res.solo_participant_count ?? b.solo_participant_count ?? null,
        } : b)),
      );
      // The Solo permission changes what students of this batch can choose.
      return Promise.all([
        qc.invalidateQueries({ queryKey: projectKeys.trainerBatches }),
        qc.invalidateQueries({ queryKey: projectKeys.myTeam(batchId) }),
        qc.invalidateQueries({ queryKey: projectKeys.available(batchId) }),
        qc.invalidateQueries({ queryKey: projectKeys.enrollments }),
      ]);
    },
  });
}

// ---------- ELAM-307 participation ----------
export const useMyTeam = (batchId: EntityId, enabled = true) =>
  useQuery({ queryKey: projectKeys.myTeam(batchId), queryFn: () => api.get<MyTeam>(`/batches/${batchId}/my-team`), enabled });

export const useAvailableStudents = (batchId: EntityId, enabled = true) =>
  useQuery({ queryKey: projectKeys.available(batchId), queryFn: () => api.get<AvailableStudent[]>(`/batches/${batchId}/available-students`), enabled });

function useParticipationMutation<V, R>(batchId: EntityId, fn: (v: V) => Promise<R>) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => invalidate(projectKeys.myTeam(batchId), projectKeys.available(batchId), projectKeys.mySubmission(batchId)),
  });
}

/** POST /batches/:id/teams with only the selected batchmates (field name `member_ids` assumed). */
export const useCreateTeam = (batchId: EntityId) =>
  useParticipationMutation(batchId, (member_ids: EntityId[]) => api.post<Team | MyTeam>(`/batches/${batchId}/teams`, { member_ids }));

export const useRegisterSolo = (batchId: EntityId) =>
  useParticipationMutation(batchId, () => api.post<MyTeam>(`/batches/${batchId}/solo`));

export const useRemoveMember = (batchId: EntityId) =>
  useParticipationMutation(batchId, ({ teamId, studentId }: { teamId: EntityId; studentId: EntityId }) =>
    api.delete<Team | MyTeam>(`/teams/${teamId}/members/${studentId}`));

// ---------- ELAM-340 submission ----------
export const useMySubmission = (batchId: EntityId, enabled = true) =>
  useQuery({ queryKey: projectKeys.mySubmission(batchId), queryFn: () => api.get<MySubmission>(`/batches/${batchId}/my-submission`), enabled });

export type SubmitPayload = { kind: "file"; file: File } | { kind: "repo"; repo_url: string };

/**
 * Team leader → POST /teams/:teamId/submit; solo → POST /batches/:id/project/submit. Multipart `file`, or JSON `{ repo_url }`
 * (field names assumed). Uses the shared axios instance directly for upload progress; the login token is still sent.
 */
export function useSubmitProject(batchId: EntityId) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ payload, teamId, onProgress }: { payload: SubmitPayload; teamId?: EntityId | null; onProgress?: (pct: number) => void }) => {
      const url = teamId !== undefined && teamId !== null ? `/teams/${teamId}/submit` : `/batches/${batchId}/project/submit`;
      if (payload.kind === "repo") return api.post<unknown>(url, { repo_url: payload.repo_url });
      const fd = new FormData();
      fd.append("file", payload.file);
      const res = await http.post(url, fd, {
        onUploadProgress: (ev) => { if (ev.total) onProgress?.(Math.round((ev.loaded / ev.total) * 100)); },
      });
      onProgress?.(100);
      return unwrap<unknown>(res.data);
    },
    onSuccess: () => invalidate(projectKeys.mySubmission(batchId), projectKeys.submissions(batchId)),
  });
}

/** Downloads a submission file through the API client (with the login token). `/api/...` paths are made relative. */
async function fetchFile(url: string): Promise<Blob> {
  if (/^https?:\/\//.test(url) && !url.includes("/api/")) {
    const r = await fetch(url);
    if (!r.ok) throw new ApiError(r.status, `HTTP_${r.status}`, "Couldn't download the file.");
    return r.blob();
  }
  const path = url.replace(/^.*?\/api\//, "/");
  const res = await http.get<Blob>(path, { responseType: "blob" });
  return res.data;
}

export async function downloadSubmissionFile(url: string, name: string) {
  downloadBlob(await fetchFile(url), name);
}

/** Opens a PDF in a new tab from a blob (so the login token is sent). */
export async function openSubmissionPdf(url: string) {
  const tab = window.open("", "_blank");
  try {
    const blob = await fetchFile(url);
    const pdf = blob.type === "application/pdf" ? blob : new Blob([blob], { type: "application/pdf" });
    const href = URL.createObjectURL(pdf);
    if (tab) tab.location.href = href; else window.open(href, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}

// ---------- ELAM-359 trainer review (all assumed) ----------
export const useProjectSubmissions = (batchId: EntityId) =>
  useQuery({ queryKey: projectKeys.submissions(batchId), queryFn: () => api.get<SubmissionListItem[]>(`/batches/${batchId}/project-submissions`) });

export const useSubmissionDetail = (id: EntityId | undefined) =>
  useQuery({
    queryKey: projectKeys.submission(id ?? ""),
    queryFn: () => api.get<SubmissionDetail>(`/project-submissions/${id}`),
    enabled: id !== undefined && id !== "",
  });

export function useReviewSubmission(batchId: EntityId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: EntityId; input: ReviewInput }) => api.post<SubmissionDetail>(`/project-submissions/${id}/review`, input),
    // Details and list update at once from the response, then refetch.
    onSuccess: (res, { id }) => {
      qc.setQueryData<SubmissionDetail>(projectKeys.submission(id), (old) => (old ? { ...old, ...res } : res));
      qc.setQueryData<SubmissionListItem[]>(projectKeys.submissions(batchId), (old) =>
        old?.map((r) => (String(r.id) === String(id) ? { ...r, status: res.status ?? r.status, score: res.score ?? r.score } : r)));
      return Promise.all([
        qc.invalidateQueries({ queryKey: projectKeys.submission(id) }),
        qc.invalidateQueries({ queryKey: projectKeys.submissions(batchId) }),
      ]);
    },
    // A stale review (the student resubmitted, or it was approved elsewhere): reload so the latest version shows.
    onError: (err, { id }) => {
      if (err instanceof ApiError && (err.code === ProjectError.NOT_LATEST_VERSION || err.code === ProjectError.ALREADY_APPROVED)) {
        void qc.invalidateQueries({ queryKey: projectKeys.submission(id) });
        void qc.invalidateQueries({ queryKey: projectKeys.submissions(batchId) });
      }
    },
  });
}
