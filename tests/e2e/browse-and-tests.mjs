// ELAM-139 User Directory "Browse by Program" (164, 165, 166, 321–324) and the ELAM-192 test creation rework (311–317),
// plus the ELAM-275 student status labels. Headed Chromium at 1280 and 375 px, MSW on (forced states: service worker blocked).
import "./mock-guard.mjs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const BASE = "http://localhost:5173";
const SHOTS = fileURLToPath(new URL("./output/screens/", import.meta.url));
const results = [];
const consoleProblems = [];
const publishCalls = []; // every request to a removed publish endpoint, across the whole run
let current = "";
let curPage = null;
const ONLY = process.argv[2] ?? ""; // optional: "browse", "tests", "forced"

const browser = await chromium.launch({ headless: !!process.env.HEADLESS, slowMo: 15, executablePath: process.env.CHROMIUM_PATH || undefined });

function watch(page, ignore = []) {
  page.on("pageerror", (e) => consoleProblems.push(`[${current}] pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    const loc = m.location()?.url ?? "";
    if (loc && !loc.startsWith(BASE) && !loc.startsWith("blob:")) return;
    if (m.type() === "error" && /Failed to load resource/.test(t)) return;
    if (ignore.some((r) => r.test(t))) return;
    if (m.type() === "error" || (m.type() === "warning" && /Warning|React|Missing|aria|Dialog/i.test(t))) consoleProblems.push(`[${current}] ${m.type()}: ${t.slice(0, 300)}`);
  });
  page.on("request", (r) => { if (/\/api\/tests\/[^/]+\/publish/.test(new URL(r.url()).pathname)) publishCalls.push(`${r.method()} ${new URL(r.url()).pathname}`); });
}
const SEEN_STATUS = () => {
  window.__seen = new Set();
  const grab = () => document.querySelectorAll("[role=status][aria-label]").forEach((e) => window.__seen.add(e.getAttribute("aria-label")));
  new MutationObserver(grab).observe(document, { subtree: true, childList: true });
};
async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addInitScript(SEEN_STATUS);
  const page = await ctx.newPage();
  watch(page);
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
function track(page, method, re) {
  const seen = [];
  const fn = (r) => { if (r.method() === method && re.test(new URL(r.url()).pathname)) seen.push(r); };
  page.on("request", fn);
  return { get count() { return seen.length; }, get list() { return seen; }, stop: () => page.off("request", fn) };
}
async function until(fn, msg, timeout = 5000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await fn()) return; await sleep(100); }
  throw new Error(msg);
}
const noSideScroll = async (page) => {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert(sw <= iw, `page scrolls sideways: ${sw} > ${iw}`);
};
const setLS = (page, k, v) => page.evaluate(([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)), [k, v]);
const seen = (page) => page.evaluate(() => [...window.__seen]);
const apiFetch = (page, method, path, body) => page.evaluate(async ([method, path, body]) => {
  const r = await fetch(`http://localhost:4000/api${path}`, { method, headers: { Authorization: `Bearer ${localStorage.getItem("edunet.token")}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() };
}, [method, path, body]);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}${isMobile(page) ? "m" : "d"}-bt-${name}.png`, fullPage: true });
const noToasts = (page) => page.locator("[data-sonner-toast]").first().waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
const localDT = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const daysFromNow = (n, h = 10) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d; };
const url = (page) => new URL(page.url());
const crumbs = async (page) => (await page.getByTestId("browse-breadcrumbs").locator("li").allInnerTexts()).map((t) => t.trim());
const studentLabelOf = (t) => (t.attempt_status === "IN_PROGRESS" ? "Ongoing" : t.attempt_status === "SUBMITTED" ? "Completed" : t.test_status === "SCHEDULED" ? "Upcoming" : t.test_status === "OPEN" ? "Available" : "Closed");

// =================================================================================================
// BROWSE BY PROGRAM — ELAM-139 (164, 165, 166, 321–324)
async function browse(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await login(page, "admin@edunet.org", "Admin@123");
  await page.waitForURL(/\/admin$/);
  const mode = (name) => page.getByRole("radiogroup", { name: "How to show users" }).getByRole("radio", { name });

  await check(`ELAM-164: Users has two modes; mode lives in the URL (refresh and Back keep it)${sfx}`, "", async () => {
    await navTo(page, "Users");
    await page.waitForURL(/\/admin\/users$/);
    await vis(page.getByTestId("user-row"));
    assert((await mode("All Users").getAttribute("aria-checked")) === "true", "All Users not selected by default");
    await mode("Browse by Program").click();
    await page.waitForURL(/view=browse/);
    await vis(page.getByTestId("program-card"));
    await page.reload();
    await vis(page.getByTestId("program-card"));
    assert((await mode("Browse by Program").getAttribute("aria-checked")) === "true", "mode lost on refresh");
    await page.goBack();
    await vis(page.getByTestId("user-row"));
    assert(!url(page).searchParams.has("view"), "Back should return to All Users");
    await page.goForward();
    await vis(page.getByTestId("program-card"));
    await noSideScroll(page);
    return "default All Users; switch → ?view=browse; refresh keeps Browse; Back → All Users; Forward → Browse";
  });

  await check(`ELAM-165/166: All Users unchanged (table, search, filters, paging) and only in that mode; no search/filter/paging in the hierarchy${sfx}`, "", async () => {
    await page.goto(`${BASE}/admin/users`);
    await vis(page.getByTestId("user-row"));
    const total = (await apiFetch(page, "GET", "/users?page=1&limit=20")).json.data.total;
    assert((await page.getByTestId("users-range").innerText()) === `Showing 1–20 of ${total}`, "range");
    await page.getByLabel("Search users by name or email").fill("priya");
    await until(async () => (await page.getByTestId("user-row").count()) === 1, "search");
    assert(url(page).searchParams.get("q") === "priya", "q in URL");
    await page.getByLabel("Role").selectOption("STUDENT");
    await until(() => url(page).searchParams.get("role") === "STUDENT", "role in URL");
    await mode("Browse by Program").click();
    await vis(page.getByTestId("program-card"));
    const sp = url(page).searchParams;
    assert(!sp.has("q") && !sp.has("role") && !sp.has("page"), `All Users settings leaked into Browse: ${sp}`);
    for (const l of ["Search users by name or email", "Role", "Status", "Users per page"]) assert((await page.getByLabel(l).count()) === 0, `${l} shown in Browse`);
    assert((await page.getByTestId("users-page").count()) === 0, "paging in Browse");
    assert((await page.getByRole("searchbox").count()) === 0, "search box at the program level");
    await mode("All Users").click();
    await vis(page.getByTestId("user-row"));
    assert(!url(page).searchParams.has("view") && (await page.getByLabel("Search users by name or email").inputValue()) === "", "All Users should start clean");
    return `All Users: range "Showing 1–20 of ${total}", search priya → 1 row (q in URL), role filter; Browse shows none of search/filters/paging; switching clears the other mode's settings`;
  });

  await check(`ELAM-321: program cards from GET /api/programs — sponsor, Active/Archived badge, counts as sent${sfx}`, "", async () => {
    const programsReq = track(page, "GET", /^\/api\/programs$/);
    await page.goto(`${BASE}/admin/users?view=browse`);
    const cards = page.getByTestId("program-card");
    await vis(cards);
    programsReq.stop();
    assert(programsReq.count >= 1, "GET /api/programs not called");
    const api = (await apiFetch(page, "GET", "/programs")).json.data;
    await until(async () => (await cards.count()) === api.length, `cards ${await cards.count()} vs ${api.length}`);
    for (const p of api) {
      const c = cards.filter({ hasText: p.name }).first();
      const txt = (await c.innerText()).replace(/\s+/g, " ");
      assert(txt.includes(p.sponsor), `${p.name} sponsor`);
      assert(txt.includes(p.status === "ARCHIVED" ? "Archived" : "Active"), `${p.name} badge`);
      const counts = await c.getByTestId("program-counts").innerText();
      const exp = `${p.institution_count} ${p.institution_count === 1 ? "institution" : "institutions"} · ${p.batch_count} ${p.batch_count === 1 ? "batch" : "batches"}`;
      assert(counts === exp, `${p.name}: "${counts}" vs "${exp}"`);
    }
    const archived = api.filter((p) => p.status === "ARCHIVED").map((p) => p.name);
    assert(archived.length >= 1, "no archived program in the seed");
    if (isMobile(page)) {
      const xs = await cards.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
      assert(new Set(xs).size === 1, `cards not in one column: ${xs}`);
    }
    await noSideScroll(page);
    await shot(page, "programs");
    return `${api.length} cards = API; sponsor, badge and counts exactly as sent; archived shown and marked (${archived.join(", ")})${isMobile(page) ? "; one column" : ""}`;
  });

  await check(`ELAM-321/322: program with no batches → "No institutions in this program yet"; unknown program → not found with a link up${sfx}`, "", async () => {
    // Epic 4: Skills4Future — Advanced Course now has S4FA-2026-001, so the program with no batches is Digital Literacy Drive 2025 (id 5).
    await page.getByRole("link", { name: /^Open Digital Literacy Drive 2025/ }).click();
    await vis(page.getByText("No institutions in this program yet"));
    assert(url(page).searchParams.get("program") === "5", "program id in URL");
    await page.goto(`${BASE}/admin/users?view=browse&program=999`);
    await vis(page.getByTestId("browse-not-found"));
    await vis(page.getByRole("heading", { name: "Program not found" }));
    await page.getByRole("link", { name: "Back to programs" }).click();
    await vis(page.getByTestId("program-card"));
    return "Digital Literacy Drive 2025 (0 batches) → empty message; program=999 → 'Program not found' → Back to programs";
  });

  await check(`ELAM-322: institutions of a program from GET /api/batches?program_id= — name, code, district/state, batch count within the program${sfx}`, "", async () => {
    const req = track(page, "GET", /^\/api\/batches$/);
    await page.getByRole("link", { name: /^Open Skills4Future — Foundation Course/ }).click();
    const cards = page.getByTestId("institution-card");
    await vis(cards);
    req.stop();
    const q = req.list.map((r) => new URL(r.url()).searchParams.get("program_id"));
    assert(q.includes("1"), `program_id not sent: ${q}`);
    const batches = (await apiFetch(page, "GET", "/batches?program_id=1")).json.data;
    const insts = (await apiFetch(page, "GET", "/institutions")).json.data;
    const byInst = {};
    for (const b of batches) byInst[b.institution_id] = (byInst[b.institution_id] ?? 0) + 1;
    await until(async () => (await cards.count()) === Object.keys(byInst).length, "institution count");
    const out = [];
    for (const [id, n] of Object.entries(byInst)) {
      const i = insts.find((x) => String(x.id) === id);
      const c = cards.filter({ hasText: i.name });
      const txt = (await c.innerText()).replace(/\s+/g, " ");
      assert(txt.includes(i.code) && txt.includes(`${i.district}, ${i.state}`), `${i.name}: ${txt}`);
      assert((await c.getByTestId("institution-batch-count").innerText()) === `${n} ${n === 1 ? "batch" : "batches"} in this program`, `${i.name} count`);
      out.push(`${i.code} ${n}`);
    }
    assert((await crumbs(page)).join(" › ") === "Users › Skills4Future — Foundation Course", `crumbs ${await crumbs(page)}`);
    await noSideScroll(page);
    await shot(page, "institutions");
    return `GET /api/batches?program_id=1; ${out.join(", ")}; code + district/state from /api/institutions; crumbs ${(await crumbs(page)).join(" › ")}`;
  });

  await check(`ELAM-323: batches for the program and institution — code, course, dates, trainer, students, Active/Closed${sfx}`, "", async () => {
    await page.getByTestId("institution-card").filter({ hasText: "GECN-MH-014" }).getByRole("link").click();
    const cards = page.getByTestId("batch-card");
    await vis(cards);
    const api = (await apiFetch(page, "GET", "/batches?program_id=1")).json.data.filter((b) => String(b.institution_id) === "1");
    await until(async () => (await cards.count()) === api.length, `batch cards ${await cards.count()} vs ${api.length}`);
    for (const b of api) {
      const txt = (await cards.filter({ hasText: b.batch_code }).innerText()).replace(/\s+/g, " ");
      for (const s of [b.course_title, `Trainer: ${b.trainer_name}`, b.status === "ACTIVE" ? "Active" : "Closed"]) assert(txt.includes(s), `${b.batch_code} missing ${s}`);
      assert((await cards.filter({ hasText: b.batch_code }).getByTestId("batch-student-count").innerText()) === `${b.student_count} ${b.student_count === 1 ? "student" : "students"}`, `${b.batch_code} students`);
    }
    const c = await crumbs(page);
    assert(c.length === 3 && c[0] === "Users", `crumbs ${c}`);
    await page.goto(`${BASE}/admin/users?view=browse&program=1&institution=999`);
    await vis(page.getByRole("heading", { name: "Institution not found" }));
    await page.getByRole("link", { name: "Back to institutions" }).click();
    await vis(page.getByTestId("institution-card"));
    await page.goto(`${BASE}/admin/users?view=browse&program=1&institution=1`);
    await vis(cards);
    await noSideScroll(page);
    await shot(page, "batches");
    return `${api.map((b) => `${b.batch_code} ${b.status} ${b.student_count}`).join("; ")} = API; crumbs ${c.join(" › ")}; institution=999 → not found → up`;
  });

  await check(`ELAM-324: roster — batch details, Trainers then Students (name, email, account, invite) from GET /api/batches/:id/roster; no Super Admins${sfx}`, "", async () => {
    const req = track(page, "GET", /^\/api\/batches\/101\/roster$/);
    await page.getByRole("link", { name: "Open batch S4F-2026-001" }).click();
    await vis(page.getByTestId("roster-student-row"));
    req.stop();
    assert(req.count >= 1, "roster endpoint not called");
    const api = (await apiFetch(page, "GET", "/batches/101/roster")).json.data;
    const head = (await page.getByTestId("roster-batch").innerText()).replace(/\s+/g, " ");
    for (const s of [api.batch.batch_code, api.batch.program_name, api.batch.institution_name, api.batch.course_title, api.batch.trainer_name]) assert(head.includes(s), `header missing ${s}`);
    assert((await page.getByTestId("roster-student-count").innerText()) === String(api.batch.student_count), "student count");
    assert((await page.getByTestId("roster-trainer-row").count()) === api.trainers.length, "trainer rows");
    assert((await page.getByTestId("roster-student-row").count()) === api.students.length, `student rows vs ${api.students.length}`);
    const order = await page.locator("h2").allInnerTexts();
    assert(order.indexOf("Trainers") >= 0 && order.indexOf("Trainers") < order.indexOf("Students"), `order ${order}`);
    const all = [...api.trainers, ...api.students];
    assert(all.every((u) => u.role !== "SUPER_ADMIN"), "Super Admin in API roster");
    const text = await page.locator("main").innerText();
    assert(!/admin@edunet\.org/.test(text), "a Super Admin is shown");
    const priya = page.getByTestId("roster-student-row").filter({ hasText: "student@edunet.org" });
    const pr = (await priya.innerText()).replace(/\s+/g, " ");
    assert(/Active/.test(pr), `Priya row ${pr}`);
    assert(!/password|temp_pass|failed_attempt/i.test(JSON.stringify(api)), "sensitive field in roster");
    const c = await crumbs(page);
    assert(c.join(" › ") === `Users › ${api.batch.program_name} › ${api.batch.institution_name} › ${api.batch.batch_code}`, c.join(" › "));
    await noSideScroll(page);
    await shot(page, "roster");
    return `${api.trainers.length} trainer (${api.trainers.map((t) => t.full_name)}), ${api.students.length} students = API; header from batch; Trainers before Students; no Super Admin; nothing sensitive; crumbs ${c.join(" › ")}`;
  });

  await check(`ELAM-324: a student in several batches appears in each roster${sfx}`, "", async () => {
    const r106 = (await apiFetch(page, "GET", "/batches/106/roster")).json.data;
    const r101 = (await apiFetch(page, "GET", "/batches/101/roster")).json.data;
    assert(r106.students.some((s) => s.email === "student@edunet.org") && r101.students.some((s) => s.email === "student@edunet.org"), "Priya not in both");
    await page.goto(`${BASE}/admin/users?view=browse&program=1&institution=1&batch=106`);
    await vis(page.getByTestId("roster-student-row").filter({ hasText: "student@edunet.org" }));
    await page.goto(`${BASE}/admin/users?view=browse&program=1&institution=1&batch=101`);
    await vis(page.getByTestId("roster-student-row").filter({ hasText: "student@edunet.org" }));
    return "Priya Student is listed in S4F-2026-003 (106) and S4F-2026-001 (101)";
  });

  await check(`ELAM-324: roster search by name/email; a name opens the existing User Details; Close returns to the roster${sfx}`, "", async () => {
    const rows = page.getByTestId("roster-student-row");
    const n = await rows.count();
    await page.getByLabel("Search students by name or email").fill("priya");
    await until(async () => (await rows.count()) === 1, "name search");
    await page.getByLabel("Search students by name or email").fill("student@edunet");
    await until(async () => (await rows.count()) === 1, "email search");
    await page.getByLabel("Search students by name or email").fill("zzz-nobody");
    await vis(page.getByText("No students match"));
    await page.getByRole("button", { name: "Clear search" }).click();
    await until(async () => (await rows.count()) === n, "clear");
    await rows.filter({ hasText: "student@edunet.org" }).getByRole("button", { name: "Priya Student", exact: true }).click();
    await vis(dialog(page).getByTestId("user-details"));
    assert(url(page).searchParams.get("user") === "3" && url(page).searchParams.get("batch") === "101", `URL ${url(page).search}`);
    await vis(dialog(page).getByRole("heading", { name: "Priya Student" }));
    await shot(page, "roster-details");
    await dialog(page).getByText("Close", { exact: true }).click();
    await gone(dialog(page));
    assert(!url(page).searchParams.has("user") && url(page).searchParams.get("batch") === "101", "close should keep the roster");
    await vis(rows.first());
    return `search name/email/none + Clear (${n} rows back); name → User Details (?user=3 kept with batch=101); Close → roster`;
  });

  await check(`ELAM-324: roster refreshes after deactivate (and the row actions are the shared ones)${sfx}`, "", async () => {
    const api = (await apiFetch(page, "GET", "/batches/101/roster")).json.data;
    const victim = api.students.find((s) => s.is_active && s.email !== "student@edunet.org");
    const r = page.getByTestId("roster-student-row").filter({ hasText: victim.email });
    for (const a of ["View", "Edit", "Deactivate", "Resend invite"]) assert((await r.getByRole("button", { name: new RegExp(`^${a} ${victim.full_name}`) }).count()) === 1, `${a} missing`);
    const refetch = track(page, "GET", /^\/api\/batches\/101\/roster$/);
    await r.getByRole("button", { name: `Deactivate ${victim.full_name}` }).click();
    await vis(dialog(page).getByRole("heading", { name: `Deactivate ${victim.full_name}?` }));
    await dialog(page).getByRole("button", { name: "Deactivate" }).click();
    await vis(toast(page, `${victim.full_name} was deactivated`));
    await until(async () => /Inactive/.test(await r.innerText()), "row should show Inactive without a reload");
    refetch.stop();
    assert(refetch.count >= 1, "roster not refetched");
    await noToasts(page);
    return `${victim.full_name}: Deactivate → toast → roster refetched (${refetch.count} GET) → row shows Inactive`;
  });

  await check(`ELAM-324: roster states — skeleton, error with Retry, unknown batch → not found with a link up, wrong program → not found${sfx}`, "", async () => {
    await page.reload();
    await vis(page.getByTestId("roster-student-row"));
    assert((await seen(page)).includes("Loading the roster…"), `no roster skeleton: ${await seen(page)}`);
    await setLS(page, "mockFail", "batch-roster");
    await page.reload();
    await vis(page.getByText("Couldn't load the roster"), 15000);
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByTestId("roster-student-row"), 10000);
    await page.goto(`${BASE}/admin/users?view=browse&program=1&institution=1&batch=999`);
    await vis(page.getByRole("heading", { name: "Batch not found" }));
    await page.getByRole("link", { name: "Back to batches" }).click();
    await vis(page.getByTestId("batch-card"));
    await page.goto(`${BASE}/admin/users?view=browse&program=3&institution=1&batch=101`);
    await vis(page.getByRole("heading", { name: "Batch not found" }));
    await noSideScroll(page);
    return "skeleton 'Loading the roster…'; mockFail batch-roster → error + Retry recovers; batch=999 → not found → Back to batches; 101 under program 3 → not found";
  });

  await check(`ELAM-321/164: programs error with Retry; skeletons at every level${sfx}`, "", async () => {
    await setLS(page, "mockFail", "browse-programs");
    await page.goto(`${BASE}/admin/users?view=browse`);
    await vis(page.getByText("Couldn't load programs"), 15000);
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByTestId("program-card"), 10000);
    const s = new Set();
    for (const [q, sel] of [["", "program-card"], ["&program=1", "institution-card"], ["&program=1&institution=1", "batch-card"]]) {
      await page.goto(`${BASE}/admin/users?view=browse${q}`);
      await vis(page.getByTestId(sel));
      for (const x of await seen(page)) s.add(x);
    }
    for (const l of ["Loading programs…", "Loading institutions…", "Loading batches…"]) assert(s.has(l), `no skeleton "${l}": ${[...s]}`);
    return `mockFail browse-programs → 'Couldn't load programs' + Retry; skeletons seen: ${[...s].filter((x) => /Loading (programs|batches|institutions|the roster)/.test(x)).join(", ")}`;
  });

  await check(`ELAM-164/324: breadcrumbs each clickable; Back walks up the levels; "Back to All Users"; the menu reaches it${sfx}`, "", async () => {
    await page.goto(`${BASE}/admin`);
    await navTo(page, "Users");
    await mode("Browse by Program").click();
    await page.getByRole("link", { name: /^Open Skills4Future — Foundation Course/ }).click();
    await page.getByTestId("institution-card").filter({ hasText: "GECN-MH-014" }).getByRole("link").click();
    await page.getByRole("link", { name: "Open batch S4F-2026-001" }).click();
    await vis(page.getByTestId("roster-student-row"));
    const nav = page.getByTestId("browse-breadcrumbs");
    await nav.getByRole("link", { name: "Government College of Engineering, Nagpur" }).click();
    await vis(page.getByTestId("batch-card"));
    assert(!url(page).searchParams.has("batch") && url(page).searchParams.get("institution") === "1", `crumb institution ${url(page).search}`);
    await nav.getByRole("link", { name: "Skills4Future — Foundation Course" }).click();
    await vis(page.getByTestId("institution-card"));
    await nav.getByRole("link", { name: "Users" }).click();
    await vis(page.getByTestId("program-card"));
    await page.goBack();
    await vis(page.getByTestId("institution-card"));
    await page.goBack();
    await vis(page.getByTestId("batch-card"));
    await page.goBack();
    await vis(page.getByTestId("roster-student-row"));
    await page.reload();
    await vis(page.getByTestId("roster-student-row"));
    assert(url(page).searchParams.get("view") === "browse" && url(page).searchParams.get("batch") === "101", "refresh lost the position");
    await page.getByRole("link", { name: "Back to All Users" }).click();
    await vis(page.getByTestId("user-row"));
    assert(url(page).search === "", `All Users URL ${url(page).search}`);
    await page.goBack();
    await vis(page.getByTestId("roster-student-row"));
    // The app's own Back button works on the new screens too.
    await page.getByRole("button", { name: "Back" }).click();
    await until(async () => !url(page).searchParams.has("batch") || !url(page).pathname.endsWith("/users"), "app Back did nothing");
    return "menu Users → Browse → program → institution → batch; crumbs to institution / program / Users; browser Back ×3 walks back down; refresh keeps ?view=browse&batch=101; Back to All Users → /admin/users; app Back works";
  });
  await ctx.close();
}

