// ELAM-179 — admin dashboard (/admin) and reports with CSV export (/admin/reports). Headed Chromium at 1280 and 375 px, MSW on.
// MSW state lives in the page, so page.goto() resets it. localStorage.mockFail is read by the mock on every request.
import "./mock-guard.mjs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";

const BASE = "http://localhost:5173";
const SHOTS = fileURLToPath(new URL("./output/screens/", import.meta.url));
const results = [];
const consoleProblems = [];
let current = "";
let curPage = null;
const ONLY = process.argv[2] ?? ""; // optional: "admin", "access", "states"

const browser = await chromium.launch({ headless: !!process.env.HEADLESS, slowMo: 15, executablePath: process.env.CHROMIUM_PATH || undefined });

function watchConsole(page, ignore = []) {
  page.on("pageerror", (e) => consoleProblems.push(`[${current}] pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    const loc = m.location()?.url ?? "";
    if (loc && !loc.startsWith(BASE) && !loc.startsWith("blob:")) return;
    if (m.type() === "error" && /Failed to load resource/.test(t)) return;
    if (ignore.some((r) => r.test(t))) return;
    if (m.type() === "error" || (m.type() === "warning" && /Warning|React|Missing|aria|Dialog/i.test(t))) consoleProblems.push(`[${current}] ${m.type()}: ${t.slice(0, 300)}`);
  });
}
const SEEN_STATUS = () => {
  window.__seen = new Set();
  const grab = () => document.querySelectorAll("[role=status][aria-label]").forEach((e) => window.__seen.add(e.getAttribute("aria-label")));
  new MutationObserver(grab).observe(document, { subtree: true, childList: true });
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
/** Sonner toasts sit top-right, over the header's Export button, for ~4 s; wait for earlier ones to close before clicking it. */
const noToasts = (page) => page.waitForFunction(() => document.querySelectorAll("[data-sonner-toast]").length === 0, null, { timeout: 15000 });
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
async function navLinks(page) {
  if (isMobile(page)) {
    await page.getByRole("button", { name: "Open menu" }).click();
    const links = dialog(page).getByRole("link");
    const out = [];
    for (let i = 0; i < (await links.count()); i++) out.push({ text: (await links.nth(i).innerText()).trim(), href: await links.nth(i).getAttribute("href"), current: await links.nth(i).getAttribute("aria-current") });
    await page.keyboard.press("Escape");
    await dialog(page).waitFor({ state: "detached" });
    return out;
  }
  const links = page.locator("aside").getByRole("link");
  const out = [];
  for (let i = 0; i < (await links.count()); i++) out.push({ text: (await links.nth(i).innerText()).trim(), href: await links.nth(i).getAttribute("href"), current: await links.nth(i).getAttribute("aria-current") });
  return out;
}
function track(page, method, re) {
  const seen = [];
  const fn = (r) => { if (r.method() === method && re.test(new URL(r.url()).pathname)) seen.push(r.url()); };
  page.on("request", fn);
  return { get count() { return seen.length; }, get urls() { return seen; }, stop: () => page.off("request", fn) };
}
const noSideScroll = async (page) => {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert(sw <= iw, `page scrolls sideways: ${sw} > ${iw}`);
};
const back = (page) => page.getByRole("button", { name: "Back" });
const setLS = (page, k, v) => page.evaluate(([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)), [k, v]);
const seen = (page) => page.evaluate(() => [...window.__seen]);
const cardValue = (page, label) => page.getByTestId(`summary-${label}`).locator("p").nth(1).innerText();
const apiGet = (page, path) => page.evaluate(async (path) => {
  const r = await fetch(`http://localhost:4000/api${path}`, { headers: { Authorization: `Bearer ${localStorage.getItem("edunet.token")}` } });
  return { status: r.status, json: await r.json() };
}, path);
const fmtPct = (v) => (typeof v === "number" ? `${v}%` : "—"); // CHANGED (Epic 5, ELAM-420): shown exactly as sent (was rounded to 1 decimal)
const CARDS = [
  ["total-programs", (r) => String(r.total_programs ?? "—")],
  ["total-batches", (r) => String(r.total_batches ?? "—")],
  ["total-students", (r) => String(r.total_students ?? "—")],
  ["average-attendance", (r) => fmtPct(r.avg_attendance_pct)],
  ["course-completion", (r) => fmtPct(r.completion_pct)],
  ["certification-rate", (r) => fmtPct(r.certification_rate_pct)],
];
async function cardsMatch(page, report) {
  const got = [];
  for (const [label, want] of CARDS) {
    const v = (await cardValue(page, label)).trim();
    assert(v === want(report), `${label}: page ${v} ≠ API ${want(report)}`);
    got.push(`${label}=${v}`);
  }
  return got.join(" ");
}
/** Waits until the six cards show the API's values (the page refetches after a filter change). */
async function waitCards(page, report, timeout = 8000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { return await cardsMatch(page, report); } catch (e) { last = e; await sleep(150); }
  }
  throw last;
}
const rowCodes = (page) => page.getByTestId("breakdown-row").locator("td:first-child").allInnerTexts();
async function waitRows(page, n) {
  await page.waitForFunction((n) => document.querySelectorAll("[data-testid=breakdown-row]").length === n, n, { timeout: 8000 });
}
const qs = (page) => new URL(page.url()).searchParams;
const scopeText = (page) => page.getByTestId("report-scope").innerText();
/** Waits for the "N of M" count on a list page and returns M. */
async function listTotal(page) {
  const loc = page.locator("p[aria-live=polite]").filter({ hasText: / of \d+$/ });
  await vis(loc);
  return Number((await loc.first().innerText()).match(/of (\d+)$/)[1]);
}
async function readDownload(download) {
  const path = await download.path();
  return readFileSync(path, "utf-8");
}

