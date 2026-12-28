import { delay, http, HttpResponse, type PathParams } from "msw";
import { seed, type SeedBatch } from "./adminHandlers";
import { mockFailing } from "./sharedState";

/**
 * In-browser fake API for Epic 4 (ELAM-4, capstone project). Frontend testing only — not backend code.
 * Built on the admin seed (same programs, batches, students and enrolments). Like the tests mock, state is kept in
 * sessionStorage (`edunet.mock.projects.v3`), so a refresh — or logging out and in as another role in the same tab —
 * keeps it. To start over: sessionStorage.removeItem("edunet.mock.projects.v3") and reload.
 *
 * Trainer Solo permission (API_CONTRACT §2.16): each batch has `allow_solo` (default false). Students may register
 * Solo only when solo_allowed = mode == SOLO || (mode == BOTH && allow_solo) — computed here, never in the UI.
 *   S4FA-2026-001 (Ravi, BOTH): allow_solo ON, two students already Solo (114, 117).
 *   S4FA-2026-002 (Meera Iyer, BOTH): allow_solo OFF, configured, nobody registered yet.
 *   AICTE-2025-004 → SOLO program; S4F-2026-001 / S4F-2026-003 → TEAM program (no switch; PATCH with allow_solo → 422).
 *   PATCH saves allow_solo only for the batch's trainer (403 otherwise) and only in a BOTH program
 *   (422 SOLO_SETTING_LOCKED). POST /solo when Solo isn't allowed → 403 SOLO_NOT_ALLOWED (409 in a TEAM-only program,
 *   as in Epic 4). Turning Solo off keeps students who are already Solo; only new registrations are blocked.
 *
 * Project rules come from the program (project_mode, max_team_size including the leader, project_required):
 *   Skills4Future Foundation (S4F-2026-001, S4F-2026-003) → TEAM, max 3; Skills4Future Advanced (S4FA-2026-001,
 *   S4FA-2026-002) → BOTH, max 3; AICTE Green Skills (AICTE-2025-004, closed) → SOLO.
 *
 * Configuration (PATCH /batches/:id/project-config; the saved values ride on GET /trainer/batches and GET /student/enrollments):
 *   S4F-2026-001 configured (deadline 20 Dec 2026, already passed); S4F-2026-003 NOT configured; S4FA-2026-001 configured
 *   (deadline 15 Mar 2027); AICTE-2025-004 configured (closed batch → read-only, 409 BATCH_CLOSED).
 *   Required fields → 400 VALIDATION_ERROR (details.fields); deadline outside the batch dates → 400 DEADLINE_OUT_OF_RANGE.
 *
 * Participation (Priya = student id 3):
 *   S4F-2026-001: Priya is a regular MEMBER of S4F-T-0001 (leader Aarav Sharma); its submission needs changes (deadline passed).
 *   S4F-2026-003: not configured → "hasn't published the project yet"; Priya not registered. New teams here get S4F-T-0003.
 *   S4FA-2026-001: Priya not registered; she can choose solo or a team. 3 batchmates are still available.
 *   AICTE-2025-004: Priya is SOLO; her submission is APPROVED (score 88); deadline passed; batch closed.
 *   Rules: available-students leaves out anyone already in a team or solo (and yourself). Team create counts the leader
 *   against max_team_size (400 TEAM_SIZE_EXCEEDED), one team per student (409 ALREADY_IN_TEAM), same batch only
 *   (400 STUDENT_NOT_IN_BATCH). Solo in a TEAM-only program → 409 SOLO_NOT_ALLOWED; a team in a SOLO program →
 *   409 TEAM_NOT_ALLOWED. Not configured → 409 PROJECT_NOT_CONFIGURED. Remove member: leader only (403 NOT_TEAM_LEADER),
 *   never the leader (409 CANNOT_REMOVE_LEADER).
 *
 * Submissions (team leader → POST /teams/:id/submit; solo → POST /batches/:id/project/submit; multipart `file` or JSON
 *   `{ repo_url }`): .pdf/.ppt/.ipynb/.py/.zip up to 20 MB (400 INVALID_FILE); https://github.com/owner/repo
 *   (400 INVALID_REPO_URL); leader or solo only (403 NOT_TEAM_LEADER); deadline (409 DEADLINE_PASSED); no change after
 *   approval (409 ALREADY_APPROVED); resubmit only after Needs changes (409 RESUBMIT_NOT_ALLOWED). A resubmission adds
 *   version N+1 and keeps the earlier versions with their reviews.
 *
 * Trainer review (Ravi): S4FA-2026-001 has team and solo submissions in every status — S4FA-T-0001 Submitted (GitHub
 *   link), solo Under review (.ipynb), S4FA-T-0002 Needs changes, solo Approved (91.5), S4FA-T-0003 resubmitted after
 *   Needs changes (version 2, with version 1's review in its history). S4F-2026-001 has S4F-T-0001 (Needs changes) and
 *   S4F-T-0002 (Approved). Review: score 0–100, decimals allowed (400 SCORE_OUT_OF_RANGE); status APPROVED |
 *   NEEDS_CHANGES (400 INVALID_REVIEW_STATUS); feedback required for Needs changes (400 VALIDATION_ERROR); Approved
 *   can't change (409 ALREADY_APPROVED); only the latest version (409 NOT_LATEST_VERSION when `version` is older).
 *
 * Test switches — localStorage.mockFail (comma-separated): project-config, available-students, team-create, my-team,
 *   project-submit, project-submissions, project-review. localStorage.mockSlowUpload = "on" holds each upload for
 *   about 4 seconds, so the progress and "Finishing upload…" states stay on screen.
 */