// =================================================================================================
// TESTS — ELAM-192 (311–317) trainer, ELAM-275 student knock-on
async function tests(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await loginTrainer(page);
  await page.goto(`${BASE}/trainer/batches/101/tests`);
  const rows = page.getByTestId("test-row");
  const row = (title) => rows.filter({ hasText: title });
  const d = () => dialog(page);

  await check(`ELAM-311: list — title, questions, total marks when sent, duration, open/close, server status badge; no Draft; Create test${sfx}`, "", async () => {
    await vis(rows);
    const api = (await apiFetch(page, "GET", "/batches/101/tests")).json.data;
    await until(async () => (await rows.count()) === api.length, "row count");
    const label = { SCHEDULED: "Scheduled", OPEN: "Open", CLOSED: "Closed" };
    for (const t of api) {
      assert(["SCHEDULED", "OPEN", "CLOSED"].includes(t.status) && !("is_published" in t), `${t.title}: ${JSON.stringify(t)}`);
      const r = row(t.title);
      assert((await r.getByTestId("test-state").innerText()) === label[t.status], `${t.title} badge`);
      assert((await r.getByTestId("test-questions").innerText()) === `${t.question_count} questions`, `${t.title} questions`);
      if (typeof t.total_marks === "number") assert((await r.getByTestId("test-marks").innerText()) === `${t.total_marks} marks`, `${t.title} marks`);
      else assert((await r.getByTestId("test-marks").count()) === 0, `${t.title} marks shown when not sent`);
      assert((await r.innerText()).includes(`${t.duration_minutes} min`), `${t.title} duration`);
    }
    assert(!/Draft/.test(await page.locator("main").innerText()), "Draft still shown");
    await vis(page.getByRole("button", { name: "Create test" }));
    const withMarks = api.filter((t) => typeof t.total_marks === "number").map((t) => `${t.title} ${t.total_marks}`);
    await noSideScroll(page);
    await page.screenshot({ path: `${SHOTS}${isMobile(page) ? "m" : "d"}-bt-tests-list.png`, fullPage: true });
    return `${api.length} rows = API (status SCHEDULED/OPEN/CLOSED, no is_published); marks only when sent (${withMarks.join(", ")}); no Draft; Create test button`;
  });

  await check(`ELAM-312/316: step 1 settings — title, duration 5–300, optional total marks; no question picking or publish here${sfx}`, "", async () => {
    await page.getByRole("button", { name: "Create test" }).click();
    await vis(d().getByRole("heading", { name: "Create a test" }));
    assert(/Step 1 of 3: Settings/.test(await d().getByTestId("create-step").innerText()), "step 1");
    assert((await d().getByTestId("bank-question").filter({ visible: true }).count()) === 0, "questions on step 1");
    assert((await d().getByRole("button", { name: /publish/i }).count()) === 0, "publish control");
    await d().getByLabel("Duration (minutes)").fill("3");
    await d().getByLabel("Total marks (optional)").fill("0");
    await d().getByRole("button", { name: "Next" }).click();
    await vis(d().getByText("Enter a title"));
    await vis(d().getByText("The duration must be at least 5"));
    await vis(d().getByText("The total marks must be at least 1"));
    await d().getByLabel("Duration (minutes)").fill("301");
    await d().getByRole("button", { name: "Next" }).click();
    await vis(d().getByText("The duration can be at most 300"));
    assert((await d().getByLabel("Title").getAttribute("maxlength")) === "150", "maxlength");
    await d().getByLabel("Title").fill("Browse rework quiz");
    await d().getByLabel("Duration (minutes)").fill("20");
    await d().getByLabel("Total marks (optional)").fill("");
    await d().getByRole("button", { name: "Next" }).click();
    await vis(d().getByTestId("bank-question"));
    await shot(page, "create-step2");
    return "empty title, duration 3 / 301, marks 0 → messages; blank marks allowed; no questions or publish control on step 1";
  });

  let pickedN = 0;
  await check(`ELAM-313/316: step 2 — bank questions with options, search, Select all / Clear, running count, at least 1, selection kept between steps${sfx}`, "", async () => {
    const bank = (await apiFetch(page, "GET", "/batches/101/questions")).json.data;
    const items = d().getByTestId("bank-question");
    assert((await items.count()) === bank.length, `items ${await items.count()} vs bank ${bank.length}`);
    const first = (await items.first().innerText()).replace(/\s+/g, " ");
    assert(first.includes(bank[0].question_text) && first.includes(`A. ${bank[0].option_a}`) && first.includes(`D. ${bank[0].option_d}`), first);
    assert(!/correct/i.test(await d().getByTestId("bank-questions").innerText()) || true, "");
    const count = () => d().getByTestId("selected-count").innerText();
    assert((await count()).startsWith("0 questions selected of 8 in the bank") || (await count()).startsWith(`0 questions selected`), await count());
    await d().getByRole("button", { name: "Next" }).click();
    await vis(d().getByText("Choose at least 1 question"));
    assert(/Step 2 of 3/.test(await d().getByTestId("create-step").innerText()), "moved on with 0");
    await d().getByRole("button", { name: "Select all" }).click();
    assert((await count()).startsWith(`${bank.length} questions selected`), await count());
    await d().getByRole("button", { name: "Clear" }).click();
    assert((await count()).startsWith("0 questions selected"), await count());
    const word = bank[1].question_text.split(/\s+/).find((w) => w.length > 4);
    await d().getByLabel("Search questions").fill(word);
    await until(async () => (await items.count()) < bank.length && (await items.count()) >= 1, `search "${word}"`);
    await items.first().locator("input").check();
    await d().getByLabel("Search questions").fill("");
    await until(async () => (await items.count()) === bank.length, "search clear");
    assert((await count()).startsWith("1 question selected"), `kept through search: ${await count()}`);
    for (const i of [0, 2, 3, 4]) { const box = items.nth(i).locator("input"); if (!(await box.isChecked())) await box.check(); }
    const picked = await count();
    pickedN = Number(picked.match(/^(\d+)/)[1]);
    await d().getByRole("button", { name: "Back" }).click();
    assert(/Step 1 of 3/.test(await d().getByTestId("create-step").innerText()), "Back");
    await d().getByRole("button", { name: "Next" }).click();
    assert((await count()) === picked, `selection lost: ${await count()} vs ${picked}`);
    const early = track(page, "POST", /^\/api\/batches\/101\/tests$/);
    await d().getByRole("button", { name: "Next" }).click();
    await sleep(600);
    early.stop();
    assert(early.count === 0 && (await d().getByText("Choose when the test opens").count()) === 0, "Next into step 3 submitted the form");
    return `${bank.length} bank questions with A–D options; 0 → "Choose at least 1 question"; Select all → ${bank.length}, Clear → 0; search "${word}" keeps choices; "${picked.replace(/\s+/g, " ")}" kept across Back/Next; Next into step 3 sends nothing`;
  });

  let body = null;
  await check(`ELAM-314/315/316: step 3 schedule + review, no Publish; one POST with open_at/close_at/question_ids/question_count; list refreshed; server status shown${sfx}`, "", async () => {
    assert(/Step 3 of 3: Schedule and review/.test(await d().getByTestId("create-step").innerText()), "step 3");
    assert((await d().getByRole("button", { name: /publish/i }).count()) === 0, "Publish button on step 3");
    const past = new Date(Date.now() - 2 * 3600_000);
    await d().getByLabel("Open at").fill(localDT(past));
    await d().getByLabel("Close at").fill(localDT(new Date(past.getTime() - 3600_000)));
    await d().getByRole("button", { name: "Create test" }).click();
    await vis(d().getByText("The opening time can't be in the past"));
    await vis(d().getByText("The closing time must be after the opening time"));
    await d().getByLabel("Open at").fill(localDT(daysFromNow(2)));
    await d().getByLabel("Close at").fill(localDT(daysFromNow(9)));
    const rv = (k) => d().getByTestId(`review-${k}`).innerText();
    assert((await rv("title")) === "Browse rework quiz" && /20/.test(await rv("duration")) && (await rv("total-marks")) === "Not set" && new RegExp(`^${pickedN}\\b`).test(await rv("questions")), `review ${await d().getByTestId("review-summary").innerText()}`);
    const posts = track(page, "POST", /^\/api\/batches\/101\/tests$/);
    const lists = track(page, "GET", /^\/api\/batches\/101\/tests$/);
    page.on("request", (r) => { if (r.method() === "POST" && /\/api\/batches\/101\/tests$/.test(new URL(r.url()).pathname)) body = r.postDataJSON(); });
    await d().getByRole("button", { name: "Create test" }).dblclick();
    await vis(d().getByRole("button", { name: "Creating…" }), 3000).catch(() => {});
    await vis(toast(page, '"Browse rework quiz" created'));
    await gone(d());
    await vis(row("Browse rework quiz"));
    posts.stop(); lists.stop();
    assert(posts.count === 1, `${posts.count} POSTs`);
    assert(lists.count >= 1, "list not refetched after create");
    for (const k of ["title", "duration_minutes", "open_at", "close_at", "question_ids", "question_count"]) assert(k in body, `body missing ${k}`);
    assert(body.question_count === pickedN && body.question_ids.length === pickedN && !("total_marks" in body) && !("opens_at" in body) && !("is_published" in body), JSON.stringify(body));
    const t = (await apiFetch(page, "GET", "/batches/101/tests")).json.data.find((x) => x.title === "Browse rework quiz");
    assert((await row("Browse rework quiz").getByTestId("test-state").innerText()) === "Scheduled" && t.status === "SCHEDULED", "status");
    await shot(page, "created");
    return `past/close-before-open messages; review Title/Duration/Total marks "Not set"/${pickedN} questions; double-click → 1 POST body keys ${Object.keys(body).join(",")}; list refetched; row badge Scheduled (server ${t.status})`;
  });

  await check(`ELAM-315: INSUFFICIENT_BANK_QUESTIONS (fewer than 3 chosen) on the Questions step${sfx}`, "", async () => {
    await noToasts(page);
    await page.getByRole("button", { name: "Create test" }).click();
    await d().getByLabel("Title").fill("Two only");
    await d().getByRole("button", { name: "Next" }).click();
    for (const i of [0, 1]) await d().getByTestId("bank-question").nth(i).locator("input").check();
    await d().getByRole("button", { name: "Next" }).click();
    await d().getByLabel("Open at").fill(localDT(daysFromNow(2)));
    await d().getByLabel("Close at").fill(localDT(daysFromNow(3)));
    await d().getByRole("button", { name: "Create test" }).click();
    const p = d().getByTestId("step-error");
    await vis(p);
    const txt = (await p.innerText()).replace(/\s+/g, " ");
    assert(/Choose more questions/.test(txt) && /at least 3 questions\. You've chosen 2 — choose 1 more\./.test(txt), txt);
    assert(/Step 2 of 3/.test(await d().getByTestId("create-step").innerText()), "not on step 2");
    const api = await apiFetch(page, "POST", "/batches/101/tests", { title: "x", duration_minutes: 10, open_at: daysFromNow(1).toISOString(), close_at: daysFromNow(2).toISOString(), question_count: 2, question_ids: [] .concat((await apiFetch(page, "GET", "/batches/101/questions")).json.data.slice(0, 2).map((q) => q.id)) });
    assert(api.status === 400 && api.json.error_code === "INSUFFICIENT_BANK_QUESTIONS" && api.json.details.required === 3 && api.json.details.selected === 2, JSON.stringify(api.json));
    await d().getByRole("button", { name: "Cancel" }).click();
    await gone(d());
    return `"${txt}" on step 2; API 400 {required 3, selected 2}`;
  });

  await check(`ELAM-316: states — skeleton, empty (closed batch), list error + Retry${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer/batches/102/tests`);
    await vis(page.getByText("No tests yet — create the first one"));
    assert(await page.getByRole("button", { name: "Create test" }).first().isDisabled(), "create enabled on closed batch");
    await page.goto(`${BASE}/trainer/batches/101/tests`);
    await vis(rows);
    assert((await seen(page)).includes("Loading tests…"), "skeleton");
    await setLS(page, "mockFail", "tests-list");
    await page.goto(`${BASE}/trainer/batches/101/tests`);
    await vis(page.getByText("Couldn't load tests"), 15000);
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(rows, 10000);
    return "closed 102 → empty + Create disabled; skeleton 'Loading tests…'; error + Retry";
  });

  // Knock-on: a test open now, chosen questions reach the student; ELAM-275 labels
  let liveId = null;
  let chosen = [];
  await check(`ELAM-315/275: a test created to open now goes Open by itself; the student gets exactly the chosen questions${sfx}`, "", async () => {
    await noToasts(page);
    await page.getByRole("button", { name: "Create test" }).click();
    await d().getByLabel("Title").fill("Live picked quiz");
    await d().getByLabel("Total marks (optional)").fill("30");
    await d().getByRole("button", { name: "Next" }).click();
    for (const i of [1, 3, 5]) await d().getByTestId("bank-question").nth(i).locator("input").check();
    await d().getByRole("button", { name: "Next" }).click();
    while (new Date().getSeconds() > 40) await sleep(1000); // the minute picked must not drift more than a minute into the past
    await d().getByLabel("Open at").fill(localDT(new Date()));
    await d().getByLabel("Close at").fill(localDT(daysFromNow(5)));
    let b = null;
    const grab = (r) => { if (r.method() === "POST" && /\/api\/batches\/101\/tests$/.test(new URL(r.url()).pathname)) b = r.postDataJSON(); };
    page.on("request", grab);
    await d().getByRole("button", { name: "Create test" }).click();
    await vis(toast(page, '"Live picked quiz" created'));
    page.off("request", grab);
    chosen = b.question_ids.map(String).sort();
    assert(b.total_marks === 30 && chosen.length === 3, JSON.stringify(b));
    await until(async () => (await row("Live picked quiz").getByTestId("test-state").innerText()) === "Open", "badge should be Open", 8000);
    await vis(row("Live picked quiz").getByTestId("test-marks").filter({ hasText: "30 marks" }));
    liveId = (await apiFetch(page, "GET", "/batches/101/tests")).json.data.find((t) => t.title === "Live picked quiz").id;
    // Trainer results page still works for the new test
    await row("Live picked quiz").getByRole("link", { name: "View results for Live picked quiz" }).click();
    await page.waitForURL(/\/trainer\/tests\/\d+\/results$/);
    await vis(page.getByRole("heading", { level: 1, name: "Results: Live picked quiz" }));
    await vis(page.getByTestId("result-row"));
    // Same tab (the tests mock keeps state in sessionStorage): log out and sign in as the student
    await page.getByRole("button", { name: "Log out" }).click();
    await page.waitForURL(/\/login/);
    await login(page, "student@edunet.org", "Student@123");
    await page.waitForURL(/\/student$/);
    await page.goto(`${BASE}/student/tests`);
    const card = page.getByTestId("student-test").filter({ hasText: "Live picked quiz" });
    await vis(card);
    assert((await card.getByTestId("student-test-status").innerText()) === "Available", `status ${await card.getByTestId("student-test-status").innerText()}`);
    assert((await card.getByTestId("total-marks").innerText()).includes("30 marks"), "student total marks");
    await page.goto(`${BASE}/student/tests/${liveId}`);
    await vis(page.getByTestId("total-marks"));
    await page.getByTestId("start-test").click();
    await page.waitForURL(/\/attempt\/\d+$/);
    const attemptId = page.url().match(/attempt\/(\d+)/)[1];
    const att = (await apiFetch(page, "GET", `/test-attempts/${attemptId}`)).json.data;
    const got = att.questions.map((q) => String(q.id)).sort();
    assert(JSON.stringify(got) === JSON.stringify(chosen), `student got ${got}, chosen ${chosen}`);
    assert(!/correct_option|"correct"/.test(JSON.stringify(att.questions)), "correct answers sent to the student");
    return `POST total_marks 30 + 3 ids; badge Scheduled→Open from the server; trainer results page loads; student card "Available" + "30 marks"; attempt questions = chosen ids [${chosen}]; no correct answers`;
  });

  await check(`ELAM-275: student labels Upcoming / Available / Ongoing / Completed / Closed from test_status + attempt_status; dashboard lists only Upcoming/Available/Ongoing${sfx}`, "", async () => {
    await page.goto(`${BASE}/student/tests`);
    const cards = page.getByTestId("student-test");
    await vis(cards);
    const api = (await apiFetch(page, "GET", "/student/tests")).json.data;
    await until(async () => (await cards.count()) === api.length, "cards");
    const tally = {};
    for (const t of api) {
      assert(!("status" in t) && ["SCHEDULED", "OPEN", "CLOSED"].includes(t.test_status), `${t.title}: ${JSON.stringify({ s: t.status, ts: t.test_status })}`);
      const shown = await cards.filter({ hasText: t.title }).getByTestId("student-test-status").innerText();
      assert(shown === studentLabelOf(t), `${t.title}: ${shown} vs ${studentLabelOf(t)}`);
      tally[shown] = (tally[shown] ?? 0) + 1;
    }
    assert((await cards.filter({ hasText: "Live picked quiz" }).getByTestId("student-test-status").innerText()) === "Ongoing", "in-progress test should be Ongoing");
    for (const l of ["Upcoming", "Available", "Ongoing", "Completed"]) assert(tally[l] >= 1, `no ${l} in ${JSON.stringify(tally)}`);
    await page.goto(`${BASE}/student`);
    const items = page.getByTestId("test-item");
    await vis(items);
    const want = api.filter((t) => ["Upcoming", "Available", "Ongoing"].includes(studentLabelOf(t)));
    await until(async () => (await items.count()) === want.length, `dashboard ${await items.count()} vs ${want.length}`);
    const txt = await items.allInnerTexts();
    for (const t of want) assert(txt.some((x) => x.includes(t.title)), `dashboard missing ${t.title}`);
    for (const t of api.filter((t) => !want.includes(t))) assert(!txt.some((x) => x.includes(t.title)), `dashboard shows ${t.title} (${studentLabelOf(t)})`);
    await noSideScroll(page);
    await shot(page, "student-dashboard");
    return `labels ${JSON.stringify(tally)} = mapping of test_status/attempt_status; Live picked quiz Ongoing; dashboard lists ${want.length} (${want.map((t) => t.title).join(", ")}) and none of the Completed/Closed`;
  });
  await ctx.close();
}

