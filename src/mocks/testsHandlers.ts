import { delay, http, HttpResponse, type PathParams } from "msw";
import { seed, type SeedBatch } from "./adminHandlers";
import { attendanceOf, bankOf } from "./learningHandlers";
import { mockFailing } from "./sharedState";

/**
 * In-browser fake API for the Epic 3 assessments: tests (ELAM-191 → UI ELAM-192), attempts (ELAM-192 → UI ELAM-194),
 * results (ELAM-193 → UI ELAM-195) and retakes (UI ELAM-196). Frontend testing only — not backend code.
 * Uses the same batches, students, attendance, question banks and program rules (pass_pct, max_retakes) as the other mocks.
 * Times are relative to when the seed was first built (see the sessionStorage note below).
 *
 * Rules worked out here (the "server"):
 * - Max attempts = 1 + the program's max_retakes. Pass = best score ≥ the program's pass_pct.
 * - Deadline = start + duration. Submits are accepted until 15 s after the deadline; later ones get
 *   409 ATTEMPT_TIME_EXPIRED and the attempt is graded from its last autosave. A timed-out attempt is graded once only.
 * - Grading compares stored answers with the bank's correct options; the student side never receives them.
 * - Publishing takes the first N questions of the batch bank; a published test always has enough bank questions.
 * - Start is refused, in this order: TEST_NOT_OPEN, TEST_CLOSED, ATTEMPT_IN_PROGRESS (details.attempt_id),
 *   ATTENDANCE_BELOW_REQUIREMENT (details.attendance_pct, min_attendance_pct; NOT_EVALUATED may start),
 *   TEST_ALREADY_PASSED, NO_ATTEMPTS_LEFT (details.attempts_used, max_attempts).
 *
 * Seed (Ravi Trainer's batches; Priya Student is in S4F-2026-001 and S4F-2026-003):
 * - S4F-2026-001 (bank 8): "Waste management quiz" draft (5 q, can be published); "Full course final exam" draft
 *   (20 q → INSUFFICIENT_BANK_QUESTIONS); "Energy basics quiz" scheduled; "Quick check" open, 2 minutes (timer tests);
 *   "Orientation check" closed with results; "Green skills mid-term" open, Priya passed (no retake);
 *   "Solar energy quiz" open, Priya failed 1 of 2 (retake allowed); "Water conservation quiz" open, Priya used 2 of 2.
 * - S4F-2026-003 (bank 6): "Digital skills check" open, 5 q — Priya's attendance there is 25% (< 75%), so start is refused.
 * - AICTE-2025-004 (closed): no tests.
 *
 * Test switches — localStorage.mockFail (comma-separated), read on every request:
 *   tests-list → GET /student/tests and GET /batches/:id/tests return 500
 *   test-start → POST /tests/:id/start returns 500
 *   autosave   → PATCH /test-attempts/:id/autosave fails twice, then succeeds (the count resets when the switch is removed)
 *   submit     → POST /test-attempts/:id/submit returns 500
 * localStorage.mockQuickTestMinutes = "1" makes "Quick check" last 1 minute (any whole number of minutes works).
 *
 * Unlike the other mocks, tests and attempts are kept in sessionStorage ("edunet.mock.tests"), so refreshing the page
 * resumes the same attempt, as a real server would. Closing the tab (or a new browser context) starts from the seed again.
 */

type Option = "A" | "B" | "C" | "D";
type User = (typeof seed.users)[number];
type Params = { request: Request; params: PathParams };

interface MockTest {
  id: number;
  batch_id: number;
  title: string;
  question_count: number;
  duration_minutes: number;
  opens_at: number;
  closes_at: number;
  is_published: boolean;
  /** Bank question ids taken at publish time. */
  question_ids: number[];
  quick?: boolean;
}
interface MockAttempt {
  id: number;
  test_id: number;
  student_id: number;
  attempt_number: number;
  started_at: number;
  deadline: number;
  question_ids: number[];
  answers: Map<number, Option>;
  status: "IN_PROGRESS" | "SUBMITTED" | "AUTO_SUBMITTED";
  submitted_at?: number;
  correct?: number;
  total?: number;
  score_pct?: number;
}