type Params = { request: Request; params: PathParams };
type User = (typeof seed.users)[number];
type Status = "SUBMITTED" | "UNDER_REVIEW" | "NEEDS_CHANGES" | "APPROVED";

interface Config { title: string; brief: string; deadline: string }
interface MTeam { id: number; batch_id: number; team_code: string; leader_id: number; member_ids: number[] }
interface MVersion {
  id: number; version: number; file_name?: string; file_size?: number; repo_url?: string;
  submitted_at: string; submitted_by: number; status: Status; feedback?: string; score?: number; reviewed_at?: string;
}
interface MSub { id: number; batch_id: number; team_id?: number; student_id?: number; versions: MVersion[] }
interface State {
  configs: Record<string, Config>;
  /** Trainer Solo permission per batch (missing = false). */
  allowSolo: Record<string, boolean>;
  teams: MTeam[];
  solos: { batch_id: number; student_id: number }[];
  subs: MSub[];
  teamSeq: Record<string, number>;
  nextId: number;
}

const STORE = "edunet.mock.projects.v3"; // v3: S4F-2026-001 moved to 12 Oct 2026 – 30 Apr 2027 (demo fixes)
const MAX_BYTES = 20 * 1024 * 1024;
const EXTENSIONS = ["pdf", "ppt", "ipynb", "py", "zip"];
const REPO = /^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]+\/?$/;

const v = (id: number, version: number, at: string, by: number, status: Status, extra: Partial<MVersion> = {}): MVersion =>
  ({ id, version, submitted_at: at, submitted_by: by, status, ...extra });

