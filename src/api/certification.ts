import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "./client";
import { publicGet } from "./publicClient";
import { getFile } from "@/lib/download";
import type { EntityId } from "@/types/admin";
import type { CloseBatchResult, EligibilityResults, VerifyResult } from "@/types/certification";

/**
 * Epic 5 (ELAM-5) — certification hooks. All endpoints are assumed by the frontend until the backend confirms them
 * (docs/API_CONTRACT.md §2.15):
 *   POST /api/admin/batches/:id/close                → CloseBatchResult           (ELAM-29, backend ELAM-28)
 *   GET  /api/admin/batches/:id/eligibility          → EligibilityResults         (ELAM-29, backend ELAM-28)
 *   GET  /api/student/batches/:id/certificate        → application/pdf            (ELAM-31, backend ELAM-30)
 *   GET  /api/public/verify/:certificateUid (no auth) → VerifyResult              (ELAM-402, backend ELAM-88)
 * The browser never decides eligibility or validity: it shows what these return.
 */

export const certKeys = {
  eligibility: (batchId: EntityId) => ["eligibility", String(batchId)] as const,
  verify: (uid: string) => ["verify", uid] as const,
};

// ---------- ELAM-29 ----------
/** Close a batch. On success the batch lists, the batch, its eligibility and the reports are refetched. */
export function useCloseBatch(batchId: EntityId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<CloseBatchResult>(`/admin/batches/${batchId}/close`),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["batches"] }),
        qc.invalidateQueries({ queryKey: ["batch", String(batchId)] }),
        qc.invalidateQueries({ queryKey: certKeys.eligibility(batchId) }),
        qc.invalidateQueries({ queryKey: ["admin-reports"] }), // the dashboard reads the same report query
      ]),
  });
}

/** Plain words for a refused close (the server's codes are never shown). */
export function explainCloseError(e: unknown): string {
  const err = e instanceof ApiError ? e : null;
  switch (err?.code) {
    case "BATCH_ALREADY_CLOSED": return "This batch is already closed.";
    case "BATCH_NOT_CLOSABLE": return err.message || "This batch can't be closed yet.";
    default:
      if (err?.status === 403) return "Only a Super Admin can close batches.";
      if (err?.status === 0) return "Can't reach the server. Check your connection and try again.";
      return "Couldn't close the batch. Please try again.";
  }
}

/** Eligibility results; refetched every 5 seconds only while the server says PENDING. */
export function useEligibility(batchId: EntityId, enabled: boolean) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: certKeys.eligibility(batchId),
    queryFn: () => api.get<EligibilityResults>(`/admin/batches/${batchId}/eligibility`),
    enabled,
    refetchInterval: (query) => (query.state.data?.status === "PENDING" ? 5000 : false),
  });
  // When a check seen as PENDING finishes, the certification numbers change: refetch the reports and dashboard
  // (and the batch lists), so nobody sees the old "—" until the cache expires.
  const status = q.data?.status;
  const seenPending = useRef(false);
  useEffect(() => {
    if (status === "PENDING") seenPending.current = true;
    else if (status === "COMPLETED" && seenPending.current) {
      seenPending.current = false;
      void qc.invalidateQueries({ queryKey: ["admin-reports"] });
      void qc.invalidateQueries({ queryKey: ["batches"] });
    }
  }, [status, qc]);
  return q;
}

// ---------- ELAM-31 ----------
/** The issued certificate PDF. Errors are ApiErrors read from the JSON body (CERTIFICATE_NOT_ISSUED, …). */
export async function fetchCertificatePdf(batchId: EntityId) {
  const file = await getFile(`/student/batches/${batchId}/certificate`);
  const type = file.contentType.toLowerCase();
  if (type && !type.includes("pdf")) throw new ApiError(200, "NOT_A_PDF", "The server didn't send a PDF file.");
  return file;
}

export function explainCertificateError(e: unknown): string {
  const err = e instanceof ApiError ? e : null;
  switch (err?.code) {
    case "CERTIFICATE_NOT_FOUND": return "We couldn't find this certificate.";
    case "CERTIFICATE_NOT_ISSUED": return "This certificate hasn't been issued yet.";
    case "CERTIFICATE_REVOKED": return "This certificate has been revoked.";
    case "NOT_A_PDF": return "The certificate file couldn't be opened. Please try again later.";
    default:
      if (err?.status === 403) return "You don't have access to this certificate.";
      if (err?.status === 0) return "Can't reach the server. Check your connection and try again.";
      return "Couldn't get the certificate. Please try again.";
  }
}

// ---------- ELAM-402 ----------
/** Allowed certificate IDs: 1–128 letters, digits, "-" or "_". Anything else is refused without calling the API. */
export const CERT_UID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Public verification: no token, no sign-in redirect (publicClient). One request per ID, no automatic retry.
 * A 404 is read as NOT_FOUND (the backend may answer 404 or 200 { status: "NOT_FOUND" }).
 */
export const useVerifyCertificate = (uid: string, enabled: boolean) =>
  useQuery({
    queryKey: certKeys.verify(uid),
    queryFn: async (): Promise<VerifyResult> => {
      try {
        return await publicGet<VerifyResult>(`/public/verify/${encodeURIComponent(uid)}`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return { status: "NOT_FOUND" };
        throw e;
      }
    },
    enabled,
    retry: false,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