const GRACE_MS = 15_000;
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const same = (a: unknown, b: unknown) => String(a) === String(b);
const round1 = (n: number) => Math.round(n * 10) / 10;
const iso = (ms: number) => new Date(ms).toISOString();
const ok = <T,>(data: T, status = 200) => HttpResponse.json({ success: true, data }, { status });
const fail = (status: number, error_code: string, message: string, details?: object) =>
  HttpResponse.json({ success: false, error_code, message, details }, { status });
const serverError = () => fail(500, "INTERNAL_ERROR", "Something went wrong on the server. Please try again.");

const findBatch = (id: unknown) => seed.batches.find((b) => same(b.id, id));
const programOf = (b: SeedBatch) => seed.programs.find((p) => same(p.id, b.program_id));
const passPct = (b: SeedBatch) => programOf(b)?.pass_pct ?? 40;
const maxAttempts = (b: SeedBatch) => 1 + (programOf(b)?.max_retakes ?? 0);
const quickMinutes = () => {
  try { const n = Math.floor(Number(localStorage.getItem("mockQuickTestMinutes"))); return n >= 1 ? n : 2; } catch { return 2; }
};
const durationOf = (t: MockTest) => (t.quick ? quickMinutes() : t.duration_minutes);

/** Wraps a handler: short delay, role check from the token. */
function as(role: "TRAINER" | "STUDENT", fn: (args: Params & { me: User }) => Response | Promise<Response>, wait = 300) {
  return async ({ request, params }: Params) => {
    await delay(wait);
    const id = request.headers.get("Authorization")?.replace("Bearer mock-token-", "");
    const me = seed.users.find((u) => same(u.id, id));
    if (!me) return fail(401, "UNAUTHORIZED", "Please sign in again.");
    if (me.role !== role) return fail(403, "FORBIDDEN", "You don't have permission to do this.");
    return fn({ request, params, me });
  };
}

// ---------- seed ----------
const t0 = Date.now();
let nextTestId = 8100;
let nextAttemptId = 60000;
const tests: MockTest[] = [];
const attempts: MockAttempt[] = [];
const findTest = (id: unknown) => tests.find((t) => same(t.id, id));

function addTest(batchId: number, title: string, n: number, duration: number, opensIn: number, closesIn: number, published: boolean, quick = false) {
  const t: MockTest = {
    id: ++nextTestId, batch_id: batchId, title, question_count: n, duration_minutes: duration,
    opens_at: t0 + opensIn, closes_at: t0 + closesIn, is_published: published, question_ids: [], quick,
  };
  if (published) t.question_ids = bankOf(batchId).slice(0, n).map((q) => q.id);
  tests.push(t);
  return t;
}

/** A finished attempt with exactly `correct` right answers (the rest answered wrongly), graded like a real one. */
function seedAttempt(t: MockTest, studentId: number, correct: number, daysAgo: number) {
  const bank = bankOf(t.batch_id);
  const answers = new Map<number, Option>();
  t.question_ids.forEach((qid, i) => {
    const right = bank.find((q) => q.id === qid)!.correct_option as Option;
    answers.set(qid, i < correct ? right : (right === "A" ? "B" : "A"));
  });
  const number = attempts.filter((a) => a.test_id === t.id && a.student_id === studentId).length + 1;
  const started = t0 - daysAgo * DAY;
  const a: MockAttempt = {
    id: ++nextAttemptId, test_id: t.id, student_id: studentId, attempt_number: number, started_at: started,
    deadline: started + t.duration_minutes * MIN, question_ids: [...t.question_ids], answers, status: "IN_PROGRESS",
  };
  grade(a, "SUBMITTED", started + Math.min(t.duration_minutes, 12) * MIN);
  attempts.push(a);
}