function initial(): State {
  return {
    configs: {
      "101": {
        title: "Smart waste segregation prototype",
        brief: "Design and build a low-cost prototype that sorts dry and wet waste at source for your campus.\n\nDeliver a short report (problem, design, bill of materials, test results) and a 5-minute demo video link inside the report.",
        deadline: "2026-12-20T12:30:00.000Z", // inside the batch (12 Oct 2026 – 30 Apr 2027), already passed
      },
      "107": {
        title: "Renewable energy dashboard",
        brief: "Build a dashboard that tracks solar and wind generation for a small campus, with a one-week forecast.\n\nSubmit your notebook or code (or a GitHub repository) and a short README explaining the data sources.",
        deadline: "2027-03-15T12:30:00.000Z",
      },
      "102": {
        title: "Green campus audit",
        brief: "Audit energy, water and waste on your campus and propose three measurable improvements.",
        deadline: "2025-10-20T12:30:00.000Z",
      },
      // Solo-permission seed: Meera Iyer's BOTH batch, Solo still off.
      "110": {
        title: "Smart irrigation planner",
        brief: "Design a low-cost soil-moisture monitor and a weekly watering plan for a small farm plot.\n\nSubmit your code or notebook (or a GitHub repository) and a one-page summary of the water saved.",
        deadline: "2027-04-15T12:30:00.000Z",
      },
    },
    allowSolo: { "107": true, "110": false },
    teams: [
      { id: 501, batch_id: 101, team_code: "S4F-T-0001", leader_id: 100, member_ids: [100, 3, 101] },
      { id: 502, batch_id: 101, team_code: "S4F-T-0002", leader_id: 102, member_ids: [102, 103] },
      { id: 511, batch_id: 107, team_code: "S4FA-T-0001", leader_id: 111, member_ids: [111, 112, 113] },
      { id: 512, batch_id: 107, team_code: "S4FA-T-0002", leader_id: 115, member_ids: [115, 116] },
      { id: 513, batch_id: 107, team_code: "S4FA-T-0003", leader_id: 118, member_ids: [118, 119] },
    ],
    solos: [
      { batch_id: 107, student_id: 114 },
      { batch_id: 107, student_id: 117 },
      { batch_id: 102, student_id: 3 },
    ],
    subs: [
      { id: 701, batch_id: 101, team_id: 501, versions: [v(801, 1, "2026-12-15T09:20:00.000Z", 100, "NEEDS_CHANGES", { file_name: "waste-segregation-report.pdf", file_size: 2_310_000, score: 55, feedback: "Good prototype. Add the sensor wiring diagram and your test results for wet waste, then resubmit.", reviewed_at: "2026-12-17T06:00:00.000Z" })] },
      { id: 702, batch_id: 101, team_id: 502, versions: [v(802, 1, "2026-12-12T11:00:00.000Z", 102, "APPROVED", { repo_url: "https://github.com/rohan-patil/waste-sorter", score: 82, feedback: "Clear design and a working demo.", reviewed_at: "2026-12-14T05:30:00.000Z" })] },
      { id: 711, batch_id: 107, team_id: 511, versions: [v(811, 1, "2026-12-22T10:15:00.000Z", 111, "SUBMITTED", { repo_url: "https://github.com/edunet-demo/energy-dashboard" })] },
      { id: 712, batch_id: 107, student_id: 114, versions: [v(812, 1, "2026-12-20T08:40:00.000Z", 114, "UNDER_REVIEW", { file_name: "solar-forecast.ipynb", file_size: 845_000 })] },
      { id: 713, batch_id: 107, team_id: 512, versions: [v(813, 1, "2026-12-15T13:05:00.000Z", 115, "NEEDS_CHANGES", { file_name: "energy-audit.ppt", file_size: 6_400_000, score: 48, feedback: "The forecast section is missing. Add the one-week forecast and explain your data source.", reviewed_at: "2026-12-18T07:00:00.000Z" })] },
      { id: 714, batch_id: 107, student_id: 117, versions: [v(814, 1, "2026-12-12T09:00:00.000Z", 117, "APPROVED", { file_name: "wind-model.py", file_size: 18_200, score: 91.5, feedback: "Excellent, well-documented model.", reviewed_at: "2026-12-14T10:00:00.000Z" })] },
      { id: 715, batch_id: 107, team_id: 513, versions: [
        v(815, 1, "2026-12-08T10:00:00.000Z", 118, "NEEDS_CHANGES", { file_name: "battery-monitor.zip", file_size: 3_100_000, score: 60, feedback: "The alert thresholds are hard-coded. Make them configurable and add a README.", reviewed_at: "2026-12-10T09:00:00.000Z" }),
        v(816, 2, "2026-12-21T16:30:00.000Z", 118, "SUBMITTED", { file_name: "battery-monitor-v2.zip", file_size: 3_400_000 }),
      ] },
      { id: 721, batch_id: 102, student_id: 3, versions: [v(821, 1, "2025-10-18T07:30:00.000Z", 3, "APPROVED", { file_name: "green-campus-audit.pdf", file_size: 1_250_000, score: 88, feedback: "Well-structured audit with realistic, measurable proposals.", reviewed_at: "2025-10-25T08:00:00.000Z" })] },
    ],
    teamSeq: { S4F: 3, S4FA: 4, AICTE: 1 },
    nextId: 2000,
  };
}

function load(): State {
  try {
    const raw = sessionStorage.getItem(STORE);
    if (raw) return JSON.parse(raw) as State;
  } catch { /* fall back to the seed */ }
  return initial();
}
const state = load();
const persist = () => { try { sessionStorage.setItem(STORE, JSON.stringify(state)); } catch { /* ignore */ } };
const newId = () => { state.nextId += 1; return state.nextId; };

// ---------- helpers ----------
const ok = <T,>(data: T, status = 200) => HttpResponse.json({ success: true, data }, { status });
const fail = (status: number, error_code: string, message: string, details?: object) =>
  HttpResponse.json({ success: false, error_code, message, details }, { status });
