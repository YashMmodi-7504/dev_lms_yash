import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { api, ApiError, http } from "./client";
import type { EntityId, Trainer } from "@/types/admin";
import type { BatchRoster, ImportResult, ImportRow, ImportRowStatus, User, UserInput, UserListPage, UserListQuery } from "@/types/users";

/**
 * User directory (ELAM-139 / ELAM-138) and student CSV import (ELAM-137 / ELAM-136).
 * Every endpoint and shape here is assumed by the frontend until the backend confirms it.
 */

const keys = {
  users: ["users"] as const,
  userList: (q: UserListQuery) => ["users", "list", q] as const,
  failedInvites: ["users", "failed-invites"] as const,
  user: (id: EntityId) => ["user", String(id)] as const,
  // Under ["users"], so every user change (edit, deactivate, resend) refreshes an open roster too.
  roster: (batchId: EntityId) => ["users", "roster", String(batchId)] as const,
  trainers: ["trainers"] as const,
  // Same keys as api/admin.ts, so the batch screens refresh after an import.
  batches: ["batches"] as const,
  batch: (id: EntityId) => ["batch", String(id)] as const,
};

function useInvalidate() {
  const qc = useQueryClient();
  return (...list: QueryKey[]) => Promise.all(list.map((queryKey) => qc.invalidateQueries({ queryKey })));
}

/** Accepts `{ items, total, page, limit }` or a plain array (treated as one page). */
export function toUserPage(body: unknown, fallback: Pick<UserListQuery, "page" | "limit">): UserListPage {
  if (Array.isArray(body)) return { items: body as User[], total: body.length, page: 1, limit: Math.max(body.length, fallback.limit) };
  const o = (body ?? {}) as Partial<UserListPage>;
  const items = Array.isArray(o.items) ? o.items : [];
  return {
    items,
    total: typeof o.total === "number" ? o.total : items.length,
    page: typeof o.page === "number" ? o.page : fallback.page,
    limit: typeof o.limit === "number" ? o.limit : fallback.limit,
  };
}

const cleanQuery = (q: UserListQuery) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== ""));

// ---------- Directory (ELAM-164–171, 174) ----------
export const useUsers = (q: UserListQuery) =>
  useQuery({
    queryKey: keys.userList(q),
    queryFn: async () => toUserPage(await api.get<unknown>("/users", cleanQuery(q)), q),
    placeholderData: keepPreviousData,
  });

/** Count for the "N invites failed" chip. Read from the server's `total`, never counted here. */
export const useFailedInviteCount = () =>
  useQuery({
    queryKey: keys.failedInvites,
    queryFn: async () => toUserPage(await api.get<unknown>("/users", { email_status: "FAILED", page: 1, limit: 1 }), { page: 1, limit: 1 }).total,
  });

export const useUser = (id: EntityId | undefined) =>
  useQuery({ queryKey: keys.user(id ?? ""), queryFn: () => api.get<User>(`/users/${id}`), enabled: id !== undefined && id !== "" });

function useUserMutation<V>(fn: (v: V) => Promise<unknown>, affected: (v: V) => QueryKey[] = () => []) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: fn, onSuccess: (_d, v) => invalidate(keys.users, keys.trainers, ...affected(v)) });
}

export const useSaveUser = () =>
  useUserMutation(
    ({ id, input }: { id?: EntityId; input: UserInput }) => (id === undefined ? api.post<User>("/users", input) : api.put<User>(`/users/${id}`, input)),
    ({ id }) => (id === undefined ? [] : [keys.user(id)]),
  );

export const useDeactivateUser = () => useUserMutation((id: EntityId) => api.patch<User>(`/users/${id}/deactivate`), (id) => [keys.user(id)]);

export const useResendInvite = () => useUserMutation((id: EntityId) => api.post<unknown>(`/users/${id}/resend-invite`), (id) => [keys.user(id)]);