const S4F = 101;
const S4F3 = 106;
addTest(S4F, "Waste management quiz", 5, 20, 2 * DAY, 9 * DAY, false);
addTest(S4F, "Full course final exam", 20, 60, 14 * DAY, 21 * DAY, false);
addTest(S4F, "Energy basics quiz", 5, 15, 3 * DAY, 10 * DAY, true);
addTest(S4F, "Quick check", 4, 2, -1 * DAY, 30 * DAY, true, true);
const orientation = addTest(S4F, "Orientation check", 5, 15, -60 * DAY, -50 * DAY, true);
const midterm = addTest(S4F, "Green skills mid-term", 6, 30, -10 * DAY, 20 * DAY, true);
const solar = addTest(S4F, "Solar energy quiz", 5, 20, -7 * DAY, 20 * DAY, true);
const water = addTest(S4F, "Water conservation quiz", 5, 20, -14 * DAY, 20 * DAY, true);
addTest(S4F3, "Digital skills check", 5, 20, -2 * DAY, 25 * DAY, true);

// Priya (3)
seedAttempt(orientation, 3, 4, 55); // 80% → passed (closed test)
seedAttempt(midterm, 3, 5, 6); // 83.3% → passed, no retake
seedAttempt(solar, 3, 1, 5); // 20% → failed, 1 of 2 used, retake allowed
seedAttempt(water, 3, 0, 12); // 0%
seedAttempt(water, 3, 1, 10); // 20% → 2 of 2 used, no attempts left
// Other S4F-2026-001 students on the closed test: a mix of passed, failed and not attempted.
for (let id = 100; id <= 140; id++) {
  if (id % 4 === 0) continue; // not attempted
  if (id % 4 === 1) { seedAttempt(orientation, id, 1, 56); if (id % 8 === 1) seedAttempt(orientation, id, 1, 54); continue; } // failed (some twice)
  seedAttempt(orientation, id, 2 + (id % 4), 56); // 60–80% → passed
}
for (let id = 100; id <= 112; id++) seedAttempt(midterm, id, id % 3 === 0 ? 1 : 4, 7);

// ---------- keep tests and attempts across a refresh (sessionStorage) ----------
const STORE = "edunet.mock.tests";
type Stored = { tests: MockTest[]; attempts: (Omit<MockAttempt, "answers"> & { answers: [number, Option][] })[]; nextTestId: number; nextAttemptId: number };
function persist() {
  try {
    const data: Stored = { tests, attempts: attempts.map((a) => ({ ...a, answers: [...a.answers] })), nextTestId, nextAttemptId };
    sessionStorage.setItem(STORE, JSON.stringify(data));
  } catch { /* storage full or blocked: the mock just forgets on reload */ }
}
(function restore() {
  try {
    const raw = sessionStorage.getItem(STORE);
    if (!raw) return persist();
    const data = JSON.parse(raw) as Stored;
    tests.splice(0, tests.length, ...data.tests);
    attempts.splice(0, attempts.length, ...data.attempts.map((a) => ({ ...a, answers: new Map(a.answers) })));
    nextTestId = data.nextTestId;
    nextAttemptId = data.nextAttemptId;
  } catch { /* ignore a broken copy and keep the seed */ }
})();

// ---------- rules ----------
function grade(a: MockAttempt, status: "SUBMITTED" | "AUTO_SUBMITTED", at: number) {
  const bank = bankOf(findTest(a.test_id)!.batch_id);
  const correct = a.question_ids.filter((qid) => bank.find((q) => q.id === qid)?.correct_option === a.answers.get(qid)).length;
  a.status = status;
  a.submitted_at = at;
  a.correct = correct;
  a.total = a.question_ids.length;
  a.score_pct = a.total ? round1((correct / a.total) * 100) : 0;
}

/** Grades a timed-out attempt from its last autosave, once. */
function expireIfLate(a: MockAttempt, now = Date.now()) {
  if (a.status === "IN_PROGRESS" && now > a.deadline + GRACE_MS) { grade(a, "AUTO_SUBMITTED", a.deadline); persist(); }
}

const attemptsOf = (t: MockTest, studentId: number) => {
  const list = attempts.filter((a) => a.test_id === t.id && a.student_id === studentId);
  list.forEach((a) => expireIfLate(a));
  return list.sort((x, y) => x.attempt_number - y.attempt_number);
};
const finished = (list: MockAttempt[]) => list.filter((a) => a.status !== "IN_PROGRESS");

