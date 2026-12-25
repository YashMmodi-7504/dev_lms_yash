import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { api } from "./client";
import type {
  Batch, BatchInput, Course, CourseDetail, CourseInput, CourseModule, EntityId, Institution, InstitutionInput,
  ModuleInput, Program, ProgramInput,
} from "@/types/admin";

/**
 * Epic 2 (ELAM-2) API hooks. Endpoints from ELAM-90 (programs), ELAM-9 (institutions),
 * ELAM-11 (courses) and ELAM-13 (batches). Paths marked "assumed" aren't named in the tickets yet.
 * Every mutation invalidates the lists it affects, so screens refresh without a page reload.
 * The trainer list for the batch form lives in api/users.ts (useTrainers).
 */

const keys = {
  programs: ["programs"] as const,
  institutions: ["institutions"] as const,
  courses: ["courses"] as const,
  course: (id: EntityId) => ["course", String(id)] as const,
  batches: ["batches"] as const,
  batch: (id: EntityId) => ["batch", String(id)] as const,
};

function useInvalidate() {
  const qc = useQueryClient();
  return (...list: QueryKey[]) => Promise.all(list.map((queryKey) => qc.invalidateQueries({ queryKey })));
}

// ---------- Programs (ELAM-91 / ELAM-90) ----------
export const usePrograms = () => useQuery({ queryKey: keys.programs, queryFn: () => api.get<Program[]>("/programs") });

export function useSaveProgram() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, input }: { id?: EntityId; input: ProgramInput }) =>
      id === undefined ? api.post<Program>("/programs", input) : api.put<Program>(`/programs/${id}`, input),
    onSuccess: () => invalidate(keys.programs, keys.batches),
  });
}

// ---------- Institutions (ELAM-10 / ELAM-9) ----------
export const useInstitutions = () => useQuery({ queryKey: keys.institutions, queryFn: () => api.get<Institution[]>("/institutions") });

export function useSaveInstitution() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, input }: { id?: EntityId; input: InstitutionInput }) =>
      id === undefined ? api.post<Institution>("/institutions", input) : api.put<Institution>(`/institutions/${id}`, input),
    onSuccess: () => invalidate(keys.institutions, keys.batches),
  });
}

// ---------- Delete / archive / reactivate for programs and institutions (ELAM-6) ----------
export type LifecycleAction = "delete" | "archive" | "reactivate";

export function useLifecycleAction(entity: "programs" | "institutions") {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, action }: { id: EntityId; action: LifecycleAction }) =>
      action === "delete" ? api.delete<void>(`/${entity}/${id}`) : api.patch<unknown>(`/${entity}/${id}/${action}`),
    onSuccess: () => invalidate(keys[entity], keys.batches),
  });
}

// ---------- Courses (ELAM-12 / ELAM-11) ----------
export const useCourses = () => useQuery({ queryKey: keys.courses, queryFn: () => api.get<Course[]>("/courses") });

export const useCourse = (id: EntityId) =>
  useQuery({ queryKey: keys.course(id), queryFn: () => api.get<CourseDetail>(`/courses/${id}`) });

export function useSaveCourse() {
  const invalidate = useInvalidate();
  return useMutation({
    // PUT /api/courses/:id is assumed.
    mutationFn: ({ id, input }: { id?: EntityId; input: CourseInput }) =>
      id === undefined ? api.post<Course>("/courses", input) : api.put<Course>(`/courses/${id}`, input),
    onSuccess: (_c, { id }) => invalidate(keys.courses, keys.batches, ...(id === undefined ? [] : [keys.course(id)])),
  });
}

export function useDeleteCourse() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: EntityId) => api.delete<void>(`/courses/${id}`), // assumed
    onSuccess: () => invalidate(keys.courses),
  });
}

export function usePublishCourse() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: EntityId) => api.patch<Course>(`/courses/${id}/publish`),
    onSuccess: (_c, id) => invalidate(keys.courses, keys.course(id)),
  });
}

function moduleForm(input: ModuleInput): FormData {
  const fd = new FormData();
  fd.append("title", input.title);
  fd.append("material_type", input.material_type);
  if (input.material_type === "PDF" && input.file) fd.append("file", input.file);
  if (input.material_type === "VIDEO_LINK" && input.material_url) fd.append("material_url", input.material_url);
  return fd;
}

export function useSaveModule(courseId: EntityId) {
  const invalidate = useInvalidate();
  return useMutation({
    // POST is from ELAM-11; PUT /api/courses/:id/modules/:moduleId is assumed. Both multipart.
    mutationFn: ({ moduleId, input }: { moduleId?: EntityId; input: ModuleInput }) =>
      moduleId === undefined
        ? api.post<CourseModule>(`/courses/${courseId}/modules`, moduleForm(input))
        : api.put<CourseModule>(`/courses/${courseId}/modules/${moduleId}`, moduleForm(input)),
    onSuccess: () => invalidate(keys.course(courseId), keys.courses),
  });
}

export function useDeleteModule(courseId: EntityId) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (moduleId: EntityId) => api.delete<void>(`/courses/${courseId}/modules/${moduleId}`), // assumed
    onSuccess: () => invalidate(keys.course(courseId), keys.courses),
  });
}

/** Optimistic: the list moves at once and rolls back if the server refuses. */
export function useReorderModules(courseId: EntityId) {
  const qc = useQueryClient();
  const key = keys.course(courseId);
  return useMutation({
    mutationFn: (moduleIds: EntityId[]) => api.patch<void>(`/courses/${courseId}/modules/order`, { module_ids: moduleIds }), // assumed
    onMutate: async (moduleIds) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<CourseDetail>(key);
      if (previous) {
        const byId = new Map(previous.modules.map((m) => [String(m.id), m]));
        const modules = moduleIds.flatMap((id, i) => {
          const m = byId.get(String(id));
          return m ? [{ ...m, sequence_order: i + 1 }] : [];
        });
        qc.setQueryData<CourseDetail>(key, { ...previous, modules });
      }
      return { previous };
    },
    onError: (_e, _ids, ctx) => { if (ctx?.previous) qc.setQueryData(key, ctx.previous); },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
}

// ---------- Batches (ELAM-14 / ELAM-13) ----------
export const useBatches = () => useQuery({ queryKey: keys.batches, queryFn: () => api.get<Batch[]>("/batches") });

/**
 * ELAM-322/323: the batches of one program (GET /api/batches?program_id=). The list is also filtered here by
 * program_id in case the server ignores the filter (assumed until the backend confirms it).
 */
export const useProgramBatches = (programId: EntityId | undefined) =>
  useQuery({
    queryKey: [...keys.batches, "program", String(programId ?? "")],
    queryFn: async () => (await api.get<Batch[]>("/batches", { program_id: programId })).filter((b) => String(b.program_id) === String(programId)),
    enabled: programId !== undefined && programId !== "",
  });

export const useBatch = (id: EntityId) => useQuery({ queryKey: keys.batch(id), queryFn: () => api.get<Batch>(`/batches/${id}`) });

export function useSaveBatch() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, input }: { id?: EntityId; input: BatchInput }) =>
      id === undefined ? api.post<Batch>("/batches", input) : api.put<Batch>(`/batches/${id}`, input),
    onSuccess: (_b, { id }) => invalidate(keys.batches, keys.programs, keys.institutions, ...(id === undefined ? [] : [keys.batch(id)])),
  });
}

export function useDeleteBatch() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: EntityId) => api.delete<void>(`/batches/${id}`),
    onSuccess: () => invalidate(keys.batches, keys.programs, keys.institutions),
  });
}
