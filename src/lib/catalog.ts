/** Fixed option lists for the admin forms. Swap for API lists if the backend adds them. */

export const YEARS = [1, 2, 3, 4].map((y) => ({ value: y, label: `Year ${y}` }));

export const BRANCHES = [
  "Computer Science", "Information Technology", "Electronics & Communication", "Electrical", "Mechanical",
  "Civil", "Chemical", "AI & Data Science", "Biotechnology", "Diploma (any)",
].map((b) => ({ value: b, label: b }));

/** Certificate template ids are assumed — confirm the real ids with the backend. */
export const CERT_TEMPLATES = [
  { value: "cert-standard", label: "Standard completion" },
  { value: "cert-merit", label: "Merit (with grade)" },
  { value: "cert-cobranded", label: "Co-branded with sponsor" },
];

export const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana",
  "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi",
  "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];

/** The LMS runs on Indian time: timestamps are shown in IST whatever the viewer's own time zone is. */
export const APP_TIME_ZONE = "Asia/Kolkata";
const calendarFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const istFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: APP_TIME_ZONE });

/**
 * "2026-01-12" → "12 Jan 2026". A calendar date (YYYY-MM-DD) is shown as it is (no day shift); a timestamp
 * (e.g. closed_at "2026-12-27T20:10:00Z") is shown as its date in IST (→ "28 Dec 2026").
 */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const d = new Date(dateOnly ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return dateOnly ? calendarFmt.format(d) : istFmt.format(d);
}

/** Today's date in IST as YYYY-MM-DD. */
export function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * Display hint only (Bug 4): the server still says ACTIVE, but the end date (a calendar date) is before today in IST.
 * The server's status stays the source of truth: if it ever sends its own ENDED status, that is shown instead.
 */
export function isEndedNotClosed(b: { status: string; end_date: string }, today = todayIST()): boolean {
  return b.status === "ACTIVE" && !!b.end_date && b.end_date < today;
}
