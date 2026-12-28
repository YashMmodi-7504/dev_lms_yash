import { ApiError, AUTH_EVENT_FORCE_PASSWORD_CHANGE, AUTH_EVENT_UNAUTHORIZED, authEvents, http } from "@/api/client";
import { ErrorCode } from "@/api/errorCodes";
import type { ApiErrorEnvelope } from "@/types/api";

/** Small helpers for files the browser saves: downloads, CSV text, sizes and timestamps; Epic 5 file fetching. */

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const cell = (v: string | number) => {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Builds CSV text from a header row and data rows, quoting cells that need it. */
export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export const csvBlob = (text: string) => new Blob([text], { type: "text/csv;charset=utf-8" });

/** 820 → "820 B", 12_700 → "12.4 KB", 1_300_000 → "1.2 MB". */
export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const dateTimeFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
export const formatDateTime = (d: Date | number) => dateTimeFmt.format(d);

/** Local time as YYYYMMDD-HHmm, for file names. */
export function fileStamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

// ---------- Epic 5: files from the API (certificate PDFs, report CSVs) ----------

/**
 * Reads the file name from a Content-Disposition header. Handles `filename*=UTF-8''…` (preferred, percent-encoded)
 * and `filename="…"` / `filename=…`. Path parts are stripped. Returns `fallback` when nothing usable is there.
 * The browser can only read this header if the server sends `Access-Control-Expose-Headers: Content-Disposition`.
 */
export function filenameFromContentDisposition(header: string | null | undefined, fallback: string): string {
  if (!header) return fallback;
  const clean = (s: string) => s.replace(/[\\/]/g, "_").replace(/[\u0000-\u001f]/g, "").trim();
  const star = /filename\*\s*=\s*([^;]+)/i.exec(header);
  if (star) {
    let v = star[1].trim().replace(/^"(.*)"$/, "$1");
    const parts = /^([\w-]*)'[^']*'(.*)$/.exec(v);
    if (parts) v = parts[2];
    try {
      const name = clean(decodeURIComponent(v));
      if (name) return name;
    } catch { /* bad percent-encoding: try the plain form */ }
  }
  const plain = /(?:^|;)\s*filename\s*=\s*("((?:[^"\\]|\\.)*)"|[^;]+)/i.exec(header);
  if (plain) {
    const name = clean(plain[2] !== undefined ? plain[2].replace(/\\(.)/g, "$1") : plain[1]);
    if (name) return name;
  }
  return fallback;
}

/** Turns an error body that came back as a Blob (because the request asked for a file) into a normal ApiError. */
export async function readBlobError(status: number, body: unknown): Promise<ApiError> {
  let code = `HTTP_${status}`;
  let message = "Something went wrong. Please try again.";
  let details: Record<string, unknown> | undefined;
  try {
    const text = body instanceof Blob ? await body.text() : typeof body === "string" ? body : "";
    const json = text ? (JSON.parse(text) as Partial<ApiErrorEnvelope>) : null;
    if (json && typeof json === "object") {
      if (typeof json.error_code === "string") code = json.error_code;
      if (typeof json.message === "string") message = json.message;
      if (json.details && typeof json.details === "object") details = json.details;
    }
  } catch { /* not JSON: keep the generic message */ }
  return new ApiError(status, code, message, details);
}

export interface FetchedFile {
  blob: Blob;
  /** Null when the response had no readable Content-Disposition file name. */
  filename: string | null;
  contentType: string;
}

/**
 * GET a file through the normal API instance (same base URL and token), as a Blob, without the { success, data } unwrap.
 * Error bodies (JSON inside a Blob) become a normal ApiError; a 401 tells the auth layer, as the API client does.
 */
export async function getFile(url: string, params?: object): Promise<FetchedFile> {
  const res = await http.get<Blob>(url, { params, responseType: "blob", validateStatus: () => true });
  if (res.status < 200 || res.status >= 300) {
    const err = await readBlobError(res.status, res.data);
    if (err.code === ErrorCode.FORCE_PASSWORD_CHANGE) authEvents.dispatchEvent(new Event(AUTH_EVENT_FORCE_PASSWORD_CHANGE));
    else if (res.status === 401) authEvents.dispatchEvent(new Event(AUTH_EVENT_UNAUTHORIZED));
    throw err;
  }
  const header = res.headers?.["content-disposition"] as string | undefined;
  const filename = filenameFromContentDisposition(header, "") || null;
  const contentType = String(res.headers?.["content-type"] ?? res.data?.type ?? "");
  return { blob: res.data, filename, contentType };
}

/** Saves a Blob as a download: a hidden <a download> is clicked, then the object URL is revoked. */
export function saveBlob(blob: Blob, filename: string) {
  downloadBlob(blob, filename);
}

/** Today in local time as YYYY-MM-DD, for file names. */
export function isoDay(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