/** Batch form trainer list: active trainers only (GET /api/users?role=TRAINER&is_active=true&limit=100). */
export const useTrainers = () =>
  useQuery({
    queryKey: keys.trainers,
    queryFn: async (): Promise<Trainer[]> =>
      toUserPage(await api.get<unknown>("/users", { role: "TRAINER", is_active: "true", limit: 100 }), { page: 1, limit: 100 }).items
        .map((u) => ({ id: u.id, full_name: u.full_name, email: u.email, is_active: u.is_active })),
  });

// ---------- Browse by Program roster (ELAM-324) ----------
/** Assumed: GET /api/batches/:id/roster. Lists are shown exactly as sent. */
export const useBatchRoster = (batchId: EntityId | undefined) =>
  useQuery({
    queryKey: keys.roster(batchId ?? ""),
    queryFn: async (): Promise<BatchRoster> => {
      const o = ((await api.get<unknown>(`/batches/${batchId}/roster`)) ?? {}) as Partial<BatchRoster>;
      if (!o.batch) throw new ApiError(200, "UNEXPECTED_RESPONSE", "The server sent a reply we couldn't read.");
      return { batch: o.batch, trainers: Array.isArray(o.trainers) ? o.trainers : [], students: Array.isArray(o.students) ? o.students : [] };
    },
    enabled: batchId !== undefined && batchId !== "",
  });

// ---------- Student CSV import (ELAM-148–155) ----------
export const UNEXPECTED_RESPONSE = "UNEXPECTED_RESPONSE";

const STATUSES: ImportRowStatus[] = ["IMPORTED", "REJECTED", "DUPLICATE"];
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const str = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));

/**
 * Checks the import response and accepts both shapes: per-row `rows`, or the older `errors` list.
 * Counts are taken as sent; nothing is recalculated. Anything unreadable becomes a request failure.
 */
export function parseImportResult(body: unknown): ImportResult {
  const bad = () => new ApiError(200, UNEXPECTED_RESPONSE, "The server sent a reply we couldn't read.");
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad();
  const o = body as Record<string, unknown>;
  if (!isCount(o.total_rows) || !isCount(o.imported) || !isCount(o.rejected)) throw bad();
  if (o.duplicates !== undefined && o.duplicates !== null && !isCount(o.duplicates)) throw bad();

  let rows: ImportRow[] = [];
  let hasAllRows = false;
  if (Array.isArray(o.rows)) {
    hasAllRows = true;
    rows = o.rows.map((r) => {
      const x = (r ?? {}) as Record<string, unknown>;
      const status = STATUSES.includes(x.status as ImportRowStatus) ? (x.status as ImportRowStatus) : "REJECTED";
      return {
        row: Number(x.row) || 0,
        email: str(x.email),
        full_name: x.full_name === undefined ? undefined : str(x.full_name),
        status,
        errors: Array.isArray(x.errors) ? x.errors.map(str).filter(Boolean) : [],
      };
    });
  } else if (Array.isArray(o.errors)) {
    rows = o.errors.map((r) => {
      const x = (r ?? {}) as Record<string, unknown>;
      return { row: Number(x.row) || 0, email: str(x.email), status: "REJECTED" as const, errors: x.reason ? [str(x.reason)] : [] };
    });
  } else if (o.rejected > 0) {
    throw bad();
  }

  return {
    total_rows: o.total_rows,
    imported: o.imported,
    rejected: o.rejected,
    duplicates: isCount(o.duplicates) ? o.duplicates : undefined,
    rows,
    hasAllRows,
    error_csv_url: typeof o.error_csv_url === "string" && o.error_csv_url ? o.error_csv_url : undefined,
  };
}

export function useImportStudents(batchId: EntityId) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return parseImportResult(await api.post<unknown>(`/batches/${batchId}/import-students`, fd));
    },
    onSuccess: () => invalidate(keys.batch(batchId), keys.batches, keys.users),
  });
}

/**
 * Downloads the server's error file as a raw blob (no `{ success, data }` unwrapping).
 * Goes through the shared axios instance, so the login token is sent. A URL starting with
 * `/api/` is made relative to the API base; a full URL is used as is.
 */
export async function fetchErrorCsv(url: string): Promise<Blob> {
  const path = url.startsWith("/api/") ? url.slice(4) : url;
  const res = await http.get<Blob>(path, { responseType: "blob" });
  return res.data;
}