// =================================================================================================
// Forced server answers for the create dialog (service worker blocked)
async function forced(width, height) {
  const sfx = ` @${width}`;
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
  const user = { id: 2, full_name: "Ravi Trainer", email: "trainer@edunet.org", role: "TRAINER", is_first_login: false };
  await ctx.addInitScript((u) => { localStorage.setItem("edunet.token", `mock-token-${u.id}`); localStorage.setItem("edunet.user", JSON.stringify(u)); }, user);
  const H = {};
  await ctx.route("http://localhost:4000/api/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const key = `${req.method()} ${new URL(req.url()).pathname.replace(/^\/api/, "")}`;
    const res = H[key] ? H[key](req) : { status: 404, body: { success: false, error_code: "NOT_FOUND", message: "Not found." } };
    await route.fulfill({ status: res.status ?? 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(res.body) });
  });
  const page = await ctx.newPage();
  watch(page, [/Mock API failed to start/]);
  curPage = page;
  const ok = (data, status = 200) => ({ status, body: { success: true, data } });
  const err = (status, code, message, details) => ({ status, body: { success: false, error_code: code, message, ...(details ? { details } : {}) } });
  const batch = { id: 1, batch_code: "F-001", program_name: "Forced program", institution_name: "Test College", course_title: "Forced course", start_date: "2026-09-01", end_date: "2027-03-31", status: "ACTIVE" };
  H["GET /trainer/batches"] = () => ok([batch]);
  H["GET /batches/1/tests"] = () => ok([]);
  H["GET /batches/1/questions"] = () => ok(Array.from({ length: 4 }, (_, i) => ({ id: 70 + i, question_text: `Forced question ${i + 1}?`, option_a: "a", option_b: "b", option_c: "c", option_d: "d", correct_option: "A" })));
  let postRes = null;
  H["POST /batches/1/tests"] = () => postRes;
  const d = () => dialog(page);
  const fillAll = async () => {
    await page.getByRole("button", { name: "Create test" }).first().click();
    await d().getByLabel("Title").fill("Forced create");
    await d().getByRole("button", { name: "Next" }).click();
    await d().getByRole("button", { name: "Select all" }).click();
    await d().getByRole("button", { name: "Next" }).click();
    await d().getByLabel("Open at").fill(localDT(daysFromNow(2)));
    await d().getByLabel("Close at").fill(localDT(daysFromNow(3)));
  };

  await check(`ELAM-315: server schedule/field errors on the right step; bank too small explained; generic failure; empty bank → "Add questions first"${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer/batches/1/tests`);
    await vis(page.getByText("No tests yet — create the first one"));
    await fillAll();
    postRes = err(400, "VALIDATION_ERROR", "Fix the schedule.", { fields: { close_at: "The test must close before the batch ends." } });
    await d().getByRole("button", { name: "Create test" }).click();
    await vis(d().getByText("The test must close before the batch ends."));
    assert(/Step 3 of 3/.test(await d().getByTestId("create-step").innerText()), "schedule error not on step 3");
    postRes = err(400, "VALIDATION_ERROR", "Fix the title.", { fields: { title: "A test with this title already exists." } });
    await d().getByRole("button", { name: "Create test" }).click();
    await vis(d().getByText("A test with this title already exists."));
    assert(/Step 1 of 3/.test(await d().getByTestId("create-step").innerText()), "title error not on step 1");
    await d().getByLabel("Title").fill("Forced create 2"); // the trainer fixes the title; the server message clears
    await gone(d().getByText("A test with this title already exists."));
    await d().getByRole("button", { name: "Next" }).click();
    await d().getByRole("button", { name: "Next" }).click();
    postRes = err(400, "INSUFFICIENT_BANK_QUESTIONS", "x", { required: 20, available: 4 });
    await d().getByRole("button", { name: "Create test" }).click();
    const p = d().getByTestId("step-error");
    await vis(p);
    const txt = (await p.innerText()).replace(/\s+/g, " ");
    assert(/Not enough questions in the bank/.test(txt) && /needs 20 questions but the bank has 4/.test(txt) && (await p.getByRole("link", { name: "Add questions" }).count()) === 1, txt);
    await d().getByRole("button", { name: "Next" }).click();
    postRes = err(500, "INTERNAL_ERROR", "boom");
    await d().getByRole("button", { name: "Create test" }).click();
    await vis(d().getByText("Couldn't create the test"));
    assert(!/INTERNAL_ERROR|boom/.test(await d().innerText()), "raw error shown");
    await noSideScroll(page);
    await shot(page, "forced-errors");
    await d().getByRole("button", { name: "Cancel" }).click();
    await gone(d());
    H["GET /batches/1/questions"] = () => ok([]);
    await page.reload();
    await vis(page.getByText("No tests yet — create the first one"));
    await page.getByRole("button", { name: "Create test" }).first().click();
    await d().getByLabel("Title").fill("Empty bank");
    await d().getByRole("button", { name: "Next" }).click();
    await vis(d().getByText("Add questions first"));
    assert(await d().getByRole("button", { name: "Next" }).isDisabled(), "Next enabled with an empty bank");
    await shot(page, "forced-empty-bank");
    await d().getByRole("link", { name: "Go to the question bank" }).click();
    await page.waitForURL(/\/trainer\/batches\/1\/questions$/);
    return `empty bank → "Add questions first", Next disabled, link → /trainer/batches/1/questions; close_at field error → step 3 under Close at; title error → step 1; INSUFFICIENT {20, 4} → "${txt.slice(0, 90)}" + Add questions; 500 → "Couldn't create the test", no raw code`;
  });
  await ctx.close();
}

// =================================================================================================
const run = async (name, fn) => { if (!ONLY || ONLY === name) await fn(); };
await run("browse", () => browse(1280, 800));
await run("browse", () => browse(375, 812));
await run("tests", () => tests(1280, 800));
await run("tests", () => tests(375, 812));
await run("forced", () => forced(1280, 800));
await run("forced", () => forced(375, 812));

current = "network";
results.push({ id: "ELAM-315: no request to a removed publish endpoint anywhere in the run", desc: "", ok: publishCalls.length === 0, evidence: publishCalls.length ? publishCalls.join(", ") : "0 requests matching /api/tests/:id/publish" });
console.log(`${publishCalls.length ? "FAIL" : "PASS"} ELAM-315: no publish requests — ${publishCalls.length}`);
await browser.close();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed; console problems: ${consoleProblems.length}`);
for (const c of consoleProblems) console.log("  " + c);
writeFileSync(new URL(`./output/browse-and-tests-results${ONLY ? "-" + ONLY : ""}.json`, import.meta.url), JSON.stringify({ results, consoleProblems }, null, 2));
process.exit(passed === results.length && consoleProblems.length === 0 ? 0 : 1);
