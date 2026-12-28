// Epic 3 assessments (ELAM-192 test creation & scheduling, ELAM-194 test taking, ELAM-195 results 280–285, ELAM-196 retakes 286–290)
// Headed Chromium at 1280 and 375 px, MSW on. The tests mock keeps tests/attempts in sessionStorage, so reloads resume; a new context starts from the seed.
// localStorage.mockFail / mockQuickTestMinutes are read by the mock at request time.
import "./mock-guard.mjs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";

const BASE = "http://localhost:5173";
const SHOTS = fileURLToPath(new URL("./output/screens/", import.meta.url));
const results = [];
const consoleProblems = [];
let current = "";
let curPage = null; // screenshot on failure
const ONLY = process.argv[2] ?? ""; // optional filter: "trainer", "student", "timer", "states"

const browser = await chromium.launch({ headless: !!process.env.HEADLESS, slowMo: 15, executablePath: process.env.CHROMIUM_PATH || undefined });

function watchConsole(page, ignore = []) {
  page.on("pageerror", (e) => consoleProblems.push(`[${current}] pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    const loc = m.location()?.url ?? "";
    if (loc && !loc.startsWith(BASE) && !loc.startsWith("blob:")) return; // messages from YouTube/Vimeo frames
    if (m.type() === "error" && /Failed to load resource/.test(t)) return;
    if (ignore.some((r) => r.test(t))) return;
    if (m.type() === "error" || (m.type() === "warning" && /Warning|React|Missing|aria|Dialog/i.test(t))) consoleProblems.push(`[${current}] ${m.type()}: ${t.slice(0, 300)}`);
  });
}
const SEEN_STATUS = () => {
  window.__seen = new Set();
  const grab = () => document.querySelectorAll("[role=status][aria-label]").forEach((e) => window.__seen.add(e.getAttribute("aria-label")));
  new MutationObserver(grab).observe(document, { subtree: true, childList: true });
  // Count beforeunload listeners without firing the event (firing it would make MSW think the page is closing).
  window.__bu = 0;
  const add = window.addEventListener.bind(window), remove = window.removeEventListener.bind(window);
  window.addEventListener = (t, ...a) => { if (t === "beforeunload") window.__bu++; return add(t, ...a); };
  window.removeEventListener = (t, ...a) => { if (t === "beforeunload") window.__bu--; return remove(t, ...a); };
};
async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  await ctx.addInitScript(SEEN_STATUS);
  const page = await ctx.newPage();
  watchConsole(page);
  curPage = page;
  return { ctx, page };
}
const ROLE_OF = { "admin@edunet.org": "Super Admin", "trainer@edunet.org": "Trainer", "student@edunet.org": "Student" };
async function login(page, email, password) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Sign in as").selectOption({ label: ROLE_OF[email] });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
}
async function loginTrainer(page) {
  await login(page, "trainer@edunet.org", "Temp@123");
  await page.waitForURL(/\/change-password$/);
  await page.getByLabel("Temporary password").fill("Temp@123");
  await page.getByLabel("New password", { exact: true }).fill("NewPass@2026");
  await page.getByLabel("Confirm new password").fill("NewPass@2026");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL(/\/trainer$/);
}
async function loginStudent(page) {
  await login(page, "student@edunet.org", "Student@123");
  await page.waitForURL(/\/student$/);
}
async function check(id, desc, fn) {
  current = id;
  try {
    const evidence = await fn();
    results.push({ id, desc, ok: true, evidence: evidence ?? "" });
    console.log(`PASS ${id} — ${evidence ?? ""}`);
  } catch (e) {
    results.push({ id, desc, ok: false, evidence: String(e.message).split("\n")[0].slice(0, 300) });
    if (curPage) await curPage.screenshot({ path: `${SHOTS}FAIL-${id.replace(/[^\w@-]+/g, "_").slice(0, 80)}.png`, fullPage: true }).catch(() => {});
    console.log(`FAIL ${id} — ${String(e.message).split("\n").slice(0, 4).join(" | ")}`);
  }
}
const vis = async (loc, timeout = 8000) => { await loc.first().waitFor({ state: "visible", timeout }); };
const gone = async (loc, timeout = 8000) => { await loc.first().waitFor({ state: "hidden", timeout }); };
const toast = (page, text) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const dialog = (page) => page.getByRole("dialog");
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const isMobile = (page) => page.viewportSize().width < 768;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function navTo(page, label) {
  if (isMobile(page)) {
    await page.getByRole("button", { name: "Open menu" }).click();
    await dialog(page).getByRole("link", { name: label, exact: true }).click();
    await dialog(page).waitFor({ state: "detached" });
  } else {
    await page.locator("aside").getByRole("link", { name: label, exact: true }).click();
  }
}
async function navLabels(page) {
  if (isMobile(page)) {
    await page.getByRole("button", { name: "Open menu" }).click();
    const t = await dialog(page).getByRole("link").allInnerTexts();
    await page.keyboard.press("Escape");
    await dialog(page).waitFor({ state: "detached" });
    return t.map((x) => x.trim());
  }
  return (await page.locator("aside").getByRole("link").allInnerTexts()).map((x) => x.trim());
}
function track(page, method, re) {
  const seen = [];
  const fn = (r) => { if (r.method() === method && re.test(new URL(r.url()).pathname)) seen.push(r); };
  page.on("request", fn);
  return { get count() { return seen.length; }, stop: () => page.off("request", fn) };
}
/** Polls until fn() is truthy (for assertions right after an action, where the page may not have re-rendered yet). */
async function until(fn, msg, timeout = 5000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await fn()) return; await sleep(100); }
  throw new Error(msg);
}
const noSideScroll = async (page) => {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert(sw <= iw, `page scrolls sideways: ${sw} > ${iw}`);
};
const back = (page) => page.getByRole("button", { name: "Back" });
const setLS = (page, k, v) => page.evaluate(([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)), [k, v]);
const seen = (page) => page.evaluate(() => [...window.__seen]);
const cardValue = (page, label) => page.getByTestId(`summary-${label}`).locator("p").nth(1).innerText();
const apiFetch = (page, method, path, body) => page.evaluate(async ([method, path, body]) => {
  const r = await fetch(`http://localhost:4000/api${path}`, { method, headers: { Authorization: `Bearer ${localStorage.getItem("edunet.token")}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() };
}, [method, path, body]);
const todayIso = () => { const d = new Date(); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };


// =================================================================================================
// Shared bits for this script
/** ELAM-275 student label from the server's test_status + attempt_status (mirrors src/api/tests.ts studentLabel). */
const studentLabelOf = (t) => (t.attempt_status === "IN_PROGRESS" ? "Ongoing" : t.attempt_status === "SUBMITTED" ? "Completed" : t.test_status === "SCHEDULED" ? "Upcoming" : t.test_status === "OPEN" ? "Available" : "Closed");
const pctText = (n) => (n === null || n === undefined ? "—" : `${n}%`);
const localDT = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const daysFromNow = (n, h = 10) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d; };
const row = (page, title) => page.getByTestId("test-row").filter({ hasText: title });
const sTest = (page, title) => page.getByTestId("student-test").filter({ hasText: title });
const shot = (page, name) => page.screenshot({ path: `${SHOTS}${isMobile(page) ? "m" : "d"}-as-${name}.png`, fullPage: true });
const noToasts = (page) => page.locator("[data-sonner-toast]").first().waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
/** Clicks a menu link without waiting for the phone menu to close (a leave dialog may open instead). */
async function menuClick(page, label) {
  if (isMobile(page)) {
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("dialog").getByRole("link", { name: label, exact: true }).click();
  } else {
    await page.locator("aside").getByRole("link", { name: label, exact: true }).click();
  }
}
/** Records every /api response body the page receives (served by MSW's service worker). */
function recordApi(page) {
  const bodies = [];
  page.on("response", async (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith("/api/")) return;
    try { bodies.push({ path: `${r.request().method()} ${u.pathname}`, text: await r.text() }); } catch { /* body gone after navigation */ }
  });
  return bodies;
}
/** Tracks how many autosave PATCHes are in flight at once. */
function trackAutosave(page) {
  const st = { live: 0, max: 0, count: 0, bodies: [] };
  const isSave = (r) => r.method() === "PATCH" && /\/api\/test-attempts\/\d+\/autosave$/.test(new URL(r.url()).pathname);
  page.on("request", (r) => { if (isSave(r)) { st.live++; st.count++; st.max = Math.max(st.max, st.live); try { st.bodies.push(r.postDataJSON()); } catch {} } });
  const done = (r) => { if (isSave(r)) st.live--; };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  return st;
}