// =================================================================================================
// Super Admin, mock API
async function admin(width, height) {
  const sfx = ` @${width}`;
  const tag = width < 768 ? "m" : "d";
  const { ctx, page } = await newPage(width, height);
  await login(page, "admin@edunet.org", "Admin@123");
  await page.waitForURL(/\/admin$/);
  const unfiltered = (await apiGet(page, "/admin/reports")).json.data;

  await check(`ELAM-179: dashboard heading, description and Back disabled${sfx}`, "", async () => {
    await vis(page.getByRole("heading", { level: 1, name: "Dashboard" }));
    await vis(page.getByText("Programs, batches, students and results across all of Edunet at a glance."));
    assert(await back(page).isDisabled(), "Back should be disabled on /admin");
    const s = await seen(page);
    for (const l of ["Loading key numbers…", "Loading recent batches…", "Loading invites…"]) assert(s.includes(l), `no skeleton '${l}' seen: ${s.join("|")}`);
    await vis(page.getByTestId("report-cards"));
    await noSideScroll(page);
    await page.screenshot({ path: `${SHOTS}${tag}-179-dashboard.png`, fullPage: true });
    return "h1 Dashboard + one-line description; Back disabled; each section showed its own skeleton first";
  });

  await check(`ELAM-179: menu has Dashboard at the top and Reports (sidebar / phone menu)${sfx}`, "", async () => {
    const links = await navLinks(page);
    assert(links[0].text === "Dashboard" && links[0].href === "/admin", `first item: ${JSON.stringify(links[0])}`);
    assert(links[0].current === "page", "Dashboard should be the current item on /admin");
    const rep = links.find((l) => l.text === "Reports");
    assert(rep && rep.href === "/admin/reports", "Reports item");
    assert(!links.some((l) => l.text === "Overview"), "old 'Overview' label still there");
    return links.map((l) => l.text).join(", ");
  });

  await check(`ELAM-179: KPI cards show the reports API numbers (unfiltered)${sfx}`, "", async () => {
    const r = await cardsMatch(page, unfiltered);
    assert(unfiltered.total_programs === 5 && unfiltered.total_batches === 11 /* Edit-form check: + FDP-2026-001 (was 10); Solo permission: + S4FA-2026-002 (was 9) */ && unfiltered.total_students === 49, `mock totals ${JSON.stringify(unfiltered).slice(0, 120)}`);
    return r;
  });

  await check(`ELAM-179: KPI links open programs, batches and students, with matching numbers${sfx}`, "", async () => {
    const out = [];
    await page.getByRole("link", { name: /^Total programs: 5\./ }).click();
    await page.waitForURL(/\/admin\/programs$/);
    // The Programs page starts on Active; "All" shows every program, as the card counts them.
    let total = await listTotal(page);
    assert(total === unfiltered.total_programs, `Programs page total ${total} ≠ card ${unfiltered.total_programs}`);
    out.push(`programs ${total}`);
    await page.goBack();
    await page.getByRole("link", { name: /^Total batches: 11\./ }).click();
    await page.waitForURL(/\/admin\/batches$/);
    total = await listTotal(page);
    assert(total === unfiltered.total_batches, `Batches page total ${total} ≠ card ${unfiltered.total_batches}`);
    out.push(`batches ${total}`);
    await page.goBack();
    await page.getByRole("link", { name: /^Students \(unique\): 49\./ }).click();
    await page.waitForURL(/\/admin\/users\?role=STUDENT$/);
    await vis(page.getByText(/Showing 1–\d+ of 49/));
    out.push("students 'Showing … of 49' with role=STUDENT");
    await page.goBack();
    await page.waitForURL(/\/admin$/);
    return out.join("; ");
  });

  await check(`ELAM-179: quick actions say where they go and link to the list pages${sfx}`, "", async () => {
    const qa = page.getByTestId("quick-actions").getByRole("link");
    assert((await qa.count()) === 4, "4 quick actions");
    const want = [["Programs → New program", "/admin/programs"], ["Batches → New batch", "/admin/batches"], ["Batches → Import students", "/admin/batches"], ["Users → Add user", "/admin/users"]];
    for (let i = 0; i < 4; i++) {
      const t = await qa.nth(i).innerText();
      assert(t.startsWith(want[i][0]), `action ${i}: ${t}`);
      assert((await qa.nth(i).getAttribute("href")) === want[i][1], `href ${i}`);
    }
    await qa.nth(3).click();
    await page.waitForURL(/\/admin\/users$/);
    await vis(page.getByRole("button", { name: "New user" }));
    await page.goBack();
    await page.waitForURL(/\/admin$/);
    return want.map((w) => `${w[0]} (${w[1]})`).join("; ");
  });

  await check(`ELAM-179: recent batches = latest 5 by start date, with View all${sfx}`, "", async () => {
    const tid = isMobile(page) ? "recent-batch" : "recent-batch-row";
    await vis(page.getByTestId(tid));
    const codes = await page.getByTestId(tid).locator("a").allInnerTexts();
    const want = ["S4FA-2026-002", "S4FA-2026-001", "S4F-2026-001", "S4F-2026-003", "S4F-2026-002"]; // Demo fixes: S4F-2026-001 now starts 12 Oct 2026, after S4F-2026-003; // Solo permission: S4FA-2026-002 (starts 1 Dec 2026) is now the latest, S4F-2025-009 drops off; // Epic 4: S4FA-2026-001 is now the latest; Epic 5: S4F-2025-009 (starts 6 Oct 2025) replaces S4F-2025-007
    assert(codes.join() === want.join(), `order: ${codes.join()}`);
    await page.getByRole("link", { name: "View all batches" }).click();
    await page.waitForURL(/\/admin\/batches$/);
    await page.goBack();
    await page.waitForURL(/\/admin$/);
    await page.getByTestId(tid).first().locator("a").click();
    await page.waitForURL(/\/admin\/batches\/110$/); // Epic 4 (was 106); Solo permission: S4FA-2026-002 is first (was 107)
    await page.goBack();
    return `${codes.join(", ")}; View all → /admin/batches; code → batch detail`;
  });

  await check(`ELAM-179: "N invites failed" uses the users API total and links to the filtered directory${sfx}`, "", async () => {
    const api = (await apiGet(page, "/users?email_status=FAILED&page=1&limit=1")).json.data.total;
    await vis(page.getByTestId("failed-invites-count"));
    const t = await page.getByTestId("failed-invites-count").innerText();
    assert(t === `${api} invites failed`, `${t} vs API ${api}`);
    await page.getByRole("link", { name: "Review failed invites" }).click();
    await page.waitForURL(/\/admin\/users\?email_status=FAILED$/);
    await vis(page.getByText(new RegExp(`of ${api}$`)));
    await page.goBack();
    await page.waitForURL(/\/admin$/);
    return `'${t}' → /admin/users?email_status=FAILED (directory shows ${api})`;
  });

  // ---------------- Reports ----------------
  const reportsReq = track(page, "GET", /\/api\/admin\/reports$/);
  await check(`ELAM-84: reports page — heading, filters, scope and the same 6 metrics${sfx}`, "", async () => {
    await navTo(page, "Reports");
    await page.waitForURL(/\/admin\/reports$/);
    await vis(page.getByRole("heading", { level: 1, name: "Reports" }));
    await waitCards(page, unfiltered);
    assert((await scopeText(page)) === "Showing: All programs · All institutions", await scopeText(page));
    await waitRows(page, 11); // Edit-form check: + FDP-2026-001 (was 10); Epic 4: + S4FA-2026-001 (was 6); Epic 5: + S4F-2025-008, S4F-2025-009 (was 7); Solo permission: + S4FA-2026-002 (was 9)
    const prog = await page.getByLabel("Program", { exact: true }).locator("option").allInnerTexts();
    const inst = await page.getByLabel("Institution", { exact: true }).locator("option").allInnerTexts();
    assert(prog.includes("Faculty Development Program 2024 (archived)") && prog.indexOf("Faculty Development Program 2024 (archived)") === prog.length - 1, `archived program last and marked: ${prog.join("|")}`);
    assert(inst.includes("Government Polytechnic, Pune (archived)"), `archived institution marked: ${inst.join("|")}`);
    assert(!(await page.getByRole("button", { name: "Clear filters" }).first().isEnabled()), "Clear disabled with no filter");
    await noSideScroll(page);
    await page.screenshot({ path: `${SHOTS}${tag}-179-reports.png`, fullPage: true });
    return `cards = API; 'All programs · All institutions'; 9 rows; ${prog.length - 1} programs and ${inst.length - 1} institutions incl. archived (marked)`;
  });

  await check(`ELAM-179: numbers match other screens (attendance = trainer summary, students = batch counts)${sfx}`, "", async () => {
    const row = page.getByTestId("breakdown-row").filter({ hasText: "S4F-2026-001" });
    const cells = await row.locator("td").allInnerTexts();
    assert(cells[3] === "42", `students ${cells[3]}`);
    assert(cells[4] === "77.9%", `attendance ${cells[4]} (trainer summary shows 77.9%)`);
    const batches = (await apiGet(page, "/batches")).json.data;
    for (const b of batches) {
      const c = await page.getByTestId("breakdown-row").filter({ hasText: b.batch_code }).locator("td").nth(3).innerText();
      assert(c === String(b.student_count), `${b.batch_code}: ${c} ≠ batch list ${b.student_count}`);
    }
    return `S4F-2026-001: 42 students, 77.9% attendance; every row's students = Batches list student_count`;
  });

  const pick = async (label, optLabel) => { await page.getByLabel(label, { exact: true }).selectOption({ label: optLabel }); };
  const S4F = "Skills4Future — Foundation Course";
  const GECN = "Government College of Engineering, Nagpur";

  await check(`ELAM-84: program filter alone — URL, scope, refetch, cards and rows${sfx}`, "", async () => {
    const before = reportsReq.count;
    await pick("Program", S4F);
    await page.waitForFunction(() => new URL(location.href).searchParams.get("program_id") === "1");
    const want = (await apiGet(page, "/admin/reports?program_id=1")).json.data;
    await waitCards(page, want);
    await waitRows(page, 6); // Epic 5: + S4F-2025-008, S4F-2025-009 (was 4)
    assert(reportsReq.count > before, "no refetch after the filter change");
    assert((await scopeText(page)) === `Showing: ${S4F} · All institutions`, await scopeText(page));
    assert(reportsReq.urls.at(-1).includes("program_id=1") && !reportsReq.urls.at(-1).includes("institution_id"), reportsReq.urls.at(-1));
    return `?program_id=1 → ${want.total_batches} batches, ${want.total_students} students; rows ${(await rowCodes(page)).join(", ")}`;
  });

  await check(`ELAM-84: institution filter alone${sfx}`, "", async () => {
    await pick("Program", "All programs");
    await pick("Institution", GECN);
    await page.waitForFunction(() => { const s = new URL(location.href).searchParams; return s.get("institution_id") === "1" && !s.has("program_id"); });
    const want = (await apiGet(page, "/admin/reports?institution_id=1")).json.data;
    await waitCards(page, want);
    await waitRows(page, 5); // Epic 4: GECN now also has S4FA-2026-001 (was 3); Solo permission: + S4FA-2026-002 (was 4)
    assert((await scopeText(page)) === `Showing: All programs · ${GECN}`, await scopeText(page));
    return `?institution_id=1 → ${(await rowCodes(page)).join(", ")}; programs ${want.total_programs}`;
  });

  await check(`ELAM-84: both filters together, then an empty combination${sfx}`, "", async () => {
    await pick("Institution", "KIT's College of Engineering, Kolhapur");
    await pick("Program", S4F);
    await page.waitForFunction(() => { const s = new URL(location.href).searchParams; return s.get("program_id") === "1" && s.get("institution_id") === "5"; });
    let want = (await apiGet(page, "/admin/reports?program_id=1&institution_id=5")).json.data;
    await waitCards(page, want);
    await waitRows(page, 3); // Epic 5: KIT now has S4F-2025-008 and S4F-2025-009 too (was 1)
    assert((await rowCodes(page)).join() === "S4F-2025-007,S4F-2025-008,S4F-2025-009", (await rowCodes(page)).join());
    await pick("Program", "Skills4Future — Advanced Course");
    want = (await apiGet(page, "/admin/reports?program_id=2&institution_id=5")).json.data;
    await vis(page.getByText("No data for this filter"));
    await waitCards(page, want);
    assert((await cardValue(page, "total-batches")) === "0" && (await cardValue(page, "average-attendance")) === "—", "0 batches and — attendance");
    await noSideScroll(page);
    await page.screenshot({ path: `${SHOTS}${tag}-179-reports-empty.png`, fullPage: true });
    return "S4F + KIT → S4F-2025-007, S4F-2025-008, S4F-2025-009; S4F Advanced + KIT → 'No data for this filter', batches 0, attendance —";
  });

  await check(`ELAM-84: archived program can be reported${sfx}`, "", async () => {
    await pick("Institution", "All institutions");
    await pick("Program", "Faculty Development Program 2024 (archived)");
    await waitRows(page, 2); // Edit-form check: FDP-2024-001 and FDP-2026-001 (was 1)
    assert([...(await rowCodes(page))].sort().join() === "FDP-2024-001,FDP-2026-001", (await rowCodes(page)).join());
    assert((await scopeText(page)).includes("Faculty Development Program 2024 (archived)"), await scopeText(page));
    return "FDP (archived) → FDP-2024-001, FDP-2026-001";
  });

  await check(`ELAM-84: filters are kept in the URL (refresh) and Clear resets them${sfx}`, "", async () => {
    await page.goto(`${BASE}/admin/reports?program_id=1&institution_id=1`);
    await vis(page.getByRole("heading", { level: 1, name: "Reports" }));
    await page.waitForFunction(() => document.querySelector("#report-program")?.value === "1" && document.querySelector("#report-institution")?.value === "1", null, { timeout: 8000 });
    await waitRows(page, 3);
    assert((await scopeText(page)) === `Showing: ${S4F} · ${GECN}`, await scopeText(page));
    await page.getByRole("button", { name: "Clear filters" }).first().click();
    await page.waitForFunction(() => location.search === "");
    await waitRows(page, 11); // Edit-form check (was 10); Epic 5 (was 7); Solo permission (was 9)
    assert((await scopeText(page)) === "Showing: All programs · All institutions", await scopeText(page));
    await page.goto(`${BASE}/admin/reports?program_id=999`);
    await page.waitForFunction(() => !new URL(location.href).searchParams.has("program_id"), null, { timeout: 8000 });
    await waitRows(page, 11); // Edit-form check (was 10); Epic 5 (was 7); Solo permission (was 9)
    return "refresh with ?program_id=1&institution_id=1 → both selects set, 3 rows; Clear → no params, 9 rows; unknown id dropped";
  });

  await check(`ELAM-84: breakdown sorts and searches${sfx}`, "", async () => {
    await page.getByRole("button", { name: "Enrolled", exact: true }).click();
    let codes = await rowCodes(page);
    assert(codes[0] === "S4F-2026-001", `desc first: ${codes[0]}`);
    assert((await page.locator("th[aria-sort=descending]").innerText()).includes("ENROLLED") || (await page.locator("th[aria-sort=descending]").count()) === 1, "aria-sort");
    await page.getByRole("button", { name: "Enrolled", exact: true }).click();
    codes = await rowCodes(page);
    assert(["S4F-2026-002", "FDP-2026-001"].includes(codes[0]), `asc first: ${codes[0]}`); // Edit-form check: FDP-2026-001 also has 0 enrolled (tie)
    await page.getByLabel("Search batches in this report").fill("aicte");
    await waitRows(page, 1);
    assert((await page.getByTestId("breakdown-count").innerText()) === "1 of 11 batches", await page.getByTestId("breakdown-count").innerText());
    await page.getByLabel("Search batches in this report").fill("zzz");
    await vis(page.getByText("No batches match your search"));
    await page.getByRole("button", { name: "Clear search" }).click();
    await waitRows(page, 11); // Edit-form check (was 10); Epic 5 (was 7); Solo permission (was 9)
    // The breakdown table scrolls inside its card at 375; the page itself never scrolls sideways.
    await noSideScroll(page);
    return "Students ↓ → S4F-2026-001 (42) first; ↑ → a batch with 0 enrolled; 'aicte' → 1 of 11; 'zzz' → empty + Clear search";
  });

  const exportReq = track(page, "GET", /\/api\/admin\/reports\/export\.csv$/);
  const exportBtn = () => page.getByTestId("export-csv");

  await check(`ELAM-85: Export CSV — Preparing…, one request on double click, file name and contents${sfx}`, "", async () => {
    const before = exportReq.count;
    const dl = page.waitForEvent("download", { timeout: 15000 });
    // Two clicks in the same tick: the second must be ignored even before the button re-renders as disabled.
    await page.evaluate(() => { const b = document.querySelector("[data-testid=export-csv]"); b.click(); b.click(); });
    await vis(exportBtn().filter({ hasText: "Preparing…" }), 3000);
    assert(await exportBtn().isDisabled(), "button should be disabled while preparing");
    const download = await dl;
    const name = download.suggestedFilename();
    // CHANGED (Epic 5, ELAM-439): the name comes from Content-Disposition (was built in the browser as edunet-report-all-all-<stamp>.csv)
    assert(/^edunet-report-\d{4}-\d{2}-\d{2}\.csv$/.test(name), `file name ${name}`);
    await vis(toast(page, "Report downloaded"));
    assert(exportReq.count - before === 1, `export requests: ${exportReq.count - before}`);
    const text = (await readDownload(download)).replace(/^\uFEFF/, "");
    // CHANGED (Epic 5): the CSV starts with the six metrics (header + one row), a blank line, then the per-batch rows.
    const all = text.trim().split(/\r?\n/);
    assert(all[0].startsWith("program,institution,total_programs,total_batches,total_students"), `metrics header ${all[0]}`);
    const lines = all.slice(all.indexOf("") + 1);
    assert(lines[0] === "batch_code,program,institution,students,attendance_pct,completion_pct,certification_pct", `header ${lines[0]}`);
    assert(lines.length === 12, `rows ${lines.length - 1}`); // Edit-form check: + FDP-2026-001; Epic 5: 9 batches (was 7); Solo permission: 10 batches
    const r101 = lines.find((l) => l.startsWith("S4F-2026-001,"));
    assert(r101 && r101.includes(",42,77.9,"), `S4F-2026-001 line ${r101}`);
    for (const row of unfiltered.rows) assert(lines.some((l) => l.startsWith(`${row.batch_code},`)), `${row.batch_code} missing from CSV`);
    await vis(exportBtn().filter({ hasText: "Export CSV" }));
    return `${name}; 1 request for 2 clicks; metrics block + header + 9 rows; S4F-2026-001 → 42 students, 77.9`;
  });

  await check(`ELAM-85: export uses the same filters and a slugified file name${sfx}`, "", async () => {
    await pick("Program", S4F);
    await pick("Institution", GECN);
    await waitRows(page, 3);
    await noToasts(page);
    const dl = page.waitForEvent("download", { timeout: 15000 });
    await exportBtn().click();
    const download = await dl;
    const name = download.suggestedFilename();
    // CHANGED (Epic 5): server name edunet-report-<yyyy-mm-dd>-<program>-<institution code>.csv
    assert(/^edunet-report-\d{4}-\d{2}-\d{2}-skills4future-foundation-course-gecn-mh-014\.csv$/.test(name), name);
    assert(exportReq.urls.at(-1).includes("program_id=1") && exportReq.urls.at(-1).includes("institution_id=1"), exportReq.urls.at(-1));
    const all = (await readDownload(download)).replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    const lines = all.slice(all.indexOf("") + 1); // Epic 5: skip the metrics block
    assert(lines.length === 4, `rows ${lines.length - 1}`);
    assert(lines.slice(1).every((l) => l.includes('"Skills4Future — Foundation Course"') || l.includes("Skills4Future — Foundation Course")), "program column");
    return `${name}; ${lines.slice(1).map((l) => l.split(",")[0]).join(", ")}`;
  });

  await check(`ELAM-85: export failure shows a toast with Retry, and Retry downloads${sfx}`, "", async () => {
    await setLS(page, "mockFail", "admin-export");
    await noToasts(page);
    await exportBtn().click();
    const t = toast(page, "Export didn't work");
    await vis(t, 15000);
    await vis(t.getByText("Couldn't export the report. Please try again."));
    assert(!/HTTP_|500|INTERNAL/.test(await t.innerText()), `raw code in toast: ${await t.innerText()}`);
    await vis(exportBtn().filter({ hasText: "Export CSV" }));
    await setLS(page, "mockFail", null);
    const dl = page.waitForEvent("download", { timeout: 15000 });
    await t.getByRole("button", { name: "Retry" }).click();
    const download = await dl;
    await vis(toast(page, "Report downloaded"));
    return `failure toast (plain words) → Retry → ${download.suggestedFilename()}`;
  });

  await check(`ELAM-85: a JSON body instead of CSV is refused with a clear message${sfx}`, "", async () => {
    await setLS(page, "mockFail", "admin-export-json");
    let downloaded = false;
    const onDl = () => { downloaded = true; };
    page.on("download", onDl);
    await noToasts(page);
    await exportBtn().click();
    const t = toast(page, "didn't send a CSV file");
    await vis(t, 15000);
    await sleep(500);
    page.off("download", onDl);
    assert(!downloaded, "a file was downloaded");
    await setLS(page, "mockFail", null);
    return `toast: '${(await t.innerText()).replace(/\s+/g, " ").slice(0, 120)}'; no file saved`;
  });

  await check(`ELAM-179: partial failure — reports API down, other dashboard sections still load; Retry recovers${sfx}`, "", async () => {
    await setLS(page, "mockFail", "admin-reports");
    await page.goto(`${BASE}/admin`);
    await vis(page.getByText("Couldn't load the key numbers"), 15000);
    await vis(page.getByTestId(isMobile(page) ? "recent-batch" : "recent-batch-row"));
    await vis(page.getByTestId("failed-invites-count"));
    await page.screenshot({ path: `${SHOTS}${tag}-179-dashboard-partial.png`, fullPage: true });
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByTestId("report-cards"), 10000);
    await cardsMatch(page, unfiltered);
    return "key numbers error + Retry; recent batches and invites shown; Retry → cards";
  });

  await check(`ELAM-179: partial failure — batches API down, cards and invites still load; Retry recovers${sfx}`, "", async () => {
    await setLS(page, "mockFail", "admin-recent-batches");
    await page.goto(`${BASE}/admin`);
    await vis(page.getByText("Couldn't load recent batches"), 15000);
    await vis(page.getByTestId("report-cards"));
    await vis(page.getByTestId("failed-invites-count"));
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByTestId(isMobile(page) ? "recent-batch" : "recent-batch-row"), 10000);
    return "recent batches error + Retry; cards and invites shown; Retry → 5 batches";
  });

  await check(`ELAM-84: reports API down → error with Retry; filters still usable${sfx}`, "", async () => {
    await setLS(page, "mockFail", "admin-reports");
    await page.goto(`${BASE}/admin/reports`);
    await vis(page.getByText("Couldn't load the report"), 15000);
    assert(await page.getByLabel("Program", { exact: true }).isEnabled(), "program filter disabled");
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await waitRows(page, 11); // Edit-form check (was 10); Epic 5 (was 7); Solo permission (was 9)
    await waitCards(page, unfiltered);
    return "error + Retry; Retry → cards and 9 rows";
  });

  reportsReq.stop();
  exportReq.stop();
  await setLS(page, "mockFail", null);
  await ctx.close();
}