const same = (a: unknown, b: unknown) => String(a) === String(b);
const findBatch = (id: unknown) => seed.batches.find((b) => same(b.id, id));
const userOf = (id: unknown) => seed.users.find((u) => same(u.id, id));
const programOf = (b: SeedBatch) => seed.programs.find((p) => same(p.id, b.program_id));
const rulesOf = (b: SeedBatch) => {
  const p = programOf(b);
  return { project_mode: p?.project_mode ?? "SOLO", max_team_size: p?.max_team_size ?? null, project_required: p?.project_required ?? false };
};
/** The backend rule (assumed, API_CONTRACT §2.16). The frontend reads the result; it never works it out itself. */
const allowSoloOf = (b: SeedBatch) => state.allowSolo[String(b.id)] === true;
const participationOf = (b: SeedBatch) => {
  const mode = rulesOf(b).project_mode;
  return {
    project_mode: mode,
    allow_solo: mode === "BOTH" ? allowSoloOf(b) : false,
    solo_allowed: mode === "SOLO" || (mode === "BOTH" && allowSoloOf(b)),
    team_allowed: mode === "TEAM" || mode === "BOTH",
  };
};
const soloCountOf = (b: SeedBatch) => state.solos.filter((s) => same(s.batch_id, b.id)).length;
const deadlinePassed = (b: SeedBatch) => {
  const c = state.configs[String(b.id)];
  return !!c && Date.parse(c.deadline) < Date.now();
};
const teamOf = (batchId: unknown, studentId: unknown) => state.teams.find((t) => same(t.batch_id, batchId) && t.member_ids.some((m) => same(m, studentId)));
const isSolo = (batchId: unknown, studentId: unknown) => state.solos.some((s) => same(s.batch_id, batchId) && same(s.student_id, studentId));
const registered = (batchId: unknown, studentId: unknown) => !!teamOf(batchId, studentId) || isSolo(batchId, studentId);
const latest = (s: MSub) => s.versions[s.versions.length - 1];
const subOfTeam = (teamId: number) => state.subs.find((s) => s.team_id === teamId);
const subOfSolo = (batchId: unknown, studentId: unknown) => state.subs.find((s) => same(s.batch_id, batchId) && same(s.student_id, studentId));

/** Epic 5 (certificatesHandlers.ts): whether the batch's project is set up, and the student's latest review status (null = no submission). */
export function projectOutcome(b: SeedBatch, studentId: number) {
  const team = teamOf(b.id, studentId);
  const sub = team ? subOfTeam(team.id) : subOfSolo(b.id, studentId);
  return { configured: !!state.configs[String(b.id)], status: sub ? latest(sub).status : null };
}

/**
 * Project fields carried by the batch on GET /trainer/batches and GET /student/enrollments (used by learningHandlers.ts).
 * `forTrainer` adds solo_participant_count (trainer view only).
 */
export function projectFieldsFor(b: SeedBatch, forTrainer = false) {
  const c = state.configs[String(b.id)];
  return {
    project_title: c?.title ?? null,
    project_brief: c?.brief ?? null,
    project_deadline: c?.deadline ?? null,
    project_rules: rulesOf(b),
    allow_solo: participationOf(b).allow_solo,
    ...(forTrainer ? { solo_participant_count: soloCountOf(b) } : {}),
  };
}

/** Wraps a handler: short delay, role check from the token, and the mockFail switch. */
function as(role: "TRAINER" | "STUDENT" | "ANY", failName: string | null, fn: (args: Params & { me: User }) => Response | Promise<Response>, wait = 300) {
  return async ({ request, params }: Params) => {
    await delay(wait);
    const id = request.headers.get("Authorization")?.replace("Bearer mock-token-", "");
    const me = userOf(id);
    if (!me) return fail(401, "UNAUTHORIZED", "Please sign in again.");
    if (role !== "ANY" && me.role !== role) return fail(403, "FORBIDDEN", "You don't have permission to do this.");
    if (failName && mockFailing(failName)) return fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");
    return fn({ request, params, me });
  };
}

const notFound = (what = "batch") => fail(404, "NOT_FOUND", `That ${what} doesn't exist.`);
const denied = () => fail(403, "BATCH_ACCESS_DENIED", "You don't have access to this batch.");
function trainerBatch(me: User, id: unknown): SeedBatch | Response {
  const b = findBatch(id);
  if (!b) return notFound();
  return same(b.trainer_id, me.id) ? b : denied();
}
function studentBatch(me: User, id: unknown): SeedBatch | Response {
  const b = findBatch(id);
  if (!b) return notFound();
  return seed.enrolledIn(b.id).has(me.id) ? b : denied();
}

const memberOut = (t: MTeam) => t.member_ids.map((id) => {
  const u = userOf(id);
  return { student_id: id, full_name: u?.full_name ?? "—", email: u?.email ?? "", role: id === t.leader_id ? "LEADER" : "MEMBER" };
}).sort((a, z) => (a.role === z.role ? a.full_name.localeCompare(z.full_name) : a.role === "LEADER" ? -1 : 1));
const teamOut = (t: MTeam) => ({ id: t.id, team_code: t.team_code, leader_id: t.leader_id, members: memberOut(t) });
const myTeamOut = (batchId: unknown, studentId: unknown) => {
  const t = teamOf(batchId, studentId);
  if (t) return { mode: "TEAM" as const, team: teamOut(t) };
  if (isSolo(batchId, studentId)) return { mode: "SOLO" as const, team: null };
  return { mode: null, team: null };
};