// =================================================================================================
// TRAINER — ELAM-192 Tests page, ELAM-195 trainer results (282–284)
async function trainer(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await loginTrainer(page);

  await check(`ELAM-192: "Tests" quick link on the dashboard and "Tests" in the menu${sfx}`, "", async () => {
    await vis(page.getByRole("link", { name: "Tests for S4F-2026-001" }));
    assert((await navLabels(page)).includes("Tests"), "menu has no Tests");
    await page.getByRole("link", { name: "Tests for S4F-2026-001" }).click();
    await page.waitForURL(/\/trainer\/batches\/101\/tests$/);
    await page.goto(`${BASE}/trainer`);
    await vis(page.getByRole("link", { name: "Tests for S4F-2026-001" }));
    await navTo(page, "Tests");
    await page.waitForURL(/\/trainer\/batches\/\d+\/tests$/);
    await vis(page.getByRole("heading", { level: 1, name: "Tests" }));
    return `dashboard "Tests for S4F-2026-001" → /trainer/batches/101/tests; menu Tests → ${new URL(page.url()).pathname}`;
  });

  await page.goto(`${BASE}/trainer/batches/101/tests`);
  const rows = page.getByTestId("test-row");

  await check(`ELAM-192: header (batch, program, course, bank size) and test list with status badges${sfx}`, "", async () => {
    await vis(rows);
    const head = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    for (const s of ["S4F-2026-001", "Skills4Future — Foundation Course"]) assert(head.includes(s), `header missing ${s}`);
    const bank = page.getByTestId("bank-size");
    assert((await bank.innerText()) === "8 questions", `bank ${await bank.innerText()}`);
    assert(/\/trainer\/batches\/101\/questions$/.test(await bank.getAttribute("href")), "bank link");
    const api = (await apiFetch(page, "GET", "/batches/101/tests")).json.data;
    await until(async () => (await rows.count()) === api.length, `rows should be ${api.length}`);
    const label = { SCHEDULED: "Scheduled", OPEN: "Open", CLOSED: "Closed" };
    const tally = {};
    for (const t of api) {
      const r = row(page, t.title);
      const badge = await r.getByTestId("test-state").innerText();
      assert(badge === label[t.status], `${t.title}: badge ${badge}, server ${t.status}`);
      assert((await r.getByTestId("test-questions").innerText()) === `${t.question_count} questions`, `${t.title} count`);
      tally[badge] = (tally[badge] ?? 0) + 1;
    }
    // CHANGED (ELAM-192 rework): no drafts — was Draft 2 / Scheduled 1 / Open 4 / Closed 1.
    assert(!tally.Draft && tally.Scheduled === 1 && tally.Open === 4 && tally.Closed === 1, JSON.stringify(tally));
    // CHANGED: no Publish buttons at all; "Results" on every row (was Publish ×2 on drafts, View results ×6 on published tests).
    assert((await page.getByRole("button", { name: /^Publish / }).count()) === 0, "a Publish button is still shown");
    assert((await page.getByRole("link", { name: /^View results for / }).count()) === api.length, "Results on every row");
    await noSideScroll(page);
    await shot(page, "trainer-tests");
    return `bank link "8 questions"; ${api.length} rows match GET /api/batches/101/tests (server status): Scheduled ${tally.Scheduled}, Open ${tally.Open}, Closed ${tally.Closed}; no Publish button; Results ×${api.length}`;
  });

  // CHANGED: the inline "Save as draft" form, its bank warning and the publish checks are replaced by the 3-step dialog
  // (full validation coverage is in browse-and-tests.mjs).
  await check(`ELAM-192: create in the 3-step dialog — one POST with question_ids and question_count, server status shown${sfx}`, "", async () => {
    const posts = track(page, "POST", /^\/api\/batches\/101\/tests$/);
    let body = null;
    const grab = (r) => { if (r.method() === "POST" && /\/api\/batches\/101\/tests$/.test(new URL(r.url()).pathname)) body = r.postDataJSON(); };
    page.on("request", grab);
    await page.getByRole("button", { name: "Create test" }).first().click();
    await vis(dialog(page).getByRole("heading", { name: "Create a test" }));
    await dialog(page).getByLabel("Title").fill("Revision quiz");
    await dialog(page).getByLabel("Duration (minutes)").fill("25");
    await dialog(page).getByRole("button", { name: "Next" }).click();
    await vis(dialog(page).getByTestId("bank-question"));
    for (const q of (await dialog(page).getByTestId("bank-question").all()).slice(0, 5)) await q.locator("input").check();
    assert((await dialog(page).getByTestId("selected-count").innerText()).startsWith("5 questions selected"), "count");
    await dialog(page).getByRole("button", { name: "Next" }).click();
    await dialog(page).getByLabel("Open at").fill(localDT(daysFromNow(3)));
    await dialog(page).getByLabel("Close at").fill(localDT(daysFromNow(10)));
    await dialog(page).getByRole("button", { name: "Create test" }).dblclick();
    await vis(toast(page, '"Revision quiz" created'));
    await gone(dialog(page));
    await vis(row(page, "Revision quiz"));
    posts.stop(); page.off("request", grab);
    assert(posts.count === 1, `${posts.count} POSTs`);
    assert(body && body.question_count === 5 && body.question_ids.length === 5 && body.open_at && body.close_at && !("is_published" in body), JSON.stringify(body));
    const t = (await apiFetch(page, "GET", "/batches/101/tests")).json.data.find((x) => x.title === "Revision quiz");
    assert((await row(page, "Revision quiz").getByTestId("test-state").innerText()) === "Scheduled" && t.status === "SCHEDULED", "new test should show the server's Scheduled");
    return `1 POST on double-click with question_count 5 + question_ids ×5 + open_at/close_at; toast; row "Revision quiz" badge Scheduled (server ${t.status})`;
  });

  await check(`ELAM-192: INSUFFICIENT_BANK_QUESTIONS shown on the Questions step${sfx}`, "", async () => {
    await noToasts(page);
    await page.getByRole("button", { name: "Create test" }).first().click();
    await dialog(page).getByLabel("Title").fill("Too short");
    await dialog(page).getByRole("button", { name: "Next" }).click();
    for (const q of (await dialog(page).getByTestId("bank-question").all()).slice(0, 2)) await q.locator("input").check();
    await dialog(page).getByRole("button", { name: "Next" }).click();
    await dialog(page).getByLabel("Open at").fill(localDT(daysFromNow(3)));
    await dialog(page).getByLabel("Close at").fill(localDT(daysFromNow(4)));
    await dialog(page).getByRole("button", { name: "Create test" }).click();
    const p = dialog(page).getByTestId("step-error");
    await vis(p);
    const txt = (await p.innerText()).replace(/\s+/g, " ");
    assert(/Choose more questions/.test(txt) && /at least 3 questions\. You've chosen 2 — choose 1 more\./.test(txt), txt);
    assert(/Step 2 of 3/.test(await dialog(page).getByTestId("create-step").innerText()), "not on the Questions step");
    await shot(page, "trainer-create-insufficient");
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await gone(dialog(page));
    return `"${txt}" on step 2`;
  });

  await check(`ELAM-192: closed batch read-only, empty list, list error + Retry, no access, not found${sfx}`, "", async () => {
    await page.getByLabel("Batch", { exact: true }).selectOption({ label: "AICTE-2025-004 · AICTE Green Skills 2025" });
    await page.waitForURL(/\/trainer\/batches\/102\/tests$/);
    await vis(page.getByText("No tests yet — create the first one"));
    await vis(page.getByText("This batch is closed", { exact: true }));
    // CHANGED: the Create test button is disabled (was: the inline form's fields and "Save as draft").
    assert(await page.getByRole("button", { name: "Create test" }).first().isDisabled(), "create enabled on closed batch");
    await shot(page, "trainer-tests-closed");
    const post = await apiFetch(page, "POST", "/batches/102/tests", { title: "x", question_count: 3, question_ids: [], duration_minutes: 10, open_at: daysFromNow(1).toISOString(), close_at: daysFromNow(2).toISOString() });
    assert(post.status === 409 && post.json.error_code === "BATCH_CLOSED", JSON.stringify(post.json));
    await page.goto(`${BASE}/trainer/batches/101/tests`);
    await vis(rows);
    assert((await seen(page)).includes("Loading tests…"), "no skeleton");
    await setLS(page, "mockFail", "tests-list");
    await page.goto(`${BASE}/trainer/batches/101/tests`);
    await vis(page.getByText("Couldn't load tests"), 15000);
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(rows, 10000);
    await page.goto(`${BASE}/trainer/batches/103/tests`);
    await vis(page.getByTestId("batch-no-access"));
    await shot(page, "trainer-tests-no-access");
    const denied = await apiFetch(page, "GET", "/batches/103/tests");
    await page.goto(`${BASE}/trainer/batches/999/tests`);
    await vis(page.getByTestId("batch-not-found"));
    await noSideScroll(page);
    return `102 (closed): empty state, 'This batch is closed', form disabled, API POST → 409 BATCH_CLOSED; skeleton; error + Retry; 103 → no access (API ${denied.status} ${denied.json.error_code}); 999 → not found`;
  });

  await check(`ELAM-282/283/284: trainer results — summary, table, search, sort, badges (from the API)${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer/batches/101/tests`);
    await page.getByRole("link", { name: "View results for Orientation check" }).click();
    await page.waitForURL(/\/trainer\/tests\/\d+\/results$/);
    const id = page.url().match(/tests\/(\d+)\/results/)[1];
    const resRows = page.getByTestId("result-row");
    await vis(resRows);
    await vis(page.getByRole("heading", { level: 1, name: "Results: Orientation check" }));
    const api = (await apiFetch(page, "GET", `/trainer/tests/${id}/results`)).json.data;
    const sum = api.summary;
    const shown = [await cardValue(page, "passed"), await cardValue(page, "failed"), await cardValue(page, "not-attempted")];
    assert(shown.join() === [sum.passed, sum.failed, sum.not_attempted].join(), `cards ${shown} vs API ${JSON.stringify(sum)}`);
    assert((await resRows.count()) === api.students.length, "row count");
    assert((await page.getByTestId("results-count").innerText()) === `${api.students.length} of ${api.students.length} students`, "count text");
    const badges = await page.getByTestId("results-table").locator("tbody tr td:last-child").allInnerTexts();
    const tally = (s) => badges.filter((b) => b.trim() === s).length;
    assert(tally("Passed") === sum.passed && tally("Failed") === sum.failed && tally("Not attempted") === sum.not_attempted, `badges ${tally("Passed")}/${tally("Failed")}/${tally("Not attempted")}`);
    const priya = api.students.find((s) => s.email === "student@edunet.org");
    const pr = resRows.filter({ hasText: "student@edunet.org" });
    assert((await pr.getByTestId("result-score").innerText()) === pctText(priya.best_score_pct), "Priya's score not exact");
    // sort by best score
    const scores = async () => (await page.getByTestId("result-score").allInnerTexts()).map((t) => (t === "—" ? null : Number(t.replace("%", ""))));
    const sortBtn = page.getByRole("button", { name: /Best score/ });
    await sortBtn.click();
    let s = await scores();
    let nums = s.filter((x) => x !== null);
    assert(nums.every((v, i) => i === 0 || nums[i - 1] >= v) && s.indexOf(null) >= nums.length, `desc ${s.slice(0, 6)}`);
    await sortBtn.click();
    s = await scores();
    nums = s.filter((x) => x !== null);
    assert(nums.every((v, i) => i === 0 || nums[i - 1] <= v) && s.indexOf(null) >= nums.length, `asc ${s.slice(0, 6)}`);
    // search
    await page.getByLabel("Search students").fill("priya");
    await until(async () => (await resRows.count()) === 1, "search by name");
    await page.getByLabel("Search students").fill("students.example.in");
    await until(async () => (await resRows.count()) === api.students.length - 1, "search by email");
    await page.getByLabel("Search students").fill("nobody-here");
    await vis(page.getByText("No students match your search"));
    await page.getByRole("button", { name: "Clear search" }).click();
    await until(async () => (await resRows.count()) === api.students.length, "clear search");
    for (const k of ["student_id", "full_name", "email", "attempts_used", "best_score_pct", "passed", "last_attempt_at"]) assert(k in api.students[0], `row missing ${k}`);
    assert(!/password|temp_pass|failed_attempt/i.test(JSON.stringify(api)), "sensitive field in results");
    await noSideScroll(page);
    await shot(page, "trainer-results");
    const missing = await apiFetch(page, "GET", "/trainer/tests/99999/results");
    await page.goto(`${BASE}/trainer/tests/99999/results`);
    await vis(page.getByTestId("test-not-found"));
    return `GET /api/trainer/tests/${id}/results: Passed ${sum.passed} / Failed ${sum.failed} / Not attempted ${sum.not_attempted} shown exactly; badges match; Priya ${pctText(priya.best_score_pct)}; sort desc/asc (blanks last); search name/email/none + Clear; no sensitive fields; 99999 → ${missing.status}, 'Test not found'`;
  });

  await check(`ELAM-192: menu highlights Tests on the tests and results pages${sfx}`, "", async () => {
    const current = async () => {
      if (isMobile(page)) {
        await page.getByRole("button", { name: "Open menu" }).click();
        const t = await dialog(page).locator('a[aria-current="page"]').allInnerTexts();
        await page.keyboard.press("Escape");
        await dialog(page).waitFor({ state: "detached" });
        return t.map((x) => x.trim());
      }
      return (await page.locator('aside a[aria-current="page"]').allInnerTexts()).map((x) => x.trim());
    };
    await page.goto(`${BASE}/trainer/batches/101/tests`);
    await vis(rows);
    const a = await current();
    await page.goto(`${BASE}/trainer/tests/8105/results`);
    await vis(page.getByTestId("result-row"));
    const b = await current();
    assert(a.join() === "Tests" && b.join() === "Tests", `${a} / ${b}`);
    return "Tests is the current menu item on /trainer/batches/101/tests and /trainer/tests/8105/results";
  });
  await ctx.close();
}