function studentView(t: MockTest, studentId: number) {
  const b = findBatch(t.batch_id)!;
  const now = Date.now();
  const all = attemptsOf(t, studentId);
  const done = finished(all);
  const running = all.find((a) => a.status === "IN_PROGRESS");
  const max = maxAttempts(b);
  const best = done.length ? Math.max(...done.map((a) => a.score_pct ?? 0)) : null;
  const pass = passPct(b);
  const passed = best === null ? null : best >= pass;
  const isOpen = now >= t.opens_at && now <= t.closes_at;
  const att = attendanceOf(b, studentId);
  const used = done.length + (running ? 1 : 0);

  let status: "UPCOMING" | "OPEN" | "COMPLETED" | "CLOSED";
  if (now < t.opens_at) status = "UPCOMING";
  else if (isOpen) status = passed || used >= max ? "COMPLETED" : "OPEN";
  else status = done.length ? "COMPLETED" : "CLOSED";

  let can_retake = false;
  let retake_reason: string;
  if (passed) retake_reason = "You've passed this test, so no retake is needed.";
  else if (used >= max) retake_reason = `You've used all ${max} attempts.`;
  else if (!isOpen) retake_reason = now < t.opens_at ? "The test hasn't opened yet." : "The test has closed, so it can't be retaken.";
  else if (running) retake_reason = "You have an attempt in progress.";
  else if (att.eligibility === "BELOW_REQUIREMENT") retake_reason = "Your attendance is below the requirement, so you can't take this test.";
  else { can_retake = true; retake_reason = `You can try again: ${max - used} ${max - used === 1 ? "attempt" : "attempts"} left.`; }

  const o = seed.batchOut(b);
  return {
    id: t.id, title: t.title,
    batch: { id: b.id, batch_code: b.batch_code, program_name: o.program_name, course_title: o.course_title },
    opens_at: iso(t.opens_at), closes_at: iso(t.closes_at), duration_minutes: durationOf(t), question_count: t.question_count,
    status, pass_pct: pass, attempts_used: used, max_attempts: max, best_score_pct: best, passed,
    can_retake: done.length > 0 ? can_retake : false, retake_reason, in_progress_attempt_id: running?.id ?? null,
  };
}

/** The attempt as the runner sees it: questions without the correct options. */
function attemptOut(a: MockAttempt) {
  const t = findTest(a.test_id)!;
  const bank = bankOf(t.batch_id);
  return {
    attempt_id: a.id, test_id: t.id, test_title: t.title, attempt_number: a.attempt_number,
    started_at: iso(a.started_at), duration_minutes: Math.round((a.deadline - a.started_at) / MIN), deadline_at: iso(a.deadline),
    server_time: iso(Date.now()), status: a.status,
    questions: a.status === "IN_PROGRESS"
      ? a.question_ids.flatMap((qid) => {
          // A question added in an earlier page load isn't in this load's bank; skip it rather than fail.
          const q = bank.find((x) => x.id === qid);
          return q ? [{ id: q.id, text: q.question_text, options: { A: q.option_a, B: q.option_b, C: q.option_c, D: q.option_d } }] : [];
        })
      : [],
    saved_answers: a.status === "IN_PROGRESS" ? [...a.answers].map(([question_id, selected_option]) => ({ question_id, selected_option })) : [],
  };
}

function trainerTestOut(t: MockTest) {
  const now = Date.now();
  const status = !t.is_published ? "DRAFT" : now < t.opens_at ? "SCHEDULED" : now <= t.closes_at ? "OPEN" : "CLOSED";
  return {
    id: t.id, batch_id: t.batch_id, title: t.title, question_count: t.question_count, duration_minutes: durationOf(t),
    opens_at: iso(t.opens_at), closes_at: iso(t.closes_at), is_published: t.is_published, status,
  };
}