const versionOut = (x: MVersion) => ({
  id: x.id, version: x.version,
  file_name: x.file_name ?? null, file_url: x.file_name ? `/api/project-files/${x.id}` : null,
  repo_url: x.repo_url ?? null, submitted_at: x.submitted_at,
  submitted_by: { student_id: x.submitted_by, full_name: userOf(x.submitted_by)?.full_name ?? "—" },
  status: x.status, feedback: x.feedback ?? null, score: x.score ?? null, reviewed_at: x.reviewed_at ?? null,
});
const historyOut = (s: MSub) => s.versions.slice(0, -1).reverse().map(versionOut);

function mySubmissionOut(b: SeedBatch, me: User) {
  const t = teamOf(b.id, me.id);
  const solo = isSolo(b.id, me.id);
  const sub = t ? subOfTeam(t.id) : solo ? subOfSolo(b.id, me.id) : undefined;
  const last = sub ? latest(sub) : undefined;
  const canAct = (!!t && t.leader_id === me.id) || solo;
  const passed = deadlinePassed(b);
  const closed = b.status === "CLOSED";
  let reason: string | null = null;
  if (!t && !solo) reason = "Choose solo or create a team first.";
  else if (!canAct) reason = "Only your Team Leader can submit.";
  else if (last?.status === "APPROVED") reason = "Your project has been approved, so it's locked.";
  else if (passed) reason = "The submission deadline has passed.";
  else if (closed) reason = "This batch is closed.";
  else if (last && last.status !== "NEEDS_CHANGES") reason = "You can resubmit only if your trainer asks for changes.";
  const open = canAct && !passed && !closed;
  return {
    mode: t ? "TEAM" : solo ? "SOLO" : null,
    team_code: t?.team_code ?? null,
    submission: last ? versionOut(last) : null,
    history: sub ? historyOut(sub) : [],
    deadline: state.configs[String(b.id)]?.deadline ?? null,
    can_submit: open && !last,
    can_resubmit: open && last?.status === "NEEDS_CHANGES",
    reason,
  };
}