// =================================================================================================
// STUDENT — ELAM-194 list/start/runner, ELAM-195 results (280/281), ELAM-196 retakes (286–289)
async function student(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  const bodies = recordApi(page);
  const saves = trackAutosave(page);
  const unloadDialogs = [];
  page.on("dialog", (d) => { if (d.type() === "beforeunload") { unloadDialogs.push(d.message()); d.accept(); } else d.dismiss(); });
  await loginStudent(page);

  await check(`ELAM-286 / Step 5: dashboard upcoming tests come from GET /api/student/tests, with TestStatusCard${sfx}`, "", async () => {
    const items = page.getByTestId("test-item");
    await vis(items);
    const api = (await apiFetch(page, "GET", "/student/tests")).json.data;
    // CHANGED (ELAM-275): Upcoming / Available / Ongoing from test_status + attempt_status (was status UPCOMING or OPEN).
    const up = api.filter((t) => ["Upcoming", "Available", "Ongoing"].includes(studentLabelOf(t)));
    assert(api.every((t) => !("status" in t) && ["SCHEDULED", "OPEN", "CLOSED"].includes(t.test_status)), "list should carry test_status, not status");
    await until(async () => (await items.count()) === up.length, `dashboard should list ${up.length}`);
    for (const t of up) {
      const it = items.filter({ hasText: t.title });
      const line = await it.getByTestId("attempt-line").innerText();
      const expect = !t.attempts_used ? `No attempts yet · ${t.max_attempts} allowed` : `Attempt ${t.attempts_used} of ${t.max_attempts}`;
      assert(line === expect, `${t.title}: "${line}" vs "${expect}"`);
    }
    await page.getByRole("link", { name: `Open ${up[0].title}` }).click();
    await page.waitForURL(new RegExp(`/student/tests/${up[0].id}$`));
    await page.goBack();
    await page.waitForURL(/\/student$/);
    return `${up.length} Upcoming/Available/Ongoing tests = API (${up.map((t) => t.title).join(", ")}); attempt lines from the server; Open → start page`;
  });

  await check(`ELAM-194 / ELAM-286: "My tests" menu and list with TestStatusCard${sfx}`, "", async () => {
    assert((await navLabels(page)).join() === "Dashboard,My tests", `menu ${await navLabels(page)}`);
    await navTo(page, "My tests");
    await page.waitForURL(/\/student\/tests$/);
    const cards = page.getByTestId("student-test");
    await vis(cards);
    const api = (await apiFetch(page, "GET", "/student/tests")).json.data;
    await until(async () => (await cards.count()) === api.length, `cards should be ${api.length}`);
    assert(api.length === 7, `seed should give Priya 7 tests, got ${api.length}`);
    // CHANGED (ELAM-275): labels Upcoming / Available / Ongoing / Completed / Closed mapped from test_status + attempt_status
    // (was Upcoming / Open / Completed / Closed from a single status field).
    const labels = {};
    for (const t of api) {
      const shown = await sTest(page, t.title).getByTestId("student-test-status").innerText();
      assert(shown === studentLabelOf(t), `${t.title}: ${shown} vs ${studentLabelOf(t)}`);
      labels[shown] = (labels[shown] ?? 0) + 1;
      if (typeof t.total_marks === "number") assert((await sTest(page, t.title).getByTestId("total-marks").innerText()).includes(`${t.total_marks} marks`), `${t.title} total marks`);
    }
    assert((await cards.getByTestId("test-status-card").count()) === api.length, "status cards");
    assert((await sTest(page, "Solar energy quiz").getByTestId("attempt-line").innerText()) === "Attempt 1 of 2", "Solar");
    assert((await sTest(page, "Water conservation quiz").getByTestId("attempt-line").innerText()) === "Attempt 2 of 2", "Water");
    assert((await sTest(page, "Quick check").getByTestId("attempt-line").innerText()) === "No attempts yet · 2 allowed", "Quick");
    assert((await page.getByRole("link", { name: /^Results for / }).count()) === api.filter((t) => t.attempts_used > 0).length, "Results links only after an attempt");
    await noSideScroll(page);
    await shot(page, "student-tests");
    return `menu "Dashboard, My tests"; ${api.length} cards = GET /api/student/tests mapped from test_status/attempt_status (${JSON.stringify(labels)}); total marks when sent; Solar "Attempt 1 of 2", Water "Attempt 2 of 2", Quick "No attempts yet · 2 allowed"`;
  });

  await check(`ELAM-194: start page shows title, batch, questions, duration, window and rules${sfx}`, "", async () => {
    await page.getByRole("link", { name: "Open Quick check" }).click();
    await page.waitForURL(/\/student\/tests\/\d+$/);
    await vis(page.getByRole("heading", { level: 1, name: "Quick check" }));
    const main = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    assert(/S4F-2026-001/.test(main) && /2 min/.test(main), main.slice(0, 300));
    assert((await page.getByTestId("test-questions").innerText()) === "4", "questions");
    assert((await page.getByTestId("test-rules").locator("li").count()) >= 4, "rules");
    await vis(page.getByTestId("start-test"));
    await noSideScroll(page);
    await shot(page, "student-start");
    return "Quick check: S4F-2026-001, 4 questions, 2 min, opens/closes, 4 rules, Start test";
  });

  await check(`ELAM-194: start refused — ATTENDANCE_BELOW_REQUIREMENT explained${sfx}`, "", async () => {
    await page.goto(`${BASE}/student/tests`);
    await page.getByRole("link", { name: "Open Digital skills check" }).click();
    const posts = track(page, "POST", /^\/api\/tests\/\d+\/start$/);
    await page.getByTestId("start-test").dblclick();
    const r = page.getByTestId("start-refusal");
    await vis(r);
    posts.stop();
    const txt = (await r.innerText()).replace(/\s+/g, " ");
    assert(/Your attendance is below the requirement/.test(txt) && /Your attendance is 25% and this program needs at least 75%/.test(txt), txt);
    assert(posts.count === 1, `${posts.count} POSTs`);
    assert(!/attempt\//.test(page.url()), "should stay on the start page");
    await shot(page, "student-refused-attendance");
    return `1 POST → 403; "${txt.slice(0, 110)}…"`;
  });

  await check(`ELAM-196 (287/289): not eligible — passed, no attempts left (button hidden, server reason)${sfx}`, "", async () => {
    const api = (await apiFetch(page, "GET", "/student/tests")).json.data;
    const mid = api.find((t) => t.title === "Green skills mid-term");
    const water = api.find((t) => t.title === "Water conservation quiz");
    await page.goto(`${BASE}/student/tests/${mid.id}`);
    await vis(page.getByTestId("no-retake"));
    assert((await page.getByTestId("no-retake").innerText()) === mid.retake_reason && /passed/.test(mid.retake_reason), mid.retake_reason);
    assert((await page.getByTestId("start-test").count()) + (await page.getByTestId("retake-test").count()) === 0, "button shown for passed");
    assert((await page.getByTestId("best-score").innerText()) === pctText(mid.best_score_pct), "mid best");
    await page.goto(`${BASE}/student/tests/${water.id}`);
    await vis(page.getByTestId("no-retake"));
    assert((await page.getByTestId("no-retake").innerText()) === water.retake_reason && /used all 2 attempts/.test(water.retake_reason), water.retake_reason);
    assert((await page.getByTestId("retake-test").count()) === 0, "retake shown with no attempts left");
    assert((await page.getByTestId("attempts-used").innerText()) === "2" && (await page.getByTestId("max-attempts").innerText()) === "2", "used/max");
    await shot(page, "student-no-attempts-left");
    const s1 = await apiFetch(page, "POST", `/tests/${mid.id}/start`);
    const s2 = await apiFetch(page, "POST", `/tests/${water.id}/start`);
    assert(s1.json.error_code === "TEST_ALREADY_PASSED" && s2.json.error_code === "NO_ATTEMPTS_LEFT", `${s1.json.error_code} ${s2.json.error_code}`);
    return `mid-term: "${mid.retake_reason}", no button, best ${pctText(mid.best_score_pct)}; water: "${water.retake_reason}", 2 of 2; server also refuses (TEST_ALREADY_PASSED, NO_ATTEMPTS_LEFT)`;
  });

  // ---------- Retake → runner (Solar energy quiz, 20 min) ----------
  let solarId, attemptUrl;
  await check(`ELAM-196 (287/288): Retake shown when eligible; one POST; opens the runner${sfx}`, "", async () => {
    const solar = (await apiFetch(page, "GET", "/student/tests")).json.data.find((t) => t.title === "Solar energy quiz");
    solarId = solar.id;
    assert(solar.can_retake === true, "server says no retake");
    await page.goto(`${BASE}/student/tests/${solarId}`);
    await vis(page.getByTestId("retake-test"));
    assert((await page.getByTestId("retake-reason").innerText()) === solar.retake_reason, "reason");
    assert((await page.getByTestId("attempt-line").innerText()) === "Attempt 1 of 2", "line");
    assert((await page.getByTestId("best-score").innerText()) === pctText(solar.best_score_pct), "previous best");
    const posts = track(page, "POST", /^\/api\/tests\/\d+\/start$/);
    await page.getByTestId("retake-test").dblclick();
    await page.waitForURL(/\/attempt\/\d+$/);
    await vis(page.getByTestId("question-text"));
    posts.stop();
    assert(posts.count === 1, `${posts.count} POSTs`);
    attemptUrl = page.url();
    assert(/Attempt 2/.test(await page.locator("main").innerText()), "attempt number");
    return `"${solar.retake_reason}"; previous best ${pctText(solar.best_score_pct)}; double-click → 1 POST /api/tests/${solarId}/start → runner, Attempt 2`;
  });

  await check(`ELAM-194: runner — one question at a time, A–D, Prev/Next, palette, mark for review, Back disabled${sfx}`, "", async () => {
    await until(async () => await back(page).isDisabled(), "Back should be disabled during the attempt");
    assert((await page.getByTestId("question-position").innerText()) === "Question 1 of 5", "position");
    for (const k of ["A", "B", "C", "D"]) await vis(page.getByTestId(`option-${k}`));
    const pal = page.getByTestId("palette").getByRole("button");
    assert((await pal.count()) === 5, "palette size");
    assert(await page.getByRole("button", { name: /Previous/ }).isDisabled(), "Previous enabled on Q1");
    await page.getByTestId("option-B").click();
    assert((await page.getByTestId("option-B").getAttribute("aria-checked")) === "true", "B not checked");
    await page.getByTestId("option-C").click();
    assert((await page.getByTestId("option-B").getAttribute("aria-checked")) === "false" && (await page.getByTestId("option-C").getAttribute("aria-checked")) === "true", "single choice");
    assert((await page.getByTestId("answered-count").innerText()) === "1 of 5 answered", "count");
    assert(/Question 1: answered, current/.test(await pal.nth(0).getAttribute("aria-label")), await pal.nth(0).getAttribute("aria-label"));
    await page.getByRole("button", { name: /^Next/ }).click();
    assert((await page.getByTestId("question-position").innerText()) === "Question 2 of 5", "next");
    await page.getByRole("button", { name: "Mark for review" }).click();
    await vis(page.getByRole("button", { name: "Marked for review" }));
    assert(/Question 2: not answered, marked for review, current/.test(await pal.nth(1).getAttribute("aria-label")), await pal.nth(1).getAttribute("aria-label"));
    await page.getByRole("button", { name: /Previous/ }).click();
    assert((await page.getByTestId("question-position").innerText()) === "Question 1 of 5", "prev");
    assert((await page.getByTestId("option-C").getAttribute("aria-checked")) === "true", "answer kept");
    await pal.nth(3).click();
    assert((await page.getByTestId("question-position").innerText()) === "Question 4 of 5", "palette jump");
    assert(await page.getByRole("button", { name: /^Next/ }).isEnabled(), "next on Q4");
    await pal.nth(4).click();
    assert((await page.getByRole("button", { name: /^Next/ }).count()) === 0 || (await page.getByRole("button", { name: /^Next/ }).isDisabled()), "Next on last question");
    await noSideScroll(page);
    await shot(page, "runner");
    return "Q1 of 5; options A–D (radio, single choice); answered 1 of 5; palette states (answered/not answered/marked/current); Next/Prev/palette jump; Prev disabled on Q1, Next not on Q5; header Back disabled";
  });

  await check(`ELAM-194: autosave — debounced after a change, payload {answers:[{question_id,selected_option}]}, never two at once${sfx}`, "", async () => {
    await page.getByTestId("option-A").click();
    await page.getByTestId("palette").getByRole("button").nth(2).click();
    await page.getByTestId("option-D").click();
    await until(async () => saves.bodies.at(-1)?.answers?.length === 3 && saves.live === 0 && /^Saved \d\d:\d\d:\d\d$/.test(await page.getByTestId("save-status").innerText()), "should save 3 answers and show Saved hh:mm:ss", 10000);
    const last = saves.bodies.at(-1);
    assert(Array.isArray(last?.answers) && last.answers.length === 3 && last.answers.every((a) => "question_id" in a && /^[ABCD]$/.test(a.selected_option)), JSON.stringify(last));
    assert(saves.max === 1, `max ${saves.max} autosaves in flight`);
    const att = (await apiFetch(page, "GET", `/test-attempts/${attemptUrl.match(/attempt\/(\d+)/)[1]}`)).json.data;
    assert(att.saved_answers.length === 3, "server did not keep 3 answers");
    return `${saves.count} PATCH so far, max in flight ${saves.max}; last payload ${JSON.stringify(last).slice(0, 120)}; "${await page.getByTestId("save-status").innerText()}"`;
  });

  await check(`ELAM-194: autosave failure → "Offline — will retry", backoff, then Saved${sfx}`, "", async () => {
    await setLS(page, "mockFail", "autosave");
    const before = saves.count;
    await page.getByTestId("palette").getByRole("button").nth(1).click();
    await page.getByTestId("option-A").click();
    await until(async () => /Offline — will retry/.test(await page.getByTestId("save-status").innerText()), "should show Offline", 10000);
    await shot(page, "runner-offline");
    await until(async () => /^Saved /.test(await page.getByTestId("save-status").innerText()), "should recover to Saved", 25000);
    const tries = saves.count - before;
    assert(tries >= 3, `${tries} tries (2 failures + 1 success expected)`);
    assert(saves.max === 1, `max ${saves.max} in flight`);
    await setLS(page, "mockFail", null);
    assert((await page.getByTestId("answered-count").innerText()) === "4 of 5 answered", "answers kept");
    return `mockFail autosave: 2 failures → "Offline — will retry", retried with backoff (${tries} requests), then "Saved"; never two at once; answers kept`;
  });

  await check(`ELAM-194: leave warning on menu and Back-button navigation; beforeunload armed${sfx}`, "", async () => {
    assert((await page.evaluate(() => window.__bu)) > 0, "beforeunload not armed");
    await menuClick(page, "My tests");
    const leave = page.getByRole("dialog", { name: "Leave the test?" });
    await vis(leave);
    await vis(leave.getByText("Leave the test? Your answers are saved and the timer keeps running.").or(leave.getByText("Your answers are saved and the timer keeps running.")));
    await shot(page, "runner-leave");
    await leave.getByRole("button", { name: "Stay on the test" }).click();
    await gone(leave);
    assert(page.url() === attemptUrl, "left the test");
    await page.goBack();
    await vis(leave);
    await leave.getByRole("button", { name: "Stay on the test" }).click();
    await gone(leave);
    assert(page.url() === attemptUrl, "browser back left the test");
    await menuClick(page, "Dashboard");
    await vis(leave);
    await leave.getByRole("button", { name: "Leave test" }).click();
    await page.waitForURL(/\/student$/);
    await page.goto(`${BASE}/student/tests/${solarId}`);
    await vis(page.getByTestId("resume-test"));
    assert((await page.getByTestId("retake-test").count()) === 0, "retake while in progress");
    const again = await apiFetch(page, "POST", `/tests/${solarId}/start`);
    assert(again.status === 409 && again.json.error_code === "ATTEMPT_IN_PROGRESS" && String(again.json.details.attempt_id) === attemptUrl.match(/attempt\/(\d+)/)[1], JSON.stringify(again.json));
    await page.getByTestId("resume-test").click();
    await page.waitForURL(attemptUrl);
    await vis(page.getByTestId("question-text"));
    assert((await page.getByTestId("answered-count").innerText()) === "4 of 5 answered", "answers not restored");
    return "menu → 'Leave the test?' (Stay keeps you); browser Back → same dialog; Leave → dashboard; start page shows Resume (API 409 ATTEMPT_IN_PROGRESS with attempt_id); Resume → 4 of 5 answers restored";
  });

  await check(`ELAM-194: refresh resumes the attempt (answers and timer from the server)${sfx}`, "", async () => {
    await page.getByTestId("palette").getByRole("button").nth(3).click();
    await page.getByTestId("option-B").click();
    await until(async () => /^Saved /.test(await page.getByTestId("save-status").innerText()) && (await page.getByTestId("answered-count").innerText()) === "5 of 5 answered", "save before reload", 10000);
    await sleep(300);
    const t1 = await page.getByTestId("timer").innerText();
    await page.reload();
    await vis(page.getByTestId("question-text"));
    assert(page.url() === attemptUrl, "URL changed");
    assert((await page.getByTestId("answered-count").innerText()) === "5 of 5 answered", "answers lost on reload");
    const t2 = await page.getByTestId("timer").innerText();
    const sec = (t) => { const [m, s] = t.split(":").map(Number); return m * 60 + s; };
    assert(sec(t2) <= sec(t1) && sec(t2) > sec(t1) - 30, `timer ${t1} → ${t2}`);
    return `reload → same attempt, 5 of 5 answered, timer ${t1} → ${t2} (keeps running)${unloadDialogs.length ? `; browser showed the leave-page prompt on reload` : ""}`;
  });

  await check(`ELAM-194: submit — confirm shows unanswered count; one POST; results; attempt can't be reopened${sfx}`, "", async () => {
    await page.getByTestId("open-submit").click();
    await vis(dialog(page).getByTestId("submit-summary"));
    assert((await dialog(page).getByTestId("submit-summary").innerText()) === "You've answered 5 of 5 questions. Every question has an answer.", await dialog(page).getByTestId("submit-summary").innerText());
    await dialog(page).getByRole("button", { name: "Keep working" }).click();
    await gone(dialog(page));
    const posts = track(page, "POST", /^\/api\/test-attempts\/\d+\/submit$/);
    await page.getByTestId("open-submit").click();
    await shot(page, "runner-submit-confirm");
    await dialog(page).getByRole("button", { name: "Submit", exact: true }).dblclick();
    await page.waitForURL(new RegExp(`/student/tests/${solarId}/results$`));
    await vis(toast(page, "Test submitted"));
    posts.stop();
    assert(posts.count === 1, `${posts.count} submit POSTs`);
    await vis(page.getByTestId("latest-score"));
    assert(/Attempt 2/.test(await page.getByTestId("latest-score").innerText()), "latest attempt");
    await page.goto(attemptUrl);
    await page.waitForURL(new RegExp(`/student/tests/${solarId}/results$`));
    await vis(toast(page, "This attempt has already ended"));
    assert((await page.getByTestId("question-text").count()) === 0, "questions shown after submit");
    const att = (await apiFetch(page, "GET", `/test-attempts/${attemptUrl.match(/attempt\/(\d+)/)[1]}`)).json.data;
    assert(att.questions.length === 0 && att.status === "SUBMITTED", "server still returns questions after submit");
    const late = await apiFetch(page, "POST", `/test-attempts/${attemptUrl.match(/attempt\/(\d+)/)[1]}/submit`, { answers: [] });
    assert(late.status === 409 && late.json.error_code === "ATTEMPT_ALREADY_SUBMITTED", JSON.stringify(late.json));
    return "confirm 'You've answered 5 of 5 questions. Every question has an answer.'; Keep working closes; double-click Submit → 1 POST; → results, toast; old attempt URL → results; questions never shown again; resubmit → 409 ATTEMPT_ALREADY_SUBMITTED";
  });

  await check(`ELAM-280/281/286: student results — latest, best with Pass/Fail, history with best highlighted, status card${sfx}`, "", async () => {
    const api = (await apiFetch(page, "GET", `/student/tests/${solarId}/results`)).json.data;
    const latest = api.attempts.reduce((a, b) => (b.attempt_number > a.attempt_number ? b : a));
    const lt = (await page.getByTestId("latest-score").innerText()).replace(/\s+/g, " ");
    assert(lt.includes(pctText(latest.score_pct)) && lt.includes(`${latest.correct} of ${latest.total} correct`), lt);
    const bc = (await page.getByTestId("best-score-card").innerText()).replace(/\s+/g, " ");
    assert(bc.includes(pctText(api.best_score_pct)) && bc.includes(`Pass mark ${api.pass_pct}%`), bc);
    assert((await page.getByTestId("pass-badge").innerText()) === (api.passed ? "Passed" : "Failed"), "pass badge");
    const rowsA = page.getByTestId("attempt-row");
    assert((await rowsA.count()) === 2, "2 attempts");
    const best = page.locator('[data-testid=attempt-row][data-best="true"]');
    assert((await best.count()) === 1 && (await best.innerText()).includes(pctText(api.best_score_pct)), "best row");
    assert((await page.getByTestId("attempt-line").innerText()) === `Attempt ${api.attempts_used} of ${api.max_attempts}`, "status card");
    if (api.can_retake) await vis(page.getByTestId("retake-test"));
    else assert((await page.getByTestId("no-retake").innerText()) === api.retake_reason && (await page.getByTestId("retake-test").count()) === 0, "no-retake");
    assert(!/"questions"|correct_option/.test(JSON.stringify(api)), "results leak questions");
    await noSideScroll(page);
    await shot(page, "student-results");
    return `latest ${pctText(latest.score_pct)} (${latest.correct}/${latest.total}); best ${pctText(api.best_score_pct)} ${api.passed ? "Passed" : "Failed"} vs ${api.pass_pct}%; 2 rows, best highlighted; "Attempt ${api.attempts_used} of ${api.max_attempts}"; ${api.can_retake ? "Retake shown" : `"${api.retake_reason}"`}`;
  });

  await check(`ELAM-281/289: Water results (2 of 2, failed, best = attempt 2) and Mid-term (passed)${sfx}`, "", async () => {
    const list = (await apiFetch(page, "GET", "/student/tests")).json.data;
    const water = list.find((t) => t.title === "Water conservation quiz");
    const mid = list.find((t) => t.title === "Green skills mid-term");
    await page.goto(`${BASE}/student/tests/${water.id}/results`);
    await vis(page.getByTestId("attempt-row"));
    assert((await page.getByTestId("attempt-row").count()) === 2, "water rows");
    const best = page.locator('[data-testid=attempt-row][data-best="true"]');
    assert(/^\s*#?2\b/.test(await best.locator("td").first().innerText()), `best row ${await best.innerText()}`);
    assert((await page.getByTestId("pass-badge").innerText()) === "Failed", "water failed");
    assert((await page.getByTestId("retake-test").count()) === 0 && /used all 2 attempts/.test(await page.getByTestId("no-retake").innerText()), "water retake");
    await shot(page, "student-results-water");
    await page.goto(`${BASE}/student/tests/${mid.id}/results`);
    await vis(page.getByTestId("attempt-row"));
    assert((await page.getByTestId("pass-badge").innerText()) === "Passed", "mid passed");
    assert((await page.getByTestId("retake-test").count()) === 0 && /passed/.test(await page.getByTestId("no-retake").innerText()), "mid retake");
    return `water: 2 rows, best #2 (${pctText(water.best_score_pct)}), Failed, "${water.retake_reason}"; mid-term: Passed (${pctText(mid.best_score_pct)}), "${mid.retake_reason}"`;
  });

  await check(`ELAM-194: no correct answers in any student response${sfx}`, "", async () => {
    assert(bodies.length > 10, `only ${bodies.length} responses recorded`);
    const leaks = bodies.filter((b) => /correct_option|correctOption|answer_key|is_correct/.test(b.text));
    assert(leaks.length === 0, `leaks in ${leaks.map((l) => l.path).join(", ")}`);
    const starts = bodies.filter((b) => /^(POST \/api\/tests\/\d+\/start|GET \/api\/test-attempts\/\d+)$/.test(b.path));
    for (const s of starts) {
      const d = JSON.parse(s.text).data;
      if (!d?.questions) continue;
      for (const q of d.questions) assert(Object.keys(q).sort().join() === "id,options,text", `question keys ${Object.keys(q)}`);
    }
    return `${bodies.length} /api responses checked; no correct_option/answer key; attempt questions carry only id, text, options (${starts.length} attempt responses)`;
  });

  await check(`ELAM-194/195: access — another student's attempt, unknown test, trainer page; list error + Retry; start error + Retry${sfx}`, "", async () => {
    const mine = new Set((await Promise.all([60001, 60002, 60003, 60004, 60005].map((id) => apiFetch(page, "GET", `/test-attempts/${id}`)))).map((r, i) => (r.status === 200 ? 60001 + i : null)).filter(Boolean));
    let other = 60006;
    while (mine.has(other)) other++;
    const o = await apiFetch(page, "GET", `/test-attempts/${other}`);
    assert(o.status === 403, `attempt ${other}: ${o.status}`);
    await page.goto(`${BASE}/student/tests/8105/attempt/${other}`);
    await vis(page.getByTestId("test-no-access"));
    await page.goto(`${BASE}/student/tests/99999`);
    await vis(page.getByTestId("test-not-found"));
    await page.goto(`${BASE}/student/tests/99999/results`);
    await vis(page.getByTestId("test-not-found"));
    await page.goto(`${BASE}/trainer/batches/101/tests`);
    await page.waitForURL(/\/403$/);
    const tr = await apiFetch(page, "GET", "/batches/101/tests");
    assert(tr.status === 403, `trainer API ${tr.status}`);
    await setLS(page, "mockFail", "tests-list");
    await page.goto(`${BASE}/student/tests`);
    await vis(page.getByText("Couldn't load your tests"), 15000);
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByTestId("student-test"), 10000);
    const quick = (await apiFetch(page, "GET", "/student/tests")).json.data.find((t) => t.title === "Quick check");
    await setLS(page, "mockFail", "test-start");
    await page.goto(`${BASE}/student/tests/${quick.id}`);
    await page.getByTestId("start-test").click();
    const r = page.getByTestId("start-refusal");
    await vis(r, 15000);
    assert(/Couldn't start the test/.test(await r.innerText()), await r.innerText());
    await setLS(page, "mockFail", null);
    await r.getByRole("button", { name: "Retry" }).click();
    await page.waitForURL(/\/attempt\/\d+$/);
    await vis(page.getByTestId("question-text"));
    await page.getByTestId("open-submit").click();
    await dialog(page).getByRole("button", { name: "Submit", exact: true }).click();
    await page.waitForURL(/\/results$/);
    return `other student's attempt ${other} → 403, 'no access'; unknown test → 'Test not found' (start + results); /trainer/... → /403 (API 403); tests-list 500 → error + Retry; start 500 → 'Couldn't start the test' + Retry → runner`;
  });
  await ctx.close();
}

// =================================================================================================
// TIMER — warnings at 5 and 1 minute, auto-submit and lock at zero; late submit rejected (mock 15 s grace)
async function timer(width, height, quickMinutes) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await ctx.addInitScript((m) => localStorage.setItem("mockQuickTestMinutes", String(m)), quickMinutes);
  await loginStudent(page);
  await check(`ELAM-194: timer warnings and auto-submit at zero (${quickMinutes}-minute test)${sfx}`, "", async () => {
    const quick = (await apiFetch(page, "GET", "/student/tests")).json.data.find((t) => t.title === "Quick check");
    await page.goto(`${BASE}/student/tests/${quick.id}`);
    await page.getByTestId("start-test").click();
    await page.waitForURL(/\/attempt\/\d+$/);
    await vis(page.getByTestId("timer"));
    const t0 = await page.getByTestId("timer").innerText();
    const expectStart = `0${quickMinutes - 1}:5`;
    assert(t0.startsWith(expectStart) || t0 === `0${quickMinutes}:00`, `timer starts at ${t0}`);
    if (quickMinutes > 1) await vis(toast(page, "5 minutes left"), 5000);
    await page.getByTestId("option-A").click();
    await vis(toast(page, "1 minute left"), quickMinutes * 60_000);
    assert(quickMinutes > 1 || (await toast(page, "5 minutes left").count()) === 0, "5-minute warning on a 1-minute test");
    const tm = await page.getByTestId("timer").innerText();
    assert(/^00:[0-5]\d$/.test(tm) || tm === "01:00", `timer at warning ${tm}`);
    await shot(page, "timer-1min");
    const posts = track(page, "POST", /^\/api\/test-attempts\/\d+\/submit$/);
    await page.waitForURL(/\/results$/, { timeout: 90_000 });
    await vis(toast(page, "Time is up"));
    posts.stop();
    assert(posts.count === 1, `${posts.count} submits`);
    await vis(page.getByTestId("latest-score"));
    await shot(page, "timer-auto-submitted");
    return `starts ${t0}; ${quickMinutes > 1 ? '"5 minutes left" at once, ' : "no 5-minute warning, "}"1 minute left" at ${tm}; at 00:00 → 1 submit, locked, results with "Time is up" toast`;
  });
  await ctx.close();
}

async function lateSubmit() {
  const { ctx, page } = await newPage(1280, 800);
  await ctx.addInitScript(() => localStorage.setItem("mockQuickTestMinutes", "1"));
  await loginStudent(page);
  await check(`ELAM-194: late submit rejected — ATTEMPT_TIME_EXPIRED, graded once from the last autosave`, "", async () => {
    const quick = (await apiFetch(page, "GET", "/student/tests")).json.data.find((t) => t.title === "Quick check");
    const st = await apiFetch(page, "POST", `/tests/${quick.id}/start`);
    assert(st.status === 201 || st.status === 200, `start ${st.status}`);
    const a = st.json.data;
    for (const k of ["attempt_id", "attempt_number", "started_at", "duration_minutes", "server_time", "questions"]) assert(k in a, `start response missing ${k}`);
    assert(a.duration_minutes === 1, `duration ${a.duration_minutes}`);
    // Answer key from the trainer side (test-only), to prove grading used the autosaved answers and not the late ones.
    const bank = await page.evaluate(async () => (await (await fetch("http://localhost:4000/api/batches/101/questions", { headers: { Authorization: "Bearer mock-token-2" } })).json()).data);
    const key = Object.fromEntries(bank.map((q) => [String(q.id), q.correct_option]));
    const saved = a.questions.map((q) => ({ question_id: q.id, selected_option: key[String(q.id)] })).slice(0, 2); // 2 right, 2 blank
    const sv = await apiFetch(page, "PATCH", `/test-attempts/${a.attempt_id}/autosave`, { answers: saved });
    assert(sv.status === 200, `autosave ${sv.status}`);
    await sleep(60_000 + 15_000 + 3_000);
    const late = await apiFetch(page, "POST", `/test-attempts/${a.attempt_id}/submit`, { answers: a.questions.map((q) => ({ question_id: q.id, selected_option: key[String(q.id)] })) });
    assert(late.status === 409 && late.json.error_code === "ATTEMPT_TIME_EXPIRED", JSON.stringify(late.json));
    const again = await apiFetch(page, "POST", `/test-attempts/${a.attempt_id}/submit`, { answers: [] });
    assert(again.status === 409 && again.json.error_code === "ATTEMPT_TIME_EXPIRED", "second late submit");
    const res = (await apiFetch(page, "GET", `/student/tests/${quick.id}/results`)).json.data;
    assert(res.attempts.length === 1 && res.attempts[0].status === "AUTO_SUBMITTED", JSON.stringify(res.attempts));
    assert(res.attempts[0].total === a.questions.length && res.attempts[0].correct === 2, `graded ${res.attempts[0].correct}/${res.attempts[0].total}, expected 2 from the autosave (the late submit had all ${a.questions.length} right)`);
    await page.goto(`${BASE}/student/tests/${quick.id}/results`);
    await vis(page.getByTestId("attempt-row"));
    await vis(page.getByText("Submitted when time ran out"));
    await page.goto(`${BASE}/student/tests/${quick.id}/attempt/${a.attempt_id}`);
    await page.waitForURL(/\/results$/);
    return `1-min attempt, autosave 2 correct answers, late submit with all correct, submit at +78 s → 409 ATTEMPT_TIME_EXPIRED (twice; graded once: ${res.attempts[0].correct}/${res.attempts[0].total}, ${pctText(res.attempts[0].score_pct)}, from the autosave); results "Submitted when time ran out"; attempt URL → results`;
  });
  await ctx.close();
}

// =================================================================================================
// Forced states (service worker blocked, Playwright answers the API)
async function forced(width, height) {
  const sfx = ` @${width}`;
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
  const mk = async (user) => {
    const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
    await ctx.addInitScript((u) => { localStorage.setItem("edunet.token", `mock-token-${u.id}`); localStorage.setItem("edunet.user", JSON.stringify(u)); }, user);
    const H = {};
    const calls = [];
    await ctx.route("http://localhost:4000/api/**", async (route) => {
      const req = route.request();
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const key = `${req.method()} ${new URL(req.url()).pathname.replace(/^\/api/, "")}`;
      calls.push(key);
      const res = H[key] ? H[key](req) : { status: 404, body: { success: false, error_code: "NOT_FOUND", message: "Not found." } };
      await route.fulfill({ status: res.status ?? 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(res.body) });
    });
    const page = await ctx.newPage();
    watchConsole(page, [/Mock API failed to start/]);
    curPage = page;
    return { ctx, page, H, calls };
  };
  const ok = (data, status = 200) => ({ status, body: { success: true, data } });
  const err = (status, code, message, details) => ({ status, body: { success: false, error_code: code, message, ...(details ? { details } : {}) } });
  const iso = (ms) => new Date(ms).toISOString();
  const batch = { id: 1, batch_code: "F-001", program_name: "Skills4Future — Foundation Course", institution_name: "Test College", course_title: "Forced course", start_date: "2026-09-01", end_date: "2027-03-31", status: "ACTIVE" };
  const studentTest = (over = {}) => ({ id: 1, title: "Forced test", batch: { id: 1, batch_code: "F-001", program_name: batch.program_name, course_title: batch.course_title }, opens_at: iso(Date.now() - 3600_000), closes_at: iso(Date.now() + 86400_000), duration_minutes: 30, question_count: 2, test_status: "OPEN", attempt_status: null, attempts_used: 0, max_attempts: 2, best_score_pct: null, passed: null, pass_pct: 40, can_retake: false, ...over });

  {
    const { ctx, page, H } = await mk({ id: 3, full_name: "Priya Student", email: "student@edunet.org", role: "STUDENT", is_first_login: false });
    H["GET /student/tests/1"] = () => ok(studentTest());
    let startRes = null;
    H["POST /tests/1/start"] = () => startRes;
    await check(`ELAM-194: every start refusal code explained in plain words${sfx}`, "", async () => {
      const cases = [
        [err(409, "TEST_NOT_OPEN", "x", { opens_at: "2027-01-05T04:30:00Z" }), /This test hasn't opened yet[\s\S]*It opens on/],
        [err(409, "TEST_CLOSED", "x"), /This test has closed[\s\S]*can't be started any more/],
        [err(409, "NO_ATTEMPTS_LEFT", "x", { attempts_used: 2, max_attempts: 2 }), /No attempts left[\s\S]*You've used all 2 attempts/],
        [err(409, "TEST_ALREADY_PASSED", "x"), /You've already passed this test/],
        [err(403, "ATTENDANCE_BELOW_REQUIREMENT", "x", { attendance_pct: 60, min_attendance_pct: 75 }), /Your attendance is 60% and this program needs at least 75%/],
        [err(409, "ATTEMPT_IN_PROGRESS", "x", { attempt_id: 77 }), /You already have this test open/],
        [err(500, "INTERNAL_ERROR", "x"), /Couldn't start the test/],
      ];
      const seenCodes = [];
      for (const [res, re] of cases) {
        startRes = res;
        await page.goto(`${BASE}/student/tests/1`);
        await page.getByTestId("start-test").click();
        const r = page.getByTestId("start-refusal");
        await vis(r, 15000);
        const t = await r.innerText();
        assert(re.test(t), `${res.body.error_code}: ${t}`);
        if (res.body.error_code === "ATTEMPT_IN_PROGRESS") {
          assert((await r.getByRole("link", { name: "Resume test" }).getAttribute("href")) === "/student/tests/1/attempt/77", "resume link");
          await shot(page, "forced-in-progress");
        }
        if (res.status === 500) await vis(r.getByRole("button", { name: "Retry" }));
        assert(/\/student\/tests\/1$/.test(page.url()), "navigated away on refusal");
        seenCodes.push(res.body.error_code);
      }
      return `${seenCodes.join(", ")} → plain-language message; in progress → Resume link to /attempt/77; 500 → Retry`;
    });

    // Runner with a skewed clock, deadline_at, late submit message
    const SKEW = 3600_000; // server clock one hour ahead of the browser
    let attempt;
    const makeAttempt = (over) => { const now = Date.now() + SKEW; attempt = { attempt_id: 5, test_id: 1, test_title: "Forced test", attempt_number: 1, started_at: iso(now - 60_000), duration_minutes: 10, server_time: iso(now), status: "IN_PROGRESS", questions: [{ id: 11, text: "First?", options: { A: "a", B: "b", C: "c", D: "d" } }, { id: 12, text: "Second?", options: { A: "a", B: "b", C: "c", D: "d" } }], saved_answers: [{ question_id: 11, selected_option: "C" }], ...over(now) }; };
    H["GET /test-attempts/5"] = () => ok({ ...attempt, server_time: iso(Date.now() + SKEW) });
    H["PATCH /test-attempts/5/autosave"] = () => ok({ saved_at: iso(Date.now()), answered: 1 });
    H["GET /student/tests/1/results"] = () => ok({ test: { id: 1, title: "Forced test", batch_code: "F-001" }, best_score_pct: 50, passed: true, pass_pct: 40, best_attempt_number: 1, attempts: [{ attempt_number: 1, score_pct: 50, correct: 1, total: 2, status: "AUTO_SUBMITTED", submitted_at: iso(Date.now()) }], attempts_used: 1, max_attempts: 2, can_retake: false, retake_reason: "You've passed this test, so no retake is needed.", test_status: "OPEN", attempt_status: "SUBMITTED" });
    const sec = (t) => { const [m, s] = t.split(":").map(Number); return m * 60 + s; };
    await check(`ELAM-194: countdown corrected by server_time; started_at + duration when deadline_at is missing; deadline_at wins${sfx}`, "", async () => {
      makeAttempt(() => ({}));
      await page.goto(`${BASE}/student/tests/1/attempt/5`);
      await vis(page.getByTestId("timer"));
      const a = await page.getByTestId("timer").innerText();
      assert(Math.abs(sec(a) - 540) <= 3, `no deadline_at: ${a} (expected ~09:00)`);
      assert((await page.getByTestId("answered-count").innerText()) === "1 of 2 answered", "saved answers restored");
      assert((await page.getByTestId("question-position").innerText()) === "Question 2 of 2", "opens at first unanswered");
      makeAttempt((now) => ({ deadline_at: iso(now + 3 * 60_000) }));
      await page.goto(`${BASE}/student/tests/1/attempt/5`);
      await vis(page.getByTestId("timer"));
      const b = await page.getByTestId("timer").innerText();
      assert(Math.abs(sec(b) - 180) <= 3, `deadline_at: ${b} (expected ~03:00)`);
      await vis(toast(page, "5 minutes left"));
      return `server clock +1 h: started 1 min ago, 10 min → ${a}; deadline_at in 3 min → ${b} (+ 5-minute warning); saved answer restored, opens on first unanswered`;
    });
    await check(`ELAM-194: late submit → "Time is up — your last saved answers were submitted" → results${sfx}`, "", async () => {
      H["POST /test-attempts/5/submit"] = () => err(409, "ATTEMPT_TIME_EXPIRED", "Time is up.");
      await noToasts(page);
      await page.getByTestId("open-submit").click();
      const sumTxt = await dialog(page).getByTestId("submit-summary").innerText();
      assert(sumTxt === "You've answered 1 of 2 questions. 1 is still unanswered.", sumTxt);
      await dialog(page).getByRole("button", { name: "Submit", exact: true }).click();
      await page.waitForURL(/\/student\/tests\/1\/results$/);
      await vis(toast(page, "Time is up — your last saved answers were submitted"));
      await vis(page.getByText("Submitted when time ran out"));
      return "confirm 'You've answered 1 of 2 questions. 1 is still unanswered.'; 409 ATTEMPT_TIME_EXPIRED → toast 'Time is up — your last saved answers were submitted' → results (Submitted when time ran out)";
    });
    await check(`ELAM-194: submit fails (500) → answers kept, can try again${sfx}`, "", async () => {
      makeAttempt(() => ({}));
      H["POST /test-attempts/5/submit"] = () => err(500, "INTERNAL_ERROR", "Boom");
      await page.goto(`${BASE}/student/tests/1/attempt/5`);
      await vis(page.getByTestId("question-text"));
      await noToasts(page);
      await page.getByTestId("open-submit").click();
      await dialog(page).getByRole("button", { name: "Submit", exact: true }).click();
      await vis(toast(page, "Couldn't submit your test"), 15000);
      assert(/\/attempt\/5$/.test(page.url()), "left the runner");
      assert((await page.getByTestId("answered-count").innerText()) === "1 of 2 answered", "answers lost");
      H["POST /test-attempts/5/submit"] = () => ok({ attempt_id: 5, status: "SUBMITTED", submitted_at: iso(Date.now()) });
      await page.getByTestId("open-submit").click();
      await dialog(page).getByRole("button", { name: "Submit", exact: true }).click();
      await page.waitForURL(/\/results$/);
      return "500 → 'Couldn't submit your test' toast, stays on the runner with answers; second try → results";
    });
    await check(`ELAM-194/195: empty states — no tests, no attempts yet, results 403${sfx}`, "", async () => {
      H["GET /student/tests"] = () => ok([]);
      await page.goto(`${BASE}/student/tests`);
      await vis(page.getByText("No tests yet"));
      H["GET /student/tests/1/results"] = () => ok({ test: { id: 1, title: "Forced test" }, best_score_pct: null, passed: null, pass_pct: 40, attempts: [], attempts_used: 0, max_attempts: 2, can_retake: false });
      await page.goto(`${BASE}/student/tests/1/results`);
      await vis(page.getByText("You haven't taken this test yet"));
      H["GET /student/tests/2/results"] = () => err(403, "TEST_ACCESS_DENIED", "No access.");
      await page.goto(`${BASE}/student/tests/2/results`);
      await vis(page.getByTestId("test-no-access"));
      await noSideScroll(page);
      return "'No tests yet'; results with no attempts → 'You haven't taken this test yet'; 403 → no access";
    });
    await ctx.close();
  }
  {
    const { ctx, page, H } = await mk({ id: 2, full_name: "Ravi Trainer", email: "trainer@edunet.org", role: "TRAINER", is_first_login: false });
    H["GET /trainer/batches"] = () => ok([batch]);
    H["GET /batches/1/questions"] = () => ok([]);
    // CHANGED (ELAM-192 rework): the browser no longer works out a status. A test without one shows "—"
    // (was Draft / Scheduled / Open / Closed derived from is_published and the window). The bank warning is replaced
    // by "Add questions first" in the create dialog.
    const t = (id, title, status, o, c) => ({ id, title, question_count: 3, duration_minutes: 20, open_at: iso(Date.now() + o), close_at: iso(Date.now() + c), ...(status ? { status } : {}) });
    let list = [t(1, "No status", null, 86400_000, 2 * 86400_000), t(2, "Later one", "SCHEDULED", 86400_000, 2 * 86400_000), t(3, "Now one", "OPEN", -3600_000, 3600_000), t(4, "Past one", "CLOSED", -2 * 86400_000, -86400_000)];
    H["GET /batches/1/tests"] = () => ok(list);
    H["GET /trainer/tests/3/results"] = () => err(403, "TEST_ACCESS_DENIED", "No access.");
    H["GET /trainer/tests/4/results"] = () => ok({ test: { id: 4, title: "Past one", batch_id: 1, batch_code: "F-001" }, pass_pct: 40, students: [] });
    await check(`ELAM-192: status shown only as sent ("—" when missing); empty bank → "Add questions first"; empty list; results 403 / no students${sfx}`, "", async () => {
      await page.goto(`${BASE}/trainer/batches/1/tests`);
      await vis(page.getByTestId("test-row"));
      const b = await page.getByTestId("test-state").allInnerTexts();
      assert(b.join() === "—,Scheduled,Open,Closed", b.join());
      assert((await page.getByTestId("bank-size").innerText()) === "0 questions", "bank 0");
      await page.getByRole("button", { name: "Create test" }).first().click();
      await dialog(page).getByLabel("Title").fill("Empty bank");
      await dialog(page).getByRole("button", { name: "Next" }).click();
      await vis(dialog(page).getByText("Add questions first"));
      assert((await dialog(page).getByRole("link", { name: "Go to the question bank" }).getAttribute("href")) === "/trainer/batches/1/questions", "bank link");
      assert(await dialog(page).getByRole("button", { name: "Next" }).isDisabled(), "Next enabled with an empty bank");
      await dialog(page).getByRole("button", { name: "Cancel" }).click();
      await gone(dialog(page));
      list = [];
      await page.goto(`${BASE}/trainer/batches/1/tests`);
      await vis(page.getByText("No tests yet — create the first one"));
      await page.goto(`${BASE}/trainer/tests/3/results`);
      await vis(page.getByTestId("test-no-access"));
      await page.goto(`${BASE}/trainer/tests/4/results`);
      await vis(page.getByText("No students in this batch yet"));
      await noSideScroll(page);
      return "statuses as sent: —, Scheduled, Open, Closed; bank 0 → 'Add questions first' + link, Next disabled; empty list; results 403 → no access; no students → empty state";
    });
    await ctx.close();
  }
}

// =================================================================================================
const run = async (name, fn) => { if (!ONLY || ONLY === name) await fn(); };
await run("trainer", () => trainer(1280, 800));
await run("trainer", () => trainer(375, 812));
await run("student", () => student(1280, 800));
await run("student", () => student(375, 812));
await run("timer", () => Promise.all([timer(1280, 800, 2), lateSubmit()]));
await run("timer", () => timer(375, 812, 1));
await run("states", () => forced(1280, 800));
await run("states", () => forced(375, 812));
await browser.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed`);
console.log(consoleProblems.length ? `Console problems:\n${consoleProblems.join("\n")}` : "No console errors");
writeFileSync(new URL(`./output/assessments-results${ONLY ? "-" + ONLY : ""}.json`, import.meta.url), JSON.stringify({ results, consoleProblems }, null, 2));