/** The trainer's own batch, or the 404/403 response. */
function ownBatch(me: User, id: unknown): SeedBatch | Response {
  const b = findBatch(id);
  if (!b) return fail(404, "NOT_FOUND", "That batch doesn't exist.");
  return same(b.trainer_id, me.id) ? b : fail(403, "BATCH_ACCESS_DENIED", "You don't have access to this batch.");
}
/** A published test in one of the student's batches, or the 404/403 response. */
function studentTest(me: User, id: unknown): MockTest | Response {
  const t = findTest(id);
  if (!t || !t.is_published) return fail(404, "NOT_FOUND", "That test doesn't exist.");
  return seed.enrolledIn(t.batch_id).has(me.id) ? t : fail(403, "TEST_ACCESS_DENIED", "You don't have access to this test.");
}
/** The student's own attempt, or the 404/403 response. */
function ownAttempt(me: User, id: unknown): MockAttempt | Response {
  const a = attempts.find((x) => same(x.id, id));
  if (!a) return fail(404, "NOT_FOUND", "That attempt doesn't exist.");
  if (a.student_id !== me.id) return fail(403, "TEST_ACCESS_DENIED", "You don't have access to this attempt.");
  expireIfLate(a);
  return a;
}

const OPTIONS = new Set(["A", "B", "C", "D"]);
function readAnswers(a: MockAttempt, body: unknown): Map<number, Option> | null {
  const list = (body as { answers?: unknown } | null)?.answers;
  if (!Array.isArray(list)) return null;
  const next = new Map<number, Option>();
  for (const x of list) {
    const qid = Number((x as { question_id?: unknown }).question_id);
    const opt = String((x as { selected_option?: unknown }).selected_option);
    if (!a.question_ids.includes(qid) || !OPTIONS.has(opt)) return null;
    next.set(qid, opt as Option);
  }
  return next;
}

let autosaveFailures = 0;