// =================================================================================================
// Students and trainers can't open the admin pages or the reports API
async function access() {
  {
    const { ctx, page } = await newPage(1280, 800);
    await login(page, "student@edunet.org", "Student@123");
    await page.waitForURL(/\/student$/);
    await check("ELAM-179: student → /admin and /admin/reports show 403; API refuses", "", async () => {
      await page.goto(`${BASE}/admin`);
      await page.waitForURL(/\/403$/);
      await page.goto(`${BASE}/admin/reports`);
      await page.waitForURL(/\/403$/);
      const r = await apiGet(page, "/admin/reports");
      assert(r.status === 403, `API ${r.status}`);
      return "/admin → /403; /admin/reports → /403; GET /admin/reports → 403";
    });
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(375, 812);
    await loginTrainer(page);
    await check("ELAM-179: trainer → /admin/reports shows 403; menu has no admin items", "", async () => {
      await page.goto(`${BASE}/admin/reports`);
      await page.waitForURL(/\/403$/);
      await page.goto(`${BASE}/admin`);
      await page.waitForURL(/\/403$/);
      const r = await apiGet(page, "/admin/reports/export.csv");
      assert(r.status === 403, `export API ${r.status}`);
      return "/admin and /admin/reports → /403; export API → 403";
    });
    await check("ELAM-179: report attendance for S4F-2026-001 = trainer attendance summary average", "", async () => {
      await page.goto(`${BASE}/trainer/batches/101/attendance-summary`);
      await vis(page.getByRole("heading", { level: 1 }));
      const r = await apiGet(page, "/batches/101/attendance-summary");
      assert(r.json.data.average_attendance_pct === 77.9, `trainer summary average ${r.json.data.average_attendance_pct}`);
      return "trainer summary average_attendance_pct = 77.9 (reports row shows 77.9%)";
    });
    await ctx.close();
  }
}