/** Shared checks before a team or solo action. Returns an error response or null. */
function participationGuard(b: SeedBatch, me: User): Response | null {
  if (!state.configs[String(b.id)]) return fail(409, "PROJECT_NOT_CONFIGURED", "The trainer hasn't set up the project yet.");
  if (b.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed.");
  if (deadlinePassed(b)) return fail(409, "DEADLINE_PASSED", "The project deadline has passed.");
  if (registered(b.id, me.id)) return fail(409, "ALREADY_IN_TEAM", "You're already registered for this project.");
  return null;
}

async function readSubmission(request: Request): Promise<{ file?: { name: string; size: number }; repo_url?: string } | Response> {
  const type = request.headers.get("Content-Type") ?? "";
  if (type.includes("multipart/form-data")) {
    const fd = await request.formData();
    const f = fd.get("file");
    if (!(f instanceof File)) return fail(400, "INVALID_FILE", "Choose a file to upload.");
    const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
    if (!EXTENSIONS.includes(ext)) return fail(400, "INVALID_FILE", "Only .pdf, .ppt, .ipynb, .py and .zip files are accepted.");
    if (f.size > MAX_BYTES) return fail(400, "INVALID_FILE", "The file is larger than 20 MB.");
    if (f.size === 0) return fail(400, "INVALID_FILE", "The file is empty.");
    return { file: { name: f.name, size: f.size } };
  }
  const body = (await request.json().catch(() => ({}))) as { repo_url?: unknown };
  const url = typeof body.repo_url === "string" ? body.repo_url.trim() : "";
  if (!REPO.test(url)) return fail(400, "INVALID_REPO_URL", "Enter a full GitHub repository link, like https://github.com/owner/repo.");
  return { repo_url: url };
}

/** Adds version N+1 (or version 1) after the deadline, approval and resubmit checks. */
async function submit(request: Request, b: SeedBatch, me: User, find: () => MSub | undefined, create: () => MSub) {
  if (b.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed.");
  const existing = find();
  const last = existing ? latest(existing) : undefined;
  if (last?.status === "APPROVED") return fail(409, "ALREADY_APPROVED", "This project has already been approved.");
  if (deadlinePassed(b)) return fail(409, "DEADLINE_PASSED", "The submission deadline has passed.");
  if (last && last.status !== "NEEDS_CHANGES") return fail(409, "RESUBMIT_NOT_ALLOWED", "You can resubmit only after the trainer asks for changes.");
  const read = await readSubmission(request);
  if (read instanceof Response) return read;
  if (localStorage.getItem("mockSlowUpload") === "on") await delay(4000);
  const sub = existing ?? create();
  sub.versions.push({
    id: newId(), version: (last?.version ?? 0) + 1, submitted_at: new Date().toISOString(), submitted_by: me.id, status: "SUBMITTED",
    ...(read.file ? { file_name: read.file.name, file_size: read.file.size } : { repo_url: read.repo_url }),
  });
  if (!existing) state.subs.push(sub);
  persist();
  return ok(mySubmissionOut(b, me), 201);
}

function listItem(s: MSub) {
  const last = latest(s);
  const team = s.team_id ? state.teams.find((t) => t.id === s.team_id) : undefined;
  return {
    id: s.id, kind: team ? "TEAM" : "SOLO", team_code: team?.team_code ?? null,
    leader_name: team ? userOf(team.leader_id)?.full_name ?? "—" : null,
    student_name: team ? null : userOf(s.student_id)?.full_name ?? "—",
    version: last.version, submitted_at: last.submitted_at, status: last.status, score: last.score ?? null,
  };
}

function detailOut(s: MSub) {
  const last = latest(s);
  const team = s.team_id ? state.teams.find((t) => t.id === s.team_id) : undefined;
  const person = (id: number) => { const u = userOf(id); return { student_id: id, full_name: u?.full_name ?? "—", email: u?.email ?? "" }; };
  return {
    ...versionOut(last),
    id: s.id,
    batch_id: s.batch_id,
    kind: team ? "TEAM" : "SOLO",
    team_code: team?.team_code ?? null,
    leader: team ? person(team.leader_id) : null,
    members: team ? memberOut(team) : [],
    student: team ? null : person(s.student_id!),
    history: historyOut(s),
    score_min: 0,
    score_max: 100,
  };
}

/** A small valid PDF, so downloaded or opened PDFs work. */
function pdfBytes(title: string) {
  const esc = (t: string) => t.replace(/[\\()]/g, (c) => `\\${c}`);
  const text = `BT /F1 18 Tf 72 740 Td (${esc(title)}) Tj ET\nBT /F1 12 Tf 72 710 Td (Sample capstone submission from the mock API.) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

// ---------- handlers ----------
export const projectsHandlers = [
  // ===== ELAM-295 project configuration =====
  http.patch("*/api/batches/:id/project-config", as("TRAINER", "project-config", async ({ me, params, request }) => {
    const b = trainerBatch(me, params.id);
    if (b instanceof Response) return b;
    if (b.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed, so its project can't be changed.");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const title = typeof body.project_title === "string" ? body.project_title.trim() : "";
    const brief = typeof body.project_brief === "string" ? body.project_brief.trim() : "";
    const deadline = typeof body.project_deadline === "string" ? body.project_deadline : "";
    const fields: Record<string, string> = {};
    if (!title) fields.project_title = "Enter a project title.";
    else if (title.length > 150) fields.project_title = "Keep the title under 150 characters.";
    if (!brief) fields.project_brief = "Enter the project brief.";
    else if (brief.length > 5000) fields.project_brief = "Keep the brief under 5,000 characters.";
    const at = Date.parse(deadline);
    if (!deadline || !Number.isFinite(at)) fields.project_deadline = "Choose the submission deadline.";
    if ("allow_solo" in body && typeof body.allow_solo !== "boolean") fields.allow_solo = "Choose on or off.";
    if (Object.keys(fields).length) return fail(400, "VALIDATION_ERROR", Object.values(fields)[0], { fields });
    const start = new Date(`${b.start_date}T00:00:00`).getTime();
    const end = new Date(`${b.end_date}T23:59:59.999`).getTime();
    if (at < start || at > end) {
      return fail(400, "DEADLINE_OUT_OF_RANGE", "The deadline must fall within the batch's start and end dates.", {
        fields: { project_deadline: "The deadline must fall within the batch dates." }, start_date: b.start_date, end_date: b.end_date,
      });
    }
    if (typeof body.allow_solo === "boolean" && rulesOf(b).project_mode !== "BOTH") {
      return fail(422, "SOLO_SETTING_LOCKED", "This program's project mode decides solo participation.", { project_mode: rulesOf(b).project_mode });
    }
    state.configs[String(b.id)] = { title, brief, deadline: new Date(at).toISOString() };
    if (typeof body.allow_solo === "boolean") state.allowSolo[String(b.id)] = body.allow_solo;
    persist();
    return ok({ id: b.id, ...projectFieldsFor(b, true) });
  }, 500)),

  // ===== ELAM-307 participation =====
  http.get("*/api/batches/:id/my-team", as("STUDENT", "my-team", ({ me, params }) => {
    const b = studentBatch(me, params.id);
    if (b instanceof Response) return b;
    return ok({ ...myTeamOut(b.id, me.id), ...participationOf(b) });
  })),

  http.get("*/api/batches/:id/available-students", as("STUDENT", "available-students", ({ me, params }) => {
    const b = studentBatch(me, params.id);
    if (b instanceof Response) return b;
    const list = [...seed.enrolledIn(b.id)]
      .filter((id) => id !== me.id && !registered(b.id, id))
      .map((id) => userOf(id))
      .filter((u): u is User => !!u && u.is_active)
      .sort((a, z) => a.full_name.localeCompare(z.full_name))
      .map((u) => ({ student_id: u.id, full_name: u.full_name, email: u.email, year: u.year ?? null, branch: u.branch ?? null }));
    return ok(list);
  })),

  http.post("*/api/batches/:id/teams", as("STUDENT", "team-create", async ({ me, params, request }) => {
    const b = studentBatch(me, params.id);
    if (b instanceof Response) return b;
    const rules = rulesOf(b);
    if (rules.project_mode === "SOLO") return fail(409, "TEAM_NOT_ALLOWED", "This program only allows solo participation.");
    const guard = participationGuard(b, me);
    if (guard) return guard;
    const body = (await request.json().catch(() => ({}))) as { member_ids?: unknown };
    const ids = Array.isArray(body.member_ids) ? [...new Set(body.member_ids.map(Number))].filter((id) => id !== me.id) : [];
    if (!ids.length) return fail(400, "VALIDATION_ERROR", "Choose at least one batchmate.", { fields: { member_ids: "Choose at least one batchmate." } });
    const max = rules.max_team_size ?? 1;
    if (ids.length + 1 > max) return fail(400, "TEAM_SIZE_EXCEEDED", `A team can have at most ${max} members, including the leader.`, { max_team_size: max, requested: ids.length + 1 });
    const outsider = ids.find((id) => !seed.enrolledIn(b.id).has(id));
    if (outsider !== undefined) return fail(400, "STUDENT_NOT_IN_BATCH", "One of the students isn't in this batch.", { student_id: outsider });
    const taken = ids.find((id) => registered(b.id, id));
    if (taken !== undefined) return fail(409, "ALREADY_IN_TEAM", "One of the students is already in a team or participating solo.", { student_id: taken });
    const prefix = programOf(b)?.code_prefix ?? "TEAM";
    const seq = state.teamSeq[prefix] ?? 1;
    state.teamSeq[prefix] = seq + 1;
    const team: MTeam = { id: newId(), batch_id: Number(b.id), team_code: `${prefix}-T-${String(seq).padStart(4, "0")}`, leader_id: me.id, member_ids: [me.id, ...ids] };
    state.teams.push(team);
    persist();
    return ok({ mode: "TEAM", team: teamOut(team) }, 201);
  }, 500)),

  http.post("*/api/batches/:id/solo", as("STUDENT", "team-create", ({ me, params }) => {
    const b = studentBatch(me, params.id);
    if (b instanceof Response) return b;
    if (rulesOf(b).project_mode === "TEAM") return fail(409, "SOLO_NOT_ALLOWED", "This program only allows teams.");
    const guard = participationGuard(b, me);
    if (guard) return guard;
    if (!participationOf(b).solo_allowed) return fail(403, "SOLO_NOT_ALLOWED", "Your trainer hasn't allowed solo participation for this batch.");
    state.solos.push({ batch_id: Number(b.id), student_id: me.id });
    persist();
    return ok({ mode: "SOLO", team: null }, 201);
  }, 500)),

  http.delete("*/api/teams/:id/members/:studentId", as("STUDENT", null, ({ me, params }) => {
    const t = state.teams.find((x) => same(x.id, params.id));
    if (!t) return notFound("team");
    if (!t.member_ids.includes(me.id)) return fail(403, "FORBIDDEN", "You're not in this team.");
    if (t.leader_id !== me.id) return fail(403, "NOT_TEAM_LEADER", "Only the Team Leader can remove members.");
    if (same(params.studentId, t.leader_id)) return fail(409, "CANNOT_REMOVE_LEADER", "The Team Leader can't be removed.");
    if (!t.member_ids.some((m) => same(m, params.studentId))) return notFound("team member");
    t.member_ids = t.member_ids.filter((m) => !same(m, params.studentId));
    persist();
    return ok({ mode: "TEAM", team: teamOut(t) });
  })),

  // ===== ELAM-340 submission =====
  http.get("*/api/batches/:id/my-submission", as("STUDENT", null, ({ me, params }) => {
    const b = studentBatch(me, params.id);
    if (b instanceof Response) return b;
    return ok(mySubmissionOut(b, me));
  })),

  http.post("*/api/teams/:id/submit", as("STUDENT", "project-submit", async ({ me, params, request }) => {
    const t = state.teams.find((x) => same(x.id, params.id));
    if (!t) return notFound("team");
    if (!t.member_ids.includes(me.id)) return fail(403, "FORBIDDEN", "You're not in this team.");
    if (t.leader_id !== me.id) return fail(403, "NOT_TEAM_LEADER", "Only the Team Leader can submit.");
    const b = findBatch(t.batch_id)!;
    return submit(request, b, me, () => subOfTeam(t.id), () => ({ id: newId(), batch_id: t.batch_id, team_id: t.id, versions: [] }));
  }, 500)),

  http.post("*/api/batches/:id/project/submit", as("STUDENT", "project-submit", async ({ me, params, request }) => {
    const b = studentBatch(me, params.id);
    if (b instanceof Response) return b;
    if (teamOf(b.id, me.id)) return fail(403, "NOT_TEAM_LEADER", "You're in a team, so your Team Leader submits for the team.");
    if (!isSolo(b.id, me.id)) return fail(409, "NOT_REGISTERED", "Choose solo or create a team first.");
    return submit(request, b, me, () => subOfSolo(b.id, me.id), () => ({ id: newId(), batch_id: Number(b.id), student_id: me.id, versions: [] }));
  }, 500)),

  http.get("*/api/project-files/:id", as("ANY", null, ({ params }) => {
    const ver = state.subs.flatMap((s) => s.versions).find((x) => same(x.id, params.id));
    if (!ver?.file_name) return notFound("file");
    const ext = ver.file_name.split(".").pop()?.toLowerCase();
    if (ext === "pdf") return new HttpResponse(pdfBytes(ver.file_name), { headers: { "Content-Type": "application/pdf" } });
    const types: Record<string, string> = { ppt: "application/vnd.ms-powerpoint", ipynb: "application/x-ipynb+json", py: "text/x-python", zip: "application/zip" };
    return new HttpResponse(`Sample content for ${ver.file_name} (mock API)\n`, { headers: { "Content-Type": types[ext ?? ""] ?? "application/octet-stream" } });
  }, 150)),

  // ===== ELAM-359 trainer review (assumed) =====
  http.get("*/api/batches/:id/project-submissions", as("TRAINER", "project-submissions", ({ me, params, request }) => {
    const b = trainerBatch(me, params.id);
    if (b instanceof Response) return b;
    const status = new URL(request.url).searchParams.get("status");
    const list = state.subs.filter((s) => same(s.batch_id, b.id)).map(listItem)
      .filter((r) => !status || r.status === status)
      .sort((a, z) => z.submitted_at.localeCompare(a.submitted_at));
    return ok(list);
  })),

  http.get("*/api/project-submissions/:id", as("TRAINER", "project-submissions", ({ me, params }) => {
    const s = state.subs.find((x) => same(x.id, params.id));
    if (!s) return notFound("submission");
    const b = trainerBatch(me, s.batch_id);
    if (b instanceof Response) return b;
    return ok(detailOut(s));
  })),

  http.post("*/api/project-submissions/:id/review", as("TRAINER", "project-review", async ({ me, params, request }) => {
    const s = state.subs.find((x) => same(x.id, params.id));
    if (!s) return notFound("submission");
    const b = trainerBatch(me, s.batch_id);
    if (b instanceof Response) return b;
    if (b.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed, so reviews can't be changed.");
    const last = latest(s);
    const body = (await request.json().catch(() => ({}))) as { score?: unknown; feedback?: unknown; status?: unknown; version?: unknown };
    if (body.version !== undefined && Number(body.version) !== last.version) {
      return fail(409, "NOT_LATEST_VERSION", "A newer version has been submitted.", { latest_version: last.version });
    }
    if (last.status === "APPROVED") return fail(409, "ALREADY_APPROVED", "This submission is already approved.");
    if (body.status !== "APPROVED" && body.status !== "NEEDS_CHANGES") return fail(400, "INVALID_REVIEW_STATUS", "Choose Approved or Needs changes.");
    const score = typeof body.score === "number" ? body.score : Number.NaN;
    if (!Number.isFinite(score) || score < 0 || score > 100) return fail(400, "SCORE_OUT_OF_RANGE", "The score must be between 0 and 100.", { min: 0, max: 100 });
    const feedback = typeof body.feedback === "string" ? body.feedback.trim() : "";
    if (body.status === "NEEDS_CHANGES" && !feedback) {
      return fail(400, "VALIDATION_ERROR", "Tell the student what to change.", { fields: { feedback: "Feedback is required when changes are needed." } });
    }
    Object.assign(last, { status: body.status, score, feedback: feedback || undefined, reviewed_at: new Date().toISOString() });
    persist();
    return ok(detailOut(s));
  }, 500)),
];
