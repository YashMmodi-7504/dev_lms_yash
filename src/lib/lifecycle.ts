import { ApiError } from "@/api/client";
import { ErrorCode } from "@/api/errorCodes";

interface BlockingBatch { code: string; status?: string; }

export interface LifecycleExplanation {
  title: string;
  message: string;
  batches: BlockingBatch[];
  /** Batches the server counted but didn't list. */
  moreCount: number;
  canArchiveInstead: boolean;
}

/** Reads `details.batches` as either `string[]` or `[{ id, code | batch_code, status }]`. */
function readBatches(details: Record<string, unknown> | undefined): { batches: BlockingBatch[]; count: number } {
  const raw = details?.batches;
  const batches: BlockingBatch[] = [];
  if (Array.isArray(raw)) {
    for (const b of raw) {
      if (typeof b === "string") batches.push({ code: b });
      else if (b && typeof b === "object") {
        const o = b as Record<string, unknown>;
        const code = typeof o.code === "string" ? o.code : typeof o.batch_code === "string" ? o.batch_code : null;
        if (code) batches.push({ code, status: typeof o.status === "string" ? o.status : undefined });
      }
    }
  }
  const count = typeof details?.count === "number" ? details.count : batches.length;
  return { batches, count };
}

/**
 * Turns a refused delete / archive / publish into plain words for the confirm dialog.
 * `entityLabel` is lower-case, e.g. "program", "institution", "course".
 */
export function explainLifecycleError(err: unknown, entityLabel: string): LifecycleExplanation {
  const e = err instanceof ApiError ? err : null;
  const { batches, count } = readBatches(e?.details);
  const base = { batches, moreCount: Math.max(0, count - batches.length), canArchiveInstead: false };
  const server = e?.message;

  switch (e?.code) {
    case ErrorCode.ENTITY_HAS_ACTIVE_BATCHES:
      return { ...base, title: `This ${entityLabel} has active batches`, message: `It's still used by ${count === 1 ? "an active batch" : `${count} active batches`}. Close ${count === 1 ? "it" : "them"} first, then try again.` };
    case ErrorCode.ENTITY_HAS_CLOSED_BATCHES_ARCHIVE_ONLY:
      return { ...base, canArchiveInstead: true, title: `This ${entityLabel} can't be deleted`, message: `It has past batches, and their records must be kept. You can archive it instead: it stays in reports and certificate checks but can't be used for new batches.` };
    case ErrorCode.CERTIFICATE_GENERATION_IN_PROGRESS:
      return { ...base, title: "Certificates are still being generated", message: "Wait until the certificate PDFs for these batches are ready, then try again." };
    case ErrorCode.ENTITY_HAS_LINKED_RECORDS:
      return { ...base, title: `This ${entityLabel} is still linked to other records`, message: server ?? "Remove the linked records first, then try again." };
    case ErrorCode.COURSE_IN_USE:
      return { ...base, title: "This course is used by batches", message: server ?? "Courses that batches use can't be deleted." };
    case ErrorCode.MODULE_HAS_PROGRESS:
      return { ...base, title: "Students have started this module", message: server ?? "Modules with student progress can't be deleted." };
    case ErrorCode.BATCH_CLOSED:
      return { ...base, title: "This batch is closed", message: "Closed batches can't be changed or deleted. Their records are kept." };
    case ErrorCode.BATCH_HAS_RECORDS:
      return { ...base, title: "This batch has students or records", message: server ?? "Batches with students, attendance or results can't be deleted." };
    default:
      return { ...base, title: "That didn't work", message: server ?? "Something went wrong. Please try again." };
  }
}