// =================================================================================================
// Forced states through a fake API (service worker blocked): zero/missing values, empty lists, invites error, no rows
async function forced(width, height) {
  const sfx = ` @${width}`;
  const tag = width < 768 ? "m" : "d";
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS", "Access-Control-Expose-Headers": "Content-Type" };
  const mk = async () => {
    const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block", acceptDownloads: true });
    const user = { id: 1, full_name: "Asha Admin", email: "admin@edunet.org", role: "SUPER_ADMIN", is_first_login: false };
    await ctx.addInitScript((u) => { localStorage.setItem("edunet.token", `mock-token-${u.id}`); localStorage.setItem("edunet.user", JSON.stringify(u)); }, user);
    await ctx.addInitScript(SEEN_STATUS);
    const H = {};
    await ctx.route("http://localhost:4000/api/**", async (route) => {
      const req = route.request();
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const key = `${req.method()} ${new URL(req.url()).pathname.replace(/^\/api/, "")}`;
      const res = H[key] ? H[key](req) : { status: 404, body: { success: false, error_code: "NOT_FOUND", message: "Not found." } };
      if (res.raw !== undefined) return route.fulfill({ status: res.status ?? 200, headers: { ...cors, "content-type": res.type }, body: res.raw });
      await route.fulfill({ status: res.status ?? 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(res.body) });
    });
    const page = await ctx.newPage();
    watchConsole(page, [/Mock API failed to start/]);
    curPage = page;
    return { ctx, page, H };
  };
  const ok = (data) => ({ body: { success: true, data } });
  const err500 = () => ({ status: 500, body: { success: false, error_code: "INTERNAL_ERROR", message: "Something went wrong on the server. Please try again." } });
  const programs = [{ id: 1, name: "Prog A", status: "ACTIVE" }, { id: 9, name: "Old Prog", status: "ARCHIVED" }];
  const institutions = [{ id: 1, name: "Inst A", status: "ACTIVE" }];

  {
    const { ctx, page, H } = await mk();
    // Zeros stay 0; missing optional fields show —; nothing to list.
    H["GET /admin/reports"] = () => ok({ total_programs: 0, total_batches: 0, total_students: 0 });
    H["GET /batches"] = () => ok([]);
    H["GET /users"] = () => ok({ items: [], total: 0, page: 1, limit: 1 });
    H["GET /programs"] = () => ok(programs);
    H["GET /institutions"] = () => ok(institutions);
    await check(`ELAM-179: zeros show 0, missing values show —, empty batches, no failed invites${sfx}`, "", async () => {
      await page.goto(`${BASE}/admin`);
      await vis(page.getByText("No batches yet"));
      await vis(page.getByText(/No failed invites/));
      const v = [];
      for (const [label] of CARDS) v.push(await cardValue(page, label));
      assert(v.join() === "0,0,0,—,—,—", v.join());
      await noSideScroll(page);
      await page.screenshot({ path: `${SHOTS}${tag}-179-dashboard-empty.png`, fullPage: true });
      return `cards ${v.join(" ")}; 'No batches yet'; 'No failed invites'`;
    });
    await check(`ELAM-84: no rows and 0 batches → "No data for this filter"${sfx}`, "", async () => {
      await page.goto(`${BASE}/admin/reports`);
      await vis(page.getByText("No data for this filter"));
      return "empty report → No data for this filter";
    });
    // Older backend: numbers but no `rows` field.
    H["GET /admin/reports"] = () => ok({ total_programs: 2, total_batches: 3, total_students: 40, avg_attendance_pct: 81.25, completion_pct: 50, certification_rate_pct: null });
    await check(`ELAM-84: report without rows → cards shown, breakdown "not available"; server numbers shown as sent${sfx}`, "", async () => {
      await page.goto(`${BASE}/admin/reports`);
      await vis(page.getByText("A breakdown by batch isn't available for this report."));
      const att = await cardValue(page, "average-attendance");
      assert(att === "81.25%", `attendance ${att}`); // CHANGED (Epic 5): exactly as sent (was 81.3%)
      assert((await cardValue(page, "course-completion")) === "50%", "completion 50%");
      assert((await cardValue(page, "certification-rate")) === "—", "certification —");
      return `attendance ${att}, completion 50%, certification —, no breakdown table`;
    });
    // Export: a CSV with odd content type still downloads; a JSON body is refused.
    H["GET /admin/reports/export.csv"] = () => ({ raw: '{"success":false,"message":"oops"}', type: "application/json" });
    await check(`ELAM-85: JSON error body with status 200 → clear error, no download${sfx}`, "", async () => {
      await page.getByTestId("export-csv").click();
      await vis(toast(page, "didn't send a CSV file"), 10000);
      return "JSON body refused";
    });
    H["GET /admin/reports/export.csv"] = () => ({ raw: "batch_code,program\r\nX-1,Prog A\r\n", type: "text/csv" });
    await check(`ELAM-85: real CSV through the API client (with the token)${sfx}`, "", async () => {
      let auth = "";
      const onReq = (r) => { if (r.url().includes("export.csv")) auth = r.headers()["authorization"] ?? ""; };
      page.on("request", onReq);
      const dl = page.waitForEvent("download", { timeout: 10000 });
      await page.getByTestId("export-csv").click();
      const d = await dl;
      page.off("request", onReq);
      assert(auth === "Bearer mock-token-1", `auth header ${auth}`);
      assert((await readDownload(d)).startsWith("batch_code,program"), "content");
      return `${d.suggestedFilename()}; Authorization sent`;
    });
    await ctx.close();
  }
  {
    const { ctx, page, H } = await mk();
    H["GET /admin/reports"] = () => ok({ total_programs: 5, total_batches: 6, total_students: 49, avg_attendance_pct: 70, completion_pct: 60, certification_rate_pct: 40 });
    H["GET /batches"] = () => ok([]);
    H["GET /users"] = err500;
    await check(`ELAM-179: invites section fails on its own with Retry${sfx}`, "", async () => {
      await page.goto(`${BASE}/admin`);
      await vis(page.getByText("Couldn't check invites"), 15000);
      await vis(page.getByTestId("report-cards"));
      H["GET /users"] = () => ok({ items: [], total: 1, page: 1, limit: 1 });
      await page.getByTestId("failed-invites").getByRole("button", { name: "Retry" }).click();
      await vis(page.getByText("1 invite failed"));
      return "invites error + Retry while cards load; Retry → '1 invite failed' (singular)";
    });
    await ctx.close();
  }
}

// =================================================================================================
const run = async (name, fn) => { if (!ONLY || ONLY === name) await fn(); };
await run("admin", () => admin(1280, 800));
await run("admin", () => admin(375, 812));
await run("access", () => access());
await run("states", () => forced(1280, 800));
await run("states", () => forced(375, 812));
await browser.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed`);
console.log(consoleProblems.length ? `Console problems:\n${consoleProblems.join("\n")}` : "No console errors");
writeFileSync(new URL(`./output/admin-dashboard-results${ONLY ? "-" + ONLY : ""}.json`, import.meta.url), JSON.stringify({ results, consoleProblems }, null, 2));