// ---------- handlers ----------
export const testsHandlers = [
  // ===== Trainer: tests per batch (ELAM-191) =====
  http.get("*/api/batches/:id/tests", as("TRAINER", ({ me, params }) => {
    const b = ownBatch(me, params.id);
    if (b instanceof Response) return b;
    if (mockFailing("tests-list")) return serverError();
    return ok(tests.filter((t) => same(t.batch_id, b.id)).sort((x, y) => x.opens_at - y.opens_at).map(trainerTestOut));
  })),

  http.post("*/api/batches/:id/tests", as("TRAINER", async ({ me, params, request }) => {
    const b = ownBatch(me, params.id);
    if (b instanceof Response) return b;
    if (b.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed, so tests can't be added.");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const fields: Record<string, string> = {};
    const title = String(body.title ?? "").trim();
    const n = Number(body.question_count);
    const dur = Number(body.duration_minutes);
    const opens = Date.parse(String(body.opens_at ?? ""));
    const closes = Date.parse(String(body.closes_at ?? ""));
    if (!title || title.length > 150) fields.title = "Title is required (up to 150 characters).";
    if (!Number.isInteger(n) || n < 1) fields.question_count = "Number of questions must be a whole number of at least 1.";
    if (!Number.isInteger(dur) || dur < 5 || dur > 300) fields.duration_minutes = "Duration must be 5 to 300 minutes.";
    if (!Number.isFinite(opens)) fields.opens_at = "Opening time is required.";
    else if (opens < Date.now() - 2 * MIN) fields.opens_at = "The opening time can't be in the past.";
    if (!Number.isFinite(closes) || (Number.isFinite(opens) && closes <= opens)) fields.closes_at = "The closing time must be after the opening time.";
    if (Object.keys(fields).length) return fail(400, "VALIDATION_ERROR", Object.values(fields)[0], { fields });
    const t: MockTest = { id: ++nextTestId, batch_id: Number(b.id), title, question_count: n, duration_minutes: dur, opens_at: opens, closes_at: closes, is_published: false, question_ids: [] };
    tests.push(t);
    persist();
    return ok(trainerTestOut(t), 201);
  }, 500)),

  http.patch("*/api/tests/:id/publish", as("TRAINER", ({ me, params }) => {
    const t = findTest(params.id);
    if (!t) return fail(404, "NOT_FOUND", "That test doesn't exist.");
    const b = ownBatch(me, t.batch_id);
    if (b instanceof Response) return b;
    if (b.status === "CLOSED") return fail(409, "BATCH_CLOSED", "This batch is closed.");
    if (t.is_published) return fail(409, "TEST_ALREADY_PUBLISHED", "This test is already published.");
    const bank = bankOf(b.id);
    if (bank.length < t.question_count) {
      return fail(400, "INSUFFICIENT_BANK_QUESTIONS", `This test needs ${t.question_count} questions but the bank has ${bank.length}.`, { required: t.question_count, available: bank.length });
    }
    t.is_published = true;
    t.question_ids = bank.slice(0, t.question_count).map((q) => q.id);
    persist();
    return ok(trainerTestOut(t));
  }, 500)),

  // ===== Trainer: results (ELAM-193) =====
  http.get("*/api/trainer/tests/:id/results", as("TRAINER", ({ me, params }) => {
    const t = findTest(params.id);
    if (!t) return fail(404, "NOT_FOUND", "That test doesn't exist.");
    const b = findBatch(t.batch_id)!;
    if (!same(b.trainer_id, me.id)) return fail(403, "TEST_ACCESS_DENIED", "You don't have access to this test.");
    const pass = passPct(b);
    const students = [...seed.enrolledIn(b.id)]
      .map((id) => seed.users.find((u) => u.id === id))
      .filter((u): u is User => !!u)
      .map((u) => {
        const done = finished(attemptsOf(t, u.id));
        const best = done.length ? Math.max(...done.map((a) => a.score_pct ?? 0)) : null;
        const last = done.length ? Math.max(...done.map((a) => a.submitted_at ?? 0)) : null;
        return { student_id: u.id, full_name: u.full_name, email: u.email, attempts_used: done.length, best_score_pct: best, passed: best === null ? null : best >= pass, last_attempt_at: last ? iso(last) : null };
      });
    return ok({
      test: { id: t.id, title: t.title, batch_id: b.id, batch_code: b.batch_code, question_count: t.question_count, status: trainerTestOut(t).status },
      pass_pct: pass,
      students,
      summary: {
        passed: students.filter((s) => s.passed === true).length,
        failed: students.filter((s) => s.passed === false).length,
        not_attempted: students.filter((s) => s.passed === null).length,
      },
    });
  })),

  // ===== Student: tests (assumed list and detail) =====
  http.get("*/api/student/tests", as("STUDENT", ({ me }) => {
    if (mockFailing("tests-list")) return serverError();
    const mine = tests.filter((t) => t.is_published && seed.enrolledIn(t.batch_id).has(me.id)).sort((x, y) => x.opens_at - y.opens_at);
    return ok(mine.map((t) => studentView(t, me.id)));
  })),

  http.get("*/api/student/tests/:id", as("STUDENT", ({ me, params }) => {
    const t = studentTest(me, params.id);
    if (t instanceof Response) return t;
    return ok(studentView(t, me.id));
  })),

  // ===== Attempts (ELAM-192 backend) =====
  http.post("*/api/tests/:id/start", as("STUDENT", ({ me, params }) => {
    const t = studentTest(me, params.id);
    if (t instanceof Response) return t;
    if (mockFailing("test-start")) return serverError();
    const b = findBatch(t.batch_id)!;
    const now = Date.now();
    if (now < t.opens_at) return fail(409, "TEST_NOT_OPEN", "This test hasn't opened yet.", { opens_at: iso(t.opens_at) });
    if (now > t.closes_at) return fail(409, "TEST_CLOSED", "This test has closed.");
    const all = attemptsOf(t, me.id);
    const running = all.find((a) => a.status === "IN_PROGRESS");
    if (running) return fail(409, "ATTEMPT_IN_PROGRESS", "You already have an attempt in progress.", { attempt_id: running.id });
    const att = attendanceOf(b, me.id);
    if (att.eligibility === "BELOW_REQUIREMENT") {
      const min = programOf(b)?.min_attendance_pct ?? 75;
      return fail(403, "ATTENDANCE_BELOW_REQUIREMENT", "Your attendance is below the requirement.", { attendance_pct: att.attendance_pct, min_attendance_pct: min });
    }
    const done = finished(all);
    const pass = passPct(b);
    if (done.some((a) => (a.score_pct ?? 0) >= pass)) return fail(409, "TEST_ALREADY_PASSED", "You've already passed this test.");
    const max = maxAttempts(b);
    if (done.length >= max) return fail(409, "NO_ATTEMPTS_LEFT", "You've used all your attempts.", { attempts_used: done.length, max_attempts: max });
    const a: MockAttempt = {
      id: ++nextAttemptId, test_id: t.id, student_id: me.id, attempt_number: done.length + 1, started_at: now,
      deadline: now + durationOf(t) * MIN, question_ids: [...t.question_ids], answers: new Map(), status: "IN_PROGRESS",
    };
    attempts.push(a);
    persist();
    return ok(attemptOut(a), 201);
  }, 500)),

  http.get("*/api/test-attempts/:id", as("STUDENT", ({ me, params }) => {
    const a = ownAttempt(me, params.id);
    if (a instanceof Response) return a;
    return ok(attemptOut(a));
  })),

  http.patch("*/api/test-attempts/:id/autosave", as("STUDENT", async ({ me, params, request }) => {
    const a = ownAttempt(me, params.id);
    if (a instanceof Response) return a;
    if (mockFailing("autosave")) {
      if (autosaveFailures < 2) { autosaveFailures++; return serverError(); }
    } else autosaveFailures = 0;
    if (a.status !== "IN_PROGRESS") return fail(409, "ATTEMPT_TIME_EXPIRED", "Time is up for this attempt. Your last saved answers were submitted.");
    if (Date.now() > a.deadline + GRACE_MS) { expireIfLate(a); return fail(409, "ATTEMPT_TIME_EXPIRED", "Time is up for this attempt."); }
    const next = readAnswers(a, await request.json().catch(() => null));
    if (!next) return fail(400, "VALIDATION_ERROR", "The answers couldn't be read.");
    a.answers = next;
    persist();
    return ok({ saved_at: iso(Date.now()), answered: next.size });
  }, 250)),

  http.post("*/api/test-attempts/:id/submit", as("STUDENT", async ({ me, params, request }) => {
    const a = ownAttempt(me, params.id);
    if (a instanceof Response) return a;
    if (mockFailing("submit")) return serverError();
    if (a.status === "AUTO_SUBMITTED") return fail(409, "ATTEMPT_TIME_EXPIRED", "Time was up, so your last saved answers were submitted.");
    if (a.status === "SUBMITTED") return fail(409, "ATTEMPT_ALREADY_SUBMITTED", "This attempt was already submitted.");
    const next = readAnswers(a, await request.json().catch(() => null));
    if (next) a.answers = next;
    grade(a, "SUBMITTED", Date.now());
    persist();
    return ok({ attempt_id: a.id, status: a.status, submitted_at: iso(a.submitted_at!) });
  }, 500)),

  // ===== Student: results (ELAM-193) =====
  http.get("*/api/student/tests/:id/results", as("STUDENT", ({ me, params }) => {
    const t = studentTest(me, params.id);
    if (t instanceof Response) return t;
    const v = studentView(t, me.id);
    const done = finished(attemptsOf(t, me.id));
    const bestAttempt = done.reduce<MockAttempt | undefined>((x, a) => (!x || (a.score_pct ?? 0) > (x.score_pct ?? 0) ? a : x), undefined);
    return ok({
      test: { id: t.id, title: t.title, batch_code: v.batch.batch_code, question_count: t.question_count },
      best_score_pct: v.best_score_pct, passed: v.passed, pass_pct: v.pass_pct, best_attempt_number: bestAttempt?.attempt_number ?? null,
      attempts: done.map((a) => ({ attempt_number: a.attempt_number, score_pct: a.score_pct ?? null, correct: a.correct ?? null, total: a.total ?? null, status: a.status, submitted_at: a.submitted_at ? iso(a.submitted_at) : null })),
      status: v.status, attempts_used: v.attempts_used, max_attempts: v.max_attempts, can_retake: v.can_retake, retake_reason: v.retake_reason,
    });
  })),
];
