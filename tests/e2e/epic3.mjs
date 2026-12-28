// Part A (ELAM-91 programs search) + Epic 3 (ELAM-16, 18, 20, 22, 86, 190) — headed Chromium at 1280 and 375 px, MSW on.
// MSW state lives in the page, so page.goto() resets it; checks that depend on earlier changes stay in-app.
// localStorage.mockFail / mockPlaceholders are read by the mock at request time.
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
const ONLY = process.argv[2] ?? ""; // optional filter: "partA", "trainer", "student", "access", "states"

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
    const why = curPage && curPage.url().startsWith("chrome-error://") ? " [browser network interrupted — the computer slept or lost its connection; not an app failure]" : "";
    if (why) results[results.length - 1].evidence += why;
    console.log(`FAIL ${id} — ${String(e.message).replace(/\x1b\[[0-9;]*m/g, "").split("\n").slice(0, 10).join(" | ")}${why}`);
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
// PART A — Programs search (ELAM-91)
async function partA(width, height) {
  const sfx = ` @${width}`;
  const tag = width < 768 ? "m" : "d";
  const { ctx, page } = await newPage(width, height);
  await login(page, "admin@edunet.org", "Admin@123");
  await page.waitForURL(/\/admin$/);
  await page.goto(`${BASE}/admin/programs`);
  const search = page.getByLabel("Search programs");
  const count = page.locator("p[aria-live=polite]").filter({ hasText: / of \d+$/ });
  const rows = () => page.locator("tbody tr").count();
  const countIs = async (re) => { await page.waitForFunction(([re]) => [...document.querySelectorAll("p[aria-live=polite]")].some((p) => new RegExp(re).test(p.textContent)), [re.source], { timeout: 4000 }); };

  await check(`Part A: search box beside the status filter${sfx}`, "", async () => {
    await vis(search);
    await vis(page.getByRole("radiogroup", { name: "Filter programs by status" }));
    await countIs(/^5 of 5$/);
    await noSideScroll(page);
    return `search box + filter, "${await count.innerText()}"`;
  });

  await check(`Part A: searches name, sponsor, branches and template after 300 ms${sfx}`, "", async () => {
    await search.fill("AICTE");
    await sleep(120);
    assert(!new URL(page.url()).searchParams.get("q"), "q set before the 300 ms wait");
    await page.waitForURL(/q=AICTE/, { timeout: 2000 });
    await countIs(/^1 of 5$/);
    const out = ["name/sponsor AICTE → 1"];
    await search.fill("shell"); await countIs(/^2 of 5$/); out.push("sponsor shell → 2");
    await search.fill("Diploma"); await countIs(/^3 of 5$/); out.push("branch Diploma → 3");
    await search.fill("merit"); await countIs(/^1 of 5$/); out.push("template Merit → 1");
    assert((await rows()) === 1, "rows don't match count");
    await search.fill("cert-cobranded"); await countIs(/^1 of 5$/); out.push("template id → 1");
    return out.join("; ");
  });

  await check(`Part A: works with the Active/Archived filter${sfx}`, "", async () => {
    await search.fill("edunet foundation");
    await countIs(/^4 of 5$/);
    await page.getByRole("radio", { name: /^Archived/ }).click();
    await countIs(/^1 of 5$/);
    await vis(page.getByRole("cell", { name: /Faculty Development Program 2024/ }));
    assert(/status=archived/.test(page.url()) && /q=edunet/.test(page.url()), page.url());
    return `"edunet foundation" 4 of 5 → + Archived 1 of 5; URL ${new URL(page.url()).search}`;
  });

  await check(`Part A: "No programs match" empty state and Clear${sfx}`, "", async () => {
    await page.getByRole("radio", { name: /^All/ }).click();
    await search.fill("zzzz");
    await vis(page.getByText("No programs match"));
    await countIs(/^0 of 5$/);
    await page.screenshot({ path: `${SHOTS}${tag}-e3-programs-nomatch.png`, fullPage: true });
    await page.getByRole("button", { name: "Clear filters" }).click();
    await countIs(/^5 of 5$/);
    assert((await search.inputValue()) === "", "search not cleared");
    assert(new URL(page.url()).search === "", `URL not cleared: ${page.url()}`);
    await search.fill("shell");
    await countIs(/^2 of 5$/);
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await countIs(/^5 of 5$/);
    return "empty state + Clear filters + toolbar Clear reset search, status and URL";
  });

  await check(`Part A: search and filter kept in the URL${sfx}`, "", async () => {
    await page.goto(`${BASE}/admin/programs?q=shell&status=active`);
    await countIs(/^2 of 5$/);
    assert((await search.inputValue()) === "shell", "search not restored");
    assert((await page.getByRole("radio", { name: /^Active/ }).getAttribute("aria-checked")) === "true", "status not restored");
    await page.screenshot({ path: `${SHOTS}${tag}-e3-programs-url.png`, fullPage: true });
    return "?q=shell&status=active restored after reload: 2 of 5";
  });
  await ctx.close();
}

// =================================================================================================
// TRAINER
async function trainer(width, height) {
  const sfx = ` @${width}`;
  const tag = width < 768 ? "m" : "d";
  const shot = (page, name) => page.screenshot({ path: `${SHOTS}${tag}-e3-${name}.png`, fullPage: true });
  const { ctx, page } = await newPage(width, height);
  const batchReq = track(page, "GET", /^\/api\/trainer\/batches$/);
  const sumReq = track(page, "GET", /^\/api\/trainer\/dashboard\/summary$/);
  await loginTrainer(page);

  // ---------- ELAM-16 Trainer dashboard ----------
  await check(`ELAM-53: dashboard layout and nav${sfx}`, "", async () => {
    await vis(page.getByRole("heading", { level: 1, name: "Dashboard" }));
    await vis(page.getByRole("heading", { name: "Assigned batches" }));
    const labels = await navLabels(page);
    for (const l of ["Dashboard", "Attendance", "Attendance summary", "Question bank"]) assert(labels.includes(l), `nav missing ${l}: ${labels}`);
    await until(() => back(page).isDisabled(), "Back should be disabled on /trainer");
    await noSideScroll(page);
    return `h1 Dashboard; nav ${labels.join(", ")}; Back disabled`;
  });

  await check(`ELAM-201: summary cards${sfx}`, "", async () => {
    await vis(page.getByTestId("summary-total-assigned"));
    const v = { total: await cardValue(page, "total-assigned"), active: await cardValue(page, "active"), closed: await cardValue(page, "closed"), students: await cardValue(page, "enrolled-students") };
    assert(v.total === "4" && v.active === "3" && v.closed === "1" && v.students === "49", JSON.stringify(v)); // Epic 4: + S4FA-2026-001 (was 3 / 2 / 1; its students are already in S4F-2026-001, so 49 stays)
    return `Total assigned ${v.total}, Active ${v.active}, Closed ${v.closed}, Enrolled students ${v.students} (server values)`;
  });

  await check(`ELAM-54: batch list with quick links${sfx}`, "", async () => {
    const scope = isMobile(page) ? page.getByTestId("trainer-batch") : page.locator("tbody tr");
    await vis(scope);
    const n = await scope.count();
    assert(n === 4, `expected 4 batches, got ${n}`); // Epic 4: + S4FA-2026-001 (was 3)
    const text = (await scope.allInnerTexts()).join(" | ");
    for (const c of ["S4F-2026-001", "S4F-2026-003", "AICTE-2025-004", "S4FA-2026-001", "Active", "Closed", "Government College of Engineering, Nagpur", "Digital Skills Starter"]) assert(text.includes(c), `missing ${c}`);
    assert(!text.includes("S4F-2025-007") && !text.includes("S4F-2026-002"), "shows another trainer's batch");
    for (const l of ["Attendance", "Attendance summary", "Question bank"]) await vis(page.getByRole("link", { name: `${l} for S4F-2026-001` }));
    await shot(page, "trainer-dashboard");
    await page.getByRole("link", { name: "Question bank for S4F-2026-003" }).click();
    await page.waitForURL(/\/trainer\/batches\/106\/questions$/);
    await until(async () => !(await back(page).isDisabled()), "Back should be enabled");
    await back(page).click();
    await page.waitForURL(/\/trainer$/);
    return `4 own batches (3 Active, 1 Closed), no other trainers' batches; links work; Back returns to /trainer`;
  });

  await check(`ELAM-202: dashboard APIs${sfx}`, "", async () => {
    assert(batchReq.count >= 1 && sumReq.count >= 1, `batches ${batchReq.count}, summary ${sumReq.count}`);
    const r = await apiFetch(page, "GET", "/trainer/dashboard/summary");
    assert(JSON.stringify(Object.keys(r.json.data).sort()) === JSON.stringify(["active_batches", "closed_batches", "total_batches", "total_students"]), JSON.stringify(r.json.data));
    return `GET /api/trainer/batches ×${batchReq.count}, GET /api/trainer/dashboard/summary ×${sumReq.count}; summary ${JSON.stringify(r.json.data)}`;
  });

  await check(`ELAM-203: skeletons and separate failures with Retry${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer`);
    await vis(page.getByTestId("summary-total-assigned"));
    const s = await seen(page);
    assert(s.includes("Loading summary…") && s.includes("Loading your batches…"), `skeletons seen: ${s}`);
    await setLS(page, "mockFail", "trainer-summary");
    await page.goto(`${BASE}/trainer`);
    await vis(page.getByText("Couldn't load your summary"), 15000);
    await vis(page.getByRole("link", { name: "Attendance for S4F-2026-001" }));
    await shot(page, "trainer-dashboard-summary-failed");
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByTestId("summary-total-assigned"), 10000);
    await setLS(page, "mockFail", "trainer-batches");
    await page.goto(`${BASE}/trainer`);
    await vis(page.getByText("Couldn't load your batches"), 15000);
    assert((await cardValue(page, "total-assigned")) === "4", "cards should still load"); // Epic 4 (was 3)
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByRole("link", { name: "Attendance for S4F-2026-001" }), 10000);
    return "both skeletons shown; summary failure keeps the list; list failure keeps the cards; Retry recovers each";
  });

  // ---------- ELAM-22 Attendance ----------
  await page.goto(`${BASE}/trainer/batches/101/attendance`);
  const sessionList = page.getByRole("list", { name: "Sessions" });
  const panel = page.getByTestId("session-panel");
  const counts = page.getByTestId("attendance-counts");

  await check(`ELAM-66: attendance layout${sfx}`, "", async () => {
    await vis(page.getByRole("heading", { level: 1, name: "Attendance" }));
    await vis(page.getByRole("heading", { name: "New session" }));
    await vis(page.getByRole("heading", { name: "Sessions" }));
    await vis(sessionList);
    await vis(page.getByText("Pick a session"));
    await noSideScroll(page);
    await shot(page, "attendance-empty");
    return "picker, New session form, Sessions list, 'Pick a session' panel";
  });

  await check(`ELAM-67: batch picker, sessions newest first, new session form${sfx}`, "", async () => {
    const picker = page.getByLabel("Batch", { exact: true });
    const opts = await picker.locator("option").allInnerTexts();
    assert(opts.length === 4 && opts.some((o) => o.includes("S4F-2026-001 · Skills4Future — Foundation Course")), `options: ${opts}`);
    const items = await sessionList.getByRole("button").allInnerTexts();
    assert(items.length === 8 && items[0].includes("Capstone project kick-off") && items[7].includes("Orientation"), `order: ${items[0]} … ${items.at(-1)}`);
    const date = page.getByLabel("Date");
    assert((await date.inputValue()) === todayIso(), `default date ${await date.inputValue()}`);
    assert((await date.getAttribute("max")) === todayIso(), "max not today");
    assert((await page.getByLabel("Topic").getAttribute("maxlength")) === "200", "topic maxlength");
    // future date + empty topic
    await date.fill("2099-01-01");
    await page.getByRole("button", { name: "Create session" }).click();
    await vis(page.getByText("The date can't be in the future"));
    await vis(page.getByText("Enter the topic"));
    await date.fill(todayIso());
    await page.getByLabel("Topic").fill("   ");
    await page.getByRole("button", { name: "Create session" }).click();
    await vis(page.getByText("Enter the topic"));
    // create
    const posts = track(page, "POST", /^\/api\/batches\/101\/attendance$/);
    await page.getByLabel("Topic").fill("Revision and doubts");
    await page.getByRole("button", { name: "Create session" }).dblclick();
    await vis(toast(page, "created"));
    await page.waitForURL(/session=\d+/);
    await vis(panel.getByRole("heading", { name: new RegExp(new Date().getFullYear()) }));
    await vis(panel.getByText("Revision and doubts"));
    posts.stop();
    assert(posts.count === 1, `${posts.count} POSTs`);
    // picker changes URL
    await picker.selectOption({ label: "S4F-2026-003 · Skills4Future — Foundation Course" });
    await page.waitForURL(/\/trainer\/batches\/106\/attendance$/);
    await until(async () => (await sessionList.getByRole("button").count()) === 4, "106 should list 4 sessions");
    const s106 = await sessionList.getByRole("button").allInnerTexts();
    assert(s106[0].includes("Filling online forms") && s106[3].includes("Getting started with computers"), `106 order: ${s106.join(" / ")}`);
    await page.goBack();
    await page.waitForURL(/\/batches\/101\/attendance/);
    return `3 own batches in picker; 8 sessions newest first; date defaults to today (max today); future/blank errors; created once on double-click → ?session=; picker → /batches/106/attendance (4 sessions, newest first)`;
  });

  await check(`ELAM-224: student list, search and counts${sfx}`, "", async () => {
    await sessionList.getByRole("button", { name: /Capstone project kick-off/ }).click();
    await page.waitForURL(/session=/);
    // Epic 5 run: wait for the selected session to finish loading (the panel can briefly re-render after the URL changes)
    await page.waitForLoadState("networkidle");
    // Solo-permission run: rows must stay at 42 for a full second (the previous session's rows can show first, then reload).
    { let since = 0; await until(async () => { const ok42 = (await panel.getByTestId("attendance-row").count()) === 42; since = ok42 ? (since || Date.now()) : 0; return ok42 && Date.now() - since >= 1000; }, "rows 42 (stable)", 10000); }
    const n = await panel.getByTestId("attendance-row").count();
    assert(n === 42, `rows ${n}`);
    await vis(panel.getByText("student@edunet.org"));
    const c = await counts.innerText();
    assert(/Present \d+/.test(c) && /Absent \d+/.test(c) && /Not marked [1-9]\d*/.test(c), c);
    await panel.getByLabel("Search students").fill("priya");
    await until(async () => (await panel.getByTestId("attendance-row").count()) === 1, "search by name");
    await panel.getByLabel("Search students").fill("students.example.in");
    await until(async () => (await panel.getByTestId("attendance-row").count()) === 41, "search by email");
    await panel.getByLabel("Search students").fill("nobody-here");
    await vis(panel.getByText("No students match."));
    await panel.getByLabel("Search students").fill("");
    await noSideScroll(page);
    await shot(page, "attendance-session");
    return `42 students with name, email, status; counts "${c.replace(/\s+/g, " ")}"; search by name/email`;
  });

  await check(`ELAM-225: mark, mark all, save once, unsaved warning, reopen and update${sfx}`, "", async () => {
    const buClean = await page.evaluate(() => window.__bu);
    await panel.getByRole("button", { name: "Mark all present" }).click();
    await page.waitForFunction(() => /Present 42/.test(document.querySelector("[data-testid=attendance-counts]")?.textContent ?? ""));
    await panel.getByRole("button", { name: "Mark all absent" }).click();
    await page.waitForFunction(() => /Absent 42/.test(document.querySelector("[data-testid=attendance-counts]")?.textContent ?? ""));
    await panel.getByRole("button", { name: "Mark all present" }).click();
    const priya = panel.getByRole("group", { name: "Attendance for Priya Student" });
    await priya.getByRole("button", { name: "Absent" }).click();
    assert((await priya.getByRole("button", { name: "Absent" }).getAttribute("aria-pressed")) === "true", "toggle not pressed");
    await vis(panel.getByTestId("unsaved-note"));
    // beforeunload is armed while dirty
    const buDirty = await page.evaluate(() => window.__bu);
    assert(buDirty === buClean + 1, `beforeunload not armed (${buClean} → ${buDirty})`);
    // switching sessions asks first
    await sessionList.getByRole("button", { name: /Waste management/ }).click();
    await vis(dialog(page).getByRole("heading", { name: "Leave without saving?" }));
    await shot(page, "attendance-unsaved");
    await dialog(page).getByRole("button", { name: "Stay and save" }).click();
    await gone(dialog(page));
    assert(/Revision|Capstone/.test(await panel.innerText()), "should have stayed");
    // leaving the page asks too
    const leaveDlg = page.getByRole("dialog", { name: "Leave without saving?" });
    if (isMobile(page)) {
      await page.getByRole("button", { name: "Open menu" }).click();
      await dialog(page).getByRole("link", { name: "Dashboard", exact: true }).click();
    } else {
      await page.locator("aside").getByRole("link", { name: "Dashboard", exact: true }).click();
    }
    await vis(leaveDlg);
    await leaveDlg.getByRole("button", { name: "Stay and save" }).click();
    await gone(leaveDlg);
    if (await dialog(page).count()) { await page.keyboard.press("Escape"); await dialog(page).first().waitFor({ state: "detached" }); }
    assert(/\/batches\/101\/attendance/.test(page.url()), "left the page");
    // save (double click → one PUT)
    const puts = track(page, "PUT", /^\/api\/attendance-sessions\/\d+$/);
    await panel.getByRole("button", { name: "Save attendance" }).dblclick();
    await vis(panel.getByRole("button", { name: "Saving…" }), 3000);
    await vis(toast(page, "Attendance saved"));
    await gone(panel.getByTestId("unsaved-note"));
    puts.stop();
    assert(puts.count === 1, `${puts.count} PUTs`);
    const after = await counts.innerText();
    assert(/Present 41/.test(after) && /Absent 1/.test(after) && /Not marked 0/.test(after), after);
    // reopen an earlier session, change, leave without saving, then update for real
    await sessionList.getByRole("button", { name: /Waste management/ }).click();
    await vis(panel.getByRole("heading", { name: "17 Nov 2026" }));
    await vis(panel.getByTestId("attendance-row"));
    const priya2 = panel.getByRole("group", { name: "Attendance for Priya Student" });
    await vis(priya2);
    const before = await priya2.getByRole("button", { name: "Present" }).getAttribute("aria-pressed");
    await priya2.getByRole("button", { name: before === "true" ? "Absent" : "Present" }).click();
    await sessionList.getByRole("button", { name: /Water conservation/ }).click();
    await dialog(page).getByRole("button", { name: "Leave without saving" }).click();
    await vis(panel.getByText("Water conservation"));
    await sessionList.getByRole("button", { name: /Waste management/ }).click();
    await vis(panel.getByText("Waste management"));
    assert((await panel.getByRole("group", { name: "Attendance for Priya Student" }).getByRole("button", { name: "Present" }).getAttribute("aria-pressed")) === before, "discarded change was kept");
    await panel.getByRole("group", { name: "Attendance for Priya Student" }).getByRole("button", { name: "Absent" }).click();
    await vis(panel.getByTestId("unsaved-note"));
    await panel.getByRole("button", { name: "Save attendance" }).click();
    await gone(panel.getByTestId("unsaved-note"));
    await sessionList.getByRole("button", { name: /Water conservation/ }).click();
    await vis(panel.getByText("Water conservation"));
    await sessionList.getByRole("button", { name: /Waste management/ }).click();
    await vis(panel.getByText("Waste management"));
    await page.waitForFunction(() => document.querySelector('[aria-label="Attendance for Priya Student"] button[aria-pressed=true]')?.textContent === "Absent", null, { timeout: 5000 });
    return `mark all present/absent; toggles aria-pressed; unsaved note + beforeunload; Leave dialog on session switch and nav (Stay keeps); 1 PUT on double-click, "Saving…", toast; counts 41/1/0; earlier session reopened, discard works, update saved`;
  });

  await check(`ELAM-226: APIs, duplicate session and closed batch read-only${sfx}`, "", async () => {
    await page.getByLabel("Date").fill("2026-11-10");
    await page.getByLabel("Topic").fill("Duplicate try");
    await page.getByRole("button", { name: "Create session" }).click();
    await vis(page.getByText("A session already exists for this date"));
    await shot(page, "attendance-duplicate");
    await page.getByRole("button", { name: "Open it" }).click();
    await vis(panel.getByText("Water conservation"));
    const dup = await apiFetch(page, "POST", "/batches/101/attendance", { date: "2026-11-10", topic: "x" });
    assert(dup.status === 409 && dup.json.error_code === "DUPLICATE_SESSION" && dup.json.details.session_id, JSON.stringify(dup));
    const list = await apiFetch(page, "GET", "/batches/101/attendance");
    const one = await apiFetch(page, "GET", `/attendance-sessions/${list.json.data[0].id}`);
    assert(one.json.data.students.length === 42 && "status" in one.json.data.students[0], "detail shape");
    // closed batch
    await page.getByLabel("Batch", { exact: true }).selectOption({ label: "AICTE-2025-004 · AICTE Green Skills 2025" });
    await page.waitForURL(/\/batches\/102\/attendance$/);
    await vis(page.getByTestId("closed-note"));
    assert(await page.getByRole("button", { name: "Create session" }).isDisabled(), "create should be disabled");
    await sessionList.getByRole("button").first().click();
    await vis(panel.getByTestId("attendance-row"));
    assert(await panel.getByRole("button", { name: "Mark all present" }).isDisabled(), "mark all should be disabled");
    assert(await panel.getByTestId("attendance-row").first().getByRole("button", { name: "Present" }).isDisabled(), "toggle should be disabled");
    assert(await panel.getByRole("button", { name: "Save attendance" }).isDisabled(), "save should be disabled");
    const put = await apiFetch(page, "PUT", `/attendance-sessions/${new URL(page.url()).searchParams.get("session")}`, { records: [] });
    assert(put.status === 409 && put.json.error_code === "BATCH_CLOSED", JSON.stringify(put.json));
    await shot(page, "attendance-closed");
    return `duplicate → "A session already exists for this date" + Open it; API 409 DUPLICATE_SESSION with session_id; list/detail shapes; closed batch: note, all controls disabled, PUT → 409 BATCH_CLOSED`;
  });

  await check(`ELAM-227: attendance states${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer/batches/101/attendance`);
    await vis(sessionList);
    assert((await seen(page)).includes("Loading sessions…"), "no sessions skeleton");
    await setLS(page, "mockFail", "sessions");
    await page.goto(`${BASE}/trainer/batches/101/attendance`);
    await vis(page.getByText("Couldn't load sessions"), 15000);
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(sessionList, 10000);
    await setLS(page, "mockFail", "session");
    await sessionList.getByRole("button").first().click();
    await vis(page.getByText("Couldn't load this session"), 15000);
    await setLS(page, "mockFail", "save-attendance");
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(panel.getByTestId("attendance-row"), 10000);
    await panel.getByRole("button", { name: "Mark all absent" }).click();
    await panel.getByRole("button", { name: "Save attendance" }).click();
    await vis(toast(page, "Something went wrong"), 15000);
    await vis(panel.getByTestId("unsaved-note"));
    await setLS(page, "mockFail", null);
    await page.goto(`${BASE}/trainer/batches/103/attendance`);
    await vis(page.getByTestId("batch-no-access"));
    await vis(page.getByText("You don't have access to this batch"));
    await shot(page, "attendance-no-access");
    await page.goto(`${BASE}/trainer/batches/999/attendance`);
    await vis(page.getByTestId("batch-not-found"));
    await noSideScroll(page);
    return "skeleton; list error + Retry; session error + Retry; save error toast keeps marks (empty sessions: see forced states); 103 → no access; 999 → not found";
  });

  // ---------- ELAM-86 Attendance summary (trainer) ----------
  await page.goto(`${BASE}/trainer/batches/101/attendance-summary`);
  const sRows = page.getByTestId("summary-row");

  await check(`ELAM-232: attendance summary layout${sfx}`, "", async () => {
    await vis(page.getByRole("heading", { level: 1, name: "Attendance summary" }));
    await vis(sRows);
    await vis(page.getByLabel("Batch", { exact: true }));
    await noSideScroll(page);
    await shot(page, "summary");
    return "h1, batch picker + info, totals, students table";
  });

  await check(`ELAM-233: batch totals${sfx}`, "", async () => {
    const sessions = await cardValue(page, "sessions");
    const avg = await cardValue(page, "average-attendance");
    const meets = Number(await cardValue(page, "meets-requirement"));
    const below = Number(await cardValue(page, "below-requirement"));
    const notEval = Number(await cardValue(page, "not-evaluated"));
    const api = (await apiFetch(page, "GET", "/batches/101/attendance-summary")).json.data;
    assert(sessions === String(api.total_sessions) && sessions === "8", `sessions ${sessions}`);
    assert(avg === `${api.average_attendance_pct}%`, `avg ${avg} vs ${api.average_attendance_pct}`);
    assert(meets + below + notEval === 42 && notEval === 2, `${meets}/${below}/${notEval}`);
    return `Sessions ${sessions}, average ${avg} (server), meets ${meets}, below ${below}, not evaluated ${notEval}`;
  });

  await check(`ELAM-234: per-student table, sortable by %${sfx}`, "", async () => {
    assert((await sRows.count()) === 42, "42 rows");
    const priya = sRows.filter({ hasText: "Priya Student" });
    const t = (await priya.innerText()).replace(/\s+/g, " ");
    assert(/8 7 1 87\.5%/.test(t), t);
    const sortBtn = page.getByRole("button", { name: /^Attendance/ });
    await sortBtn.click();
    const asc = await page.getByTestId("row-pct").allInnerTexts();
    const nums = asc.filter((x) => x !== "—").map(parseFloat);
    assert(nums.every((n, i) => i === 0 || nums[i - 1] <= n), "not ascending");
    assert(asc.slice(-2).every((x) => x === "—"), "dash rows not last");
    await sortBtn.click();
    const desc = (await page.getByTestId("row-pct").allInnerTexts()).filter((x) => x !== "—").map(parseFloat);
    assert(desc.every((n, i) => i === 0 || desc[i - 1] >= n), "not descending");
    return `42 rows (recorded/present/absent/%); Priya "8 7 1 87.5%"; sorted asc ${nums[0]}%→${nums.at(-1)}% (— last), then desc`;
  });

  await check(`ELAM-235: minimum shown prominently, three eligibility badges${sfx}`, "", async () => {
    await vis(page.getByTestId("min-banner"));
    assert(/75%/.test(await page.getByTestId("min-banner").innerText()), "min not 75%");
    assert((await page.getByTestId("min-pct").innerText()) === "75%", "info min");
    const badge = (t) => page.locator("tbody span", { hasText: new RegExp(`^${t}$`) }).first();
    const cls = { meets: await badge("Meets requirement").getAttribute("class"), below: await badge("Below requirement").getAttribute("class"), ne: await badge("Not evaluated yet").getAttribute("class") };
    assert(/success/.test(cls.meets) && /destructive/.test(cls.below) && /muted/.test(cls.ne), JSON.stringify(cls));
    return "min 75% banner + info; Meets (green), Below (red), Not evaluated yet (grey)";
  });

  await check(`ELAM-236: flagged rows highlighted, "Show flagged only"${sfx}`, "", async () => {
    await page.getByRole("button", { name: /^Attendance/ }).click(); // back to unsorted
    const flagged = page.locator("[data-testid=summary-row][data-flagged]");
    const nf = await flagged.count();
    assert(nf > 0 && /bg-destructive/.test(await flagged.first().getAttribute("class")), "no highlighted rows");
    await page.getByLabel(/Show flagged only/).check();
    await page.waitForURL(/flagged=1/);
    assert((await sRows.count()) === nf && (await flagged.count()) === nf, "filter mismatch");
    const allBelow = (await page.locator("tbody").innerText()).match(/Meets requirement|Not evaluated yet/);
    assert(!allBelow, "non-flagged row in filter");
    await shot(page, "summary-flagged");
    await page.getByLabel(/Show flagged only/).uncheck();
    assert((await sRows.count()) === 42, "unfilter");
    return `${nf} flagged rows highlighted; filter shows only them (?flagged=1); unchecked → 42`;
  });

  await check(`ELAM-237: attendance summary API shapes${sfx}`, "", async () => {
    const t = await apiFetch(page, "GET", "/batches/101/attendance-summary");
    assert(t.status === 200, `trainer status ${t.status}`);
    const d = t.json.data;
    for (const k of ["batch", "min_attendance_pct", "total_sessions", "students"]) assert(k in d, `trainer summary missing ${k}`);
    const row = d.students[0];
    for (const k of ["student_id", "full_name", "email", "present", "absent", "total_recorded", "attendance_pct", "eligibility", "is_flagged"]) assert(k in row, `student row missing ${k}`);
    assert(d.students.some((r) => r.attendance_pct === null && r.eligibility === "NOT_EVALUATED"), "no null % row");
    assert(d.students.every((r) => r.is_flagged === (r.eligibility === "BELOW_REQUIREMENT")), "is_flagged must match BELOW_REQUIREMENT");
    const denied = await apiFetch(page, "GET", "/batches/103/attendance-summary");
    const missing = await apiFetch(page, "GET", "/batches/999/attendance-summary");
    assert(denied.status === 403 && missing.status === 404, `${denied.status} ${missing.status}`);
    return `GET /api/batches/101/attendance-summary: ${Object.keys(d).join(", ")}; row ${Object.keys(row).length} fields; null % → NOT_EVALUATED; 103 → 403, 999 → 404`;
  });

  await check(`ELAM-238: summary states${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer/batches/101/attendance-summary`);
    await vis(sRows);
    const s = await seen(page);
    assert(s.includes("Loading attendance totals…"), `skeleton: ${s}`);
    await setLS(page, "mockFail", "attendance-summary");
    await page.goto(`${BASE}/trainer/batches/101/attendance-summary`);
    await vis(page.getByText("Couldn't load the attendance summary"), 15000);
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(sRows, 10000);
    await page.goto(`${BASE}/trainer/batches/106/attendance-summary`);
    await vis(sRows);
    const a106 = (await apiFetch(page, "GET", "/batches/106/attendance-summary")).json.data;
    assert(a106.total_sessions === 4, `106 sessions ${a106.total_sessions}`);
    const shown106 = await cardValue(page, "average-attendance");
    assert(a106.average_attendance_pct != null && shown106 === `${a106.average_attendance_pct}%`, `106 average ${shown106} vs ${a106.average_attendance_pct}`);
    await page.goto(`${BASE}/trainer/batches/102/attendance-summary`);
    await vis(sRows);
    assert((await page.getByTestId("min-pct").innerText()) === "70%", "AICTE min");
    await page.goto(`${BASE}/trainer/batches/103/attendance-summary`);
    await vis(page.getByTestId("batch-no-access"));
    return "skeleton; error + Retry; 106 → 4 sessions, average = API (empty state: see forced states); AICTE min 70%; 103 → no access";
  });

  // ---------- ELAM-190 Question bank ----------
  await page.goto(`${BASE}/trainer/batches/101/questions`);
  const items = page.getByTestId("question-item");

  await check(`ELAM-247: question bank layout${sfx}`, "", async () => {
    await vis(page.getByRole("heading", { level: 1, name: "Question bank" }));
    await vis(items);
    assert((await page.getByTestId("question-count").innerText()) === "8", "count");
    await vis(page.getByRole("heading", { name: "Add a question" }));
    await noSideScroll(page);
    await shot(page, "questions");
    return "batch info with count 8, form, list";
  });

  await check(`ELAM-249: list with correct option, newest first, search${sfx}`, "", async () => {
    assert((await items.count()) === 8, "8 items");
    assert(/least energy for lighting/.test(await items.first().innerText()), "newest first");
    assert((await page.locator("[data-correct]").count()) === 8, "one correct per question");
    assert(/LED bulb/.test(await items.first().locator("[data-correct]").innerText()), "correct option C");
    await page.getByLabel("Search questions").fill("greenhouse");
    await page.waitForFunction(() => document.querySelectorAll("[data-testid=question-item]").length === 1, null, { timeout: 5000 });
    await vis(page.getByText("(1 of 8)"));
    await page.getByLabel("Search questions").fill("zzz");
    await vis(page.getByText("No questions match"));
    await page.getByRole("button", { name: "Clear search" }).click();
    assert((await items.count()) === 8, "cleared");
    return "8 newest first; correct option marked; search 'greenhouse' → 1 of 8; no-match + Clear";
  });

  await check(`ELAM-248: question form fields${sfx}`, "", async () => {
    for (const l of ["Question", "Option A", "Option B", "Option C", "Option D"]) await vis(page.getByLabel(l, { exact: true }));
    assert((await page.getByRole("radio").count()) === 4, "4 radios");
    return "question text, options A–D, correct-option radio A–D";
  });

  await check(`ELAM-250: validation, trimming, server error keeps data, no double submit${sfx}`, "", async () => {
    await page.getByRole("button", { name: "Add question" }).click();
    for (const m of ["Enter the question", "Enter option A", "Enter option B", "Enter option C", "Enter option D", "Choose the correct option"]) await vis(page.getByText(m));
    await page.getByLabel("Question", { exact: true }).fill("   ");
    await page.getByRole("button", { name: "Add question" }).click();
    await vis(page.getByText("Enter the question"));
    await shot(page, "questions-errors");
    await page.getByLabel("Question", { exact: true }).fill("  Which device stores solar power for the night?  ");
    await page.getByLabel("Option A", { exact: true }).fill(" Battery ");
    await page.getByLabel("Option B", { exact: true }).fill("Fan");
    await page.getByLabel("Option C", { exact: true }).fill("Switch");
    await page.getByLabel("Option D", { exact: true }).fill("Bulb");
    await page.getByRole("radio").first().check();
    await setLS(page, "mockFail", "create-question");
    await page.getByRole("button", { name: "Add question" }).click();
    await vis(page.getByText("Something went wrong on the server"), 15000);
    assert((await page.getByLabel("Option A", { exact: true }).inputValue()) === " Battery ", "data lost on error");
    await setLS(page, "mockFail", null);
    const posts = track(page, "POST", /^\/api\/batches\/101\/questions$/);
    let body;
    page.once("request", (r) => { if (r.method() === "POST" && /questions$/.test(r.url())) body = r.postDataJSON(); });
    await page.getByRole("button", { name: "Add question" }).dblclick();
    await vis(toast(page, "Question added"));
    posts.stop();
    assert(posts.count === 1, `${posts.count} POSTs`);
    assert(body?.question_text === "Which device stores solar power for the night?" && body.option_a === "Battery", JSON.stringify(body));
    assert((await page.getByLabel("Question", { exact: true }).inputValue()) === "", "form not reset");
    return "6 required errors; whitespace rejected; server error keeps typed data; 1 POST on double-click with trimmed values; form resets";
  });

  await check(`ELAM-249: new question appears immediately${sfx}`, "", async () => {
    assert(/stores solar power/.test(await items.first().innerText()), "not at top");
    assert((await items.count()) === 9 && (await page.getByTestId("question-count").innerText()) === "9", "count 9");
    return "new question on top, count 9";
  });

  await check(`ELAM-251: question APIs${sfx}`, "", async () => {
    const bad = await apiFetch(page, "POST", "/batches/101/questions", { question_text: "Q", option_a: "a", option_b: "b", option_c: "c", correct_option: "A" });
    assert(bad.status === 400 && bad.json.error_code === "VALIDATION_ERROR" && bad.json.details.fields.option_d, JSON.stringify(bad.json));
    const list = await apiFetch(page, "GET", "/batches/101/questions");
    assert(list.status === 200 && list.json.data.length === 9, "GET");
    return "POST missing option_d → 400 VALIDATION_ERROR (fields.option_d); GET returns 9";
  });

  await check(`ELAM-252: question bank states${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer/batches/106/questions`);
    await vis(items);
    await until(async () => (await items.count()) === 6, "106 should have 6 questions");
    assert((await seen(page)).includes("Loading questions…"), "skeleton");
    await setLS(page, "mockFail", "questions");
    await page.goto(`${BASE}/trainer/batches/101/questions`);
    await vis(page.getByText("Couldn't load questions"), 15000);
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(items, 10000);
    await page.goto(`${BASE}/trainer/batches/102/questions`);
    await vis(page.getByText("Questions can be viewed but not added."));
    assert(await page.getByRole("button", { name: "Add question" }).isDisabled(), "closed should disable");
    await page.goto(`${BASE}/trainer/batches/105/questions`);
    await vis(page.getByTestId("batch-no-access"));
    return "106 → 6 questions (empty state: see forced states); skeleton; error + Retry; closed batch read-only; 105 → no access";
  });

  await check(`Trainer: menu highlights the per-batch page; phone menu closes before the leave dialog${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer/batches/101/attendance`);
    await vis(page.getByRole("list", { name: "Sessions" }));
    const menuLink = async (label) => {
      if (isMobile(page)) {
        await page.getByRole("button", { name: "Open menu" }).click();
        const v = await dialog(page).getByRole("link", { name: label, exact: true }).getAttribute("aria-current");
        return v;
      }
      return page.locator("aside").getByRole("link", { name: label, exact: true }).getAttribute("aria-current");
    };
    assert((await menuLink("Attendance")) === "page", "Attendance not marked current");
    if (isMobile(page)) { await page.keyboard.press("Escape"); await dialog(page).first().waitFor({ state: "detached" }); }
    await page.getByRole("list", { name: "Sessions" }).getByRole("button").first().click();
    await vis(page.getByTestId("session-panel").getByTestId("attendance-row"));
    await page.getByTestId("session-panel").getByRole("button", { name: "Mark all absent" }).click();
    if (isMobile(page)) {
      await page.getByRole("button", { name: "Open menu" }).click();
      await dialog(page).getByRole("link", { name: "Dashboard", exact: true }).click();
    } else {
      await page.locator("aside").getByRole("link", { name: "Dashboard", exact: true }).click();
    }
    const leave = page.getByRole("dialog", { name: "Leave without saving?" });
    await vis(leave);
    assert((await page.getByRole("dialog").count()) === 1, "phone menu still open behind the leave dialog");
    await leave.getByRole("button", { name: "Leave without saving" }).click();
    await page.waitForURL(/\/trainer$/);
    await page.goto(`${BASE}/trainer/batches/106/questions`);
    await vis(page.getByRole("heading", { level: 1, name: "Question bank" }));
    assert((await menuLink("Question bank")) === "page", "Question bank not marked current");
    if (isMobile(page)) { await page.keyboard.press("Escape"); await dialog(page).first().waitFor({ state: "detached" }); }
    return "Attendance / Question bank marked current (aria-current=page) on per-batch pages; only the leave dialog is open (menu closed)";
  });

  await check(`Trainer: every page reachable from the menu, Back works${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer`);
    await vis(page.getByTestId("summary-total-assigned"));
    const out = [];
    for (const [label, re] of [["Attendance", /\/batches\/101\/attendance$/], ["Attendance summary", /\/batches\/101\/attendance-summary$/], ["Question bank", /\/batches\/101\/questions$/], ["Dashboard", /\/trainer$/]]) {
      await navTo(page, label);
      await page.waitForURL(re);
      await noSideScroll(page);
      out.push(`${label} → ${new URL(page.url()).pathname}`);
    }
    await page.waitForFunction(() => document.querySelector("button[aria-label='Back'], button:has(> span)") !== null);
    await back(page).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Back/.test(b.textContent + (b.getAttribute("aria-label") ?? "")) && b.disabled), null, { timeout: 5000 });
    await navTo(page, "Question bank");
    await page.waitForURL(/questions$/);
    await back(page).click();
    await page.waitForURL(/\/trainer$/);
    return out.join("; ") + "; Back returns to dashboard";
  });
  await ctx.close();
}

// =================================================================================================
// STUDENT
async function student(width, height) {
  const sfx = ` @${width}`;
  const tag = width < 768 ? "m" : "d";
  const shot = (page, name) => page.screenshot({ path: `${SHOTS}${tag}-e3-${name}.png`, fullPage: true });
  const { ctx, page } = await newPage(width, height);
  const enrReq = track(page, "GET", /^\/api\/student\/enrollments$/);
  const sumReq = track(page, "GET", /^\/api\/student\/dashboard\/summary$/);
  const testsReq = track(page, "GET", /^\/api\/student\/tests$/);
  await loginStudent(page);
  const enr = page.getByTestId("enrollment");
  const card = (code) => enr.filter({ hasText: code });

  // ---------- ELAM-18 Student dashboard ----------
  await check(`ELAM-57: dashboard layout with sections${sfx}`, "", async () => {
    await vis(page.getByRole("heading", { level: 1, name: "Dashboard" }));
    for (const h of ["My batches", "Upcoming tests", "Certificates"]) await vis(page.getByRole("heading", { name: h }));
    const labels = await navLabels(page);
    assert(labels.includes("Dashboard"), labels.join());
    await until(() => back(page).isDisabled(), "Back disabled on /student");
    await vis(enr);
    await noSideScroll(page);
    await shot(page, "student-dashboard");
    return "h1 Dashboard; sections My batches / Upcoming tests / Certificates; nav Dashboard; Back disabled";
  });

  await check(`ELAM-59: summary cards${sfx}`, "", async () => {
    const v = [await cardValue(page, "programs"), await cardValue(page, "batches"), await cardValue(page, "active"), await cardValue(page, "closed")];
    assert(v.join() === "4,7,3,4", v.join()); // Epic 4: Priya in S4FA-2026-001 (was 2,3,2,1); Epic 5: + FDP-2024-001, S4F-2025-008, S4F-2025-009 (was 3,4,3,1)
    return `Programs 4, Batches 7, Active 3, Closed 4`;
  });

  await check(`ELAM-58: enrollments grouped by program with buttons${sfx}`, "", async () => {
    const groups = await page.getByTestId("program-group").locator("h3").allInnerTexts();
    assert(groups.length === 4 && groups.includes("Skills4Future — Foundation Course") && groups.includes("AICTE Green Skills 2025") && groups.includes("Skills4Future — Advanced Course") && groups.includes("Faculty Development Program 2024"), groups.join()); // Epic 4 (was 2 groups); Epic 5: + FDP (was 3)
    assert((await enr.count()) === 7, "7 batches"); // Epic 4 (was 3); Epic 5: + FDP-2024-001, S4F-2025-008, S4F-2025-009 (was 4)
    await vis(page.getByRole("link", { name: "Continue learning in S4F-2026-003" }));
    await vis(page.getByRole("link", { name: "My attendance in AICTE-2025-004" }));
    assert(/Government College of Engineering, Nagpur/.test(await card("S4F-2026-001").innerText()), "batch info");
    return `4 program groups, 7 batch cards with course, institution, dates, status and both buttons`;
  });

  await check(`ELAM-208: progress, attendance vs minimum, eligibility${sfx}`, "", async () => {
    const c1 = (await card("S4F-2026-001").innerText()).replace(/\s+/g, " ");
    const c2 = (await card("AICTE-2025-004").innerText()).replace(/\s+/g, " ");
    const c3 = (await card("S4F-2026-003").innerText()).replace(/\s+/g, " ");
    assert(/33\.3%/.test(c1) && /87\.5% · minimum 75%/.test(c1) && /Meets requirement/.test(c1), c1);
    assert(/Not available yet/.test(c2) && /40% · minimum 70%/.test(c2) && /Below requirement/.test(c2), c2);
    assert(/33\.3%/.test(c3) && /25% · minimum 75%/.test(c3) && /Below requirement/.test(c3), c3);
    assert((await card("S4F-2026-001").getByRole("progressbar").getAttribute("aria-valuenow")) === "33.3", "bar");
    return "001: 33.3% bar, 87.5% vs 75% Meets; 004: progress not available, 40% vs 70% Below; 003: 33.3%, 25% vs 75% Below (Not evaluated: see forced states)";
  });

  await check(`ELAM-209: upcoming tests (real /student/tests) and certificate status${sfx}`, "", async () => {
    const tests = page.getByTestId("test-item");
    await vis(tests);
    // CHANGED (ELAM-275): the dashboard lists Upcoming / Available / Ongoing, mapped from test_status + attempt_status
    // (was: server status UPCOMING or OPEN).
    const label = (t) => (t.attempt_status === "IN_PROGRESS" ? "Ongoing" : t.attempt_status === "SUBMITTED" ? "Completed" : t.test_status === "SCHEDULED" ? "Upcoming" : t.test_status === "OPEN" ? "Available" : "Closed");
    const api = (await apiFetch(page, "GET", "/student/tests")).json.data.filter((t) => ["Upcoming", "Available", "Ongoing"].includes(label(t)));
    await until(async () => (await tests.count()) === api.length, `dashboard should list ${api.length} Upcoming/Available/Ongoing tests`);
    const t = (await tests.allInnerTexts()).join(" | ");
    for (const x of api) assert(t.includes(x.title) && t.includes(x.batch.batch_code), `missing ${x.title}`);
    assert((await tests.getByTestId("test-status-card").count()) === api.length, "each test has a TestStatusCard");
    assert(!/Module 1 quiz/.test(t), "placeholder test still shown");
    assert((await page.getByRole("button", { name: /start/i }).count()) === 0, "Start button on the dashboard");
    await vis(page.getByRole("link", { name: "All my tests" }));
    // CHANGED (Epic 5, ELAM-31): certificates come from each enrollment's `certificate` (placeholder list and the
    // mockPlaceholders switch removed). Full coverage in certification.mjs; here: one item per batch, statuses shown.
    const items = page.getByTestId("certificate-item");
    await until(async () => (await items.count()) === 7, "one certificate item per batch (7)");
    const statuses = await items.evaluateAll((els) => els.map((e) => e.getAttribute("data-status")));
    for (const st of ["ISSUED", "ELIGIBLE", "NOT_ELIGIBLE", "REVOKED", "NONE"]) assert(statuses.includes(st), `no ${st} certificate item`);
    return `${api.length} Upcoming/Available/Ongoing tests = GET /api/student/tests (${api.map((x) => x.title).join(", ")}), each with TestStatusCard + Open link, no Start; certificates: 7 items (${statuses.join(", ")})`;
  });

  await check(`ELAM-210: student dashboard APIs${sfx}`, "", async () => {
    assert(enrReq.count >= 1 && sumReq.count >= 1, "requests");
    const e = (await apiFetch(page, "GET", "/student/enrollments")).json.data[0];
    for (const k of ["batch", "program", "progress_pct", "attendance_pct", "min_attendance_pct", "eligibility"]) assert(k in e, `missing ${k}`);
    const s = (await apiFetch(page, "GET", "/student/dashboard/summary")).json.data;
    for (const k of ["total_programs", "total_batches", "active_batches", "closed_batches"]) assert(k in s, `missing ${k}`);
    assert("certificate" in e, "enrollment missing certificate (Epic 5)"); // CHANGED (Epic 5): certificate per enrollment; summary no longer has `certificates`
    assert(!("upcoming_tests" in s), "summary should no longer carry placeholder upcoming_tests");
    assert(testsReq.count >= 1, "dashboard should call GET /api/student/tests");
    return `GET /api/student/enrollments ×${enrReq.count}, /api/student/dashboard/summary ×${sumReq.count} (no upcoming_tests), /api/student/tests ×${testsReq.count}; all fields present`;
  });

  await check(`ELAM-211: sections fail on their own with Retry${sfx}`, "", async () => {
    assert((await seen(page)).includes("Loading your batches…"), "skeleton");
    // A 500 is retried twice by TanStack Query (with growing delays) before the error shows, so wait for those
    // three responses rather than a fixed time.
    const failedThrice = (path) => {
      let n = 0;
      return page.waitForResponse((r) => new URL(r.url()).pathname === path && r.status() === 500 && ++n === 3, { timeout: 30000 });
    };
    await setLS(page, "mockFail", "student-summary");
    let failed = failedThrice("/api/student/dashboard/summary");
    await page.goto(`${BASE}/student`);
    await failed;
    await vis(page.getByText("Couldn't load your summary"));
    // CHANGED (Epic 5): certificates come from the enrollments, so a summary failure no longer hides them.
    await vis(page.getByTestId("certificate-item"));
    await vis(page.getByTestId("test-item"));
    await vis(enr);
    await shot(page, "student-summary-failed");
    await setLS(page, "mockFail", "student-enrollments");
    await page.getByRole("button", { name: "Retry" }).first().click();
    await vis(page.getByTestId("summary-programs"), 10000);
    failed = failedThrice("/api/student/enrollments");
    await page.goto(`${BASE}/student`);
    await failed;
    await vis(page.getByText("Couldn't load your batches"));
    await vis(page.getByText("Couldn't load your certificates")); // Epic 5: certificates share the enrollments request
    assert((await cardValue(page, "programs")) === "4", "cards still load"); // Epic 5 (was 3)
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).first().click(); // Epic 5: batches and certificates both offer Retry
    await vis(enr, 10000);
    await setLS(page, "mockFail", "tests-list");
    failed = failedThrice("/api/student/tests");
    await page.goto(`${BASE}/student`);
    await failed;
    await vis(page.getByText("Couldn't load your tests"));
    assert((await cardValue(page, "programs")) === "4", "cards still load when tests fail"); // Epic 5 (was 3)
    await vis(enr);
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByTestId("test-item"), 10000);
    return "summary failure → cards error, certificates, tests and batches still shown; enrollments failure → batches and certificates errors; enrollments failure → cards still shown; tests failure → 'Couldn't load your tests' only; Retry recovers";
  });

  // ---------- ELAM-20 Course learning ----------
  await page.getByRole("link", { name: "Continue learning in S4F-2026-003" }).click();
  await page.waitForURL(/\/student\/batches\/106\/learn/);
  const viewer = page.getByTestId("module-viewer");
  const openModules = async () => {
    if (isMobile(page)) {
      const btn = page.getByRole("button", { name: /^Modules · / });
      if ((await btn.getAttribute("aria-expanded")) !== "true") await btn.click();
    }
  };
  const visibleList = () => (isMobile(page) ? page.locator("#module-list-mobile") : page.locator("aside, .lg\\:block").filter({ has: page.getByRole("heading", { name: "Modules" }) }).first());
  const pickModule = async (title) => {
    await openModules();
    await visibleList().getByRole("button", { name: new RegExp(title) }).click();
    await vis(viewer.getByRole("heading", { name: title }));
  };

  await check(`ELAM-62: module list, viewer and progress header${sfx}`, "", async () => {
    await vis(page.getByRole("heading", { level: 1, name: "Digital Skills Starter" }));
    await vis(page.getByTestId("progress-header"));
    await vis(viewer);
    if (isMobile(page)) {
      const btn = page.getByRole("button", { name: /^Modules · 1 of 6/ });
      assert((await btn.getAttribute("aria-expanded")) === "false", "collapsed by default");
      await btn.click();
      await vis(page.locator("#module-list-mobile"));
      await btn.click();
      await gone(page.locator("#module-list-mobile"));
    } else {
      await vis(page.getByRole("heading", { name: "Modules", exact: true }));
    }
    await noSideScroll(page);
    await shot(page, "learn");
    return isMobile(page) ? "collapsible module list (closed by default), viewer, progress header" : "sidebar module list, viewer, progress header";
  });

  await check(`ELAM-63: title, description, modules in order, Prev/Next, ?module=${sfx}`, "", async () => {
    await vis(page.getByText(/Typing, files, safe internet use/));
    await openModules();
    const t = await visibleList().getByTestId("module-item").allInnerTexts();
    assert(t.length === 6 && /Getting started/.test(t[0]) && /Wrap-up/.test(t[5]), t.join(" | "));
    assert(/Completed/.test(t[0]) && /Completed/.test(t[1]) && !/Completed/.test(t[2]), "ticks");
    assert(/^3/.test(t[2].trim()) && /PDF/.test(t[2]), `number/type: ${t[2]}`);
    if (isMobile(page)) await page.getByRole("button", { name: /^Modules · / }).click();
    assert(await page.getByRole("button", { name: "Previous", exact: true }).isDisabled(), "Prev disabled on first");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.waitForURL(/module=52/);
    await vis(viewer.getByRole("heading", { name: "Files and folders handbook" }));
    await page.getByRole("button", { name: "Previous", exact: true }).click();
    await page.waitForURL(/module=51/);
    await page.goto(`${BASE}/student/batches/106/learn?module=54`);
    await vis(viewer.getByRole("heading", { name: "Typing practice" }));
    await vis(viewer.getByText("Module 4"));
    return "description; 6 modules in server order with number, title, type, ticks on 1–2; Prev disabled on first; Next/Prev update ?module=; ?module=54 opens module 4";
  });

  await check(`ELAM-215: material viewer (video, PDF, broken PDF, link, several, none)${sfx}`, "", async () => {
    await pickModule("Getting started with computers");
    const yt = await viewer.locator("iframe").getAttribute("src");
    assert(/^https:\/\/www\.youtube-nocookie\.com\/embed\/aqz-KE-bpKQ$/.test(yt), yt);
    await pickModule("Files and folders handbook");
    const pdf = viewer.getByTestId("material-pdf");
    await page.waitForFunction(() => document.querySelector("[data-testid=material-pdf]")?.getAttribute("data-state") === "ok", null, { timeout: 8000 });
    await vis(pdf.locator("object[type='application/pdf']"));
    const open = pdf.getByRole("link", { name: "Open in new tab" });
    assert((await open.getAttribute("target")) === "_blank" && /noopener/.test(await open.getAttribute("rel")), "open link");
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }), pdf.getByRole("link", { name: "Download" }).click()]);
    const bytes = readFileSync(await dl.path(), "latin1");
    assert(bytes.startsWith("%PDF-1.4"), "not a PDF");
    assert(dl.suggestedFilename() === "Files and folders handbook.pdf", dl.suggestedFilename());
    await shot(page, "learn-pdf");
    await pickModule("Internet safety handout");
    await vis(viewer.getByTestId("pdf-fallback"), 10000);
    await vis(viewer.getByText("We couldn't load this PDF"));
    await vis(viewer.getByRole("link", { name: "Download" }));
    await shot(page, "learn-broken-pdf");
    await pickModule("Typing practice");
    const res = viewer.getByRole("link", { name: "Open resource" });
    assert((await res.getAttribute("rel")) === "noopener noreferrer" && (await res.getAttribute("target")) === "_blank", "resource link attrs");
    await pickModule("Filling online forms");
    await vis(viewer.getByTestId("material-pdf"));
    assert(/player\.vimeo\.com\/video\/76979871/.test(await viewer.getByTestId("material-video").locator("iframe").getAttribute("src")), "vimeo");
    await pickModule("Wrap-up and next steps");
    await vis(viewer.getByText("This module has no learning material yet."));
    await noSideScroll(page);
    return `YouTube → nocookie embed; PDF inline (<object>) + Open in new tab + Download (real %PDF); broken PDF → fallback; plain link → Open resource (noopener noreferrer); module with PDF + Vimeo; empty module message (${dl.suggestedFilename()})`;
  });

  await check(`ELAM-216: mark as complete${sfx}`, "", async () => {
    await pickModule("Getting started with computers");
    await vis(viewer.getByTestId("completed-button"));
    assert(await viewer.getByTestId("completed-button").isDisabled(), "completed should be disabled");
    await pickModule("Internet safety handout");
    const posts = track(page, "POST", /^\/api\/student\/modules\/53\/complete$/);
    await viewer.getByRole("button", { name: "Mark as complete" }).dblclick();
    await vis(viewer.getByRole("button", { name: "Saving…" }), 3000);
    await vis(toast(page, "Module marked as complete"));
    await vis(viewer.getByTestId("completed-button"));
    posts.stop();
    assert(posts.count === 1, `${posts.count} POSTs`);
    const a = await apiFetch(page, "POST", "/student/modules/53/complete");
    const b = await apiFetch(page, "POST", "/student/modules/53/complete");
    assert(a.json.data.progress_pct === 50 && b.json.data.progress_pct === 50 && b.json.data.completed === true, "idempotent");
    await setLS(page, "mockFail", "complete-module");
    await pickModule("Typing practice");
    await viewer.getByRole("button", { name: "Mark as complete" }).click();
    await vis(toast(page, "Something went wrong"), 15000);
    await vis(viewer.getByRole("button", { name: "Mark as complete" }));
    await setLS(page, "mockFail", null);
    return "already-completed shows disabled Completed; double-click → 1 POST, 'Saving…', toast, Completed; repeat POST harmless (50% both); error toast keeps button";
  });

  await check(`ELAM-217: progress from the server, X of Y${sfx}`, "", async () => {
    await page.waitForFunction(() => document.querySelector("[data-testid=progress-pct]")?.textContent === "50%");
    const api = (await apiFetch(page, "GET", "/student/batches/106/course")).json.data;
    const shown = await page.getByTestId("progress-pct").innerText();
    const cnt = await page.getByTestId("progress-count").innerText();
    assert(shown === `${api.progress_pct}%` && /3 of 6 modules completed/.test(cnt), `${shown} ${cnt}`);
    assert((await page.getByRole("progressbar", { name: "Course progress" }).getAttribute("aria-valuenow")) === "50", "bar");
    return `33.3% → ${shown} after completing; "${cnt.replace("· ", "")}" (server completed_count/total_modules)`;
  });

  await check(`ELAM-218: course APIs${sfx}`, "", async () => {
    const r = await apiFetch(page, "GET", "/student/batches/106/course");
    const d = r.json.data;
    for (const k of ["batch", "course", "modules", "progress_pct", "completed_count", "total_modules"]) assert(k in d, `missing ${k}`);
    for (const k of ["id", "title", "sequence_order", "material_type", "material_url", "completed"]) assert(k in d.modules[0], `module missing ${k}`);
    assert(Array.isArray(d.modules[4].materials) && d.modules[4].materials.length === 2, "materials list");
    const c = await apiFetch(page, "POST", "/student/modules/51/complete");
    assert(JSON.stringify(Object.keys(c.json.data).slice(0, 3)) === JSON.stringify(["module_id", "completed", "progress_pct"]), JSON.stringify(c.json.data));
    return "GET course shape incl. materials[]; POST complete → {module_id, completed:true, progress_pct, …}";
  });

  await check(`ELAM-219: course states${sfx}`, "", async () => {
    await page.goto(`${BASE}/student/batches/101/learn`);
    await vis(viewer);
    assert((await seen(page)).includes("Loading course…"), "skeleton");
    await setLS(page, "mockFail", "course");
    await page.goto(`${BASE}/student/batches/101/learn`);
    await vis(page.getByText("Couldn't load this course"), 15000);
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(viewer, 10000);
    await page.goto(`${BASE}/student/batches/102/learn`);
    await vis(page.getByText("This course isn't published yet"));
    await shot(page, "learn-not-published");
    await page.goto(`${BASE}/student/batches/103/learn`);
    await vis(page.getByText("You don't have access to this batch"));
    await page.goto(`${BASE}/student/batches/999/learn`);
    await vis(page.getByText("Batch not found"));
    await noSideScroll(page);
    return "skeleton; error + Retry; draft course → not published; not enrolled → no access; unknown → not found (no modules: forced-state check)";
  });

  // ---------- ELAM-241 Student attendance ----------
  await check(`ELAM-241: student's own attendance${sfx}`, "", async () => {
    await page.goto(`${BASE}/student`);
    await page.getByRole("link", { name: "My attendance in S4F-2026-001" }).click();
    await page.waitForURL(/\/student\/batches\/101\/attendance$/);
    await vis(page.getByRole("heading", { level: 1, name: "My attendance" }));
    assert((await page.getByTestId("my-pct").innerText()) === "87.5%" && (await page.getByTestId("my-min").innerText()) === "75%", "pct/min");
    const v = [await cardValue(page, "sessions-recorded"), await cardValue(page, "present"), await cardValue(page, "absent")];
    assert(v.join() === "8,7,1", v.join());
    await vis(page.getByTestId("my-attendance-banner").getByText("Meets requirement"));
    assert((await page.getByTestId("my-session").count()) === 8, "8 sessions");
    await until(async () => !(await back(page).isDisabled()), "Back enabled");
    await noSideScroll(page);
    await shot(page, "my-attendance");
    await page.goto(`${BASE}/student/batches/102/attendance`);
    await vis(page.getByTestId("my-attendance-banner").getByText("Below requirement"));
    assert((await page.getByTestId("my-pct").innerText()) === "40%", "102 pct");
    await page.goto(`${BASE}/student/batches/106/attendance`);
    await vis(page.getByTestId("my-attendance-banner").getByText("Below requirement"));
    assert((await page.getByTestId("my-pct").innerText()) === "25%", "106 pct");
    assert((await page.getByTestId("my-session").count()) === 4, "106 has 4 sessions");
    await setLS(page, "mockFail", "my-attendance");
    await page.goto(`${BASE}/student/batches/101/attendance`);
    await vis(page.getByText("Couldn't load your attendance"), 15000);
    await setLS(page, "mockFail", null);
    await page.goto(`${BASE}/student/batches/103/attendance`);
    await vis(page.getByTestId("batch-no-access"));
    return "001: 87.5% vs 75%, 8/7/1, Meets, 8 session rows; 004: 40% Below; 003: 25% Below, 4 sessions (Not evaluated / no sessions: see forced states); error state; 103 → no access";
  });

  await check(`Student: pages reachable from the menu, Back works${sfx}`, "", async () => {
    await page.goto(`${BASE}/student/batches/101/attendance`);
    await vis(page.getByTestId("my-pct"));
    await navTo(page, "Dashboard");
    await page.waitForURL(/\/student$/);
    await until(() => back(page).isDisabled(), "Back disabled on dashboard");
    await page.getByRole("link", { name: "Continue learning in S4F-2026-001" }).click();
    await page.waitForURL(/\/batches\/101\/learn/);
    await vis(page.getByRole("heading", { level: 1, name: "Skills4Future Foundation Course" }));
    await back(page).click();
    await page.waitForURL(/\/student$/);
    return "menu Dashboard → Continue learning / My attendance on each batch; Back returns to dashboard";
  });
  await ctx.close();
}

// =================================================================================================
// Role access
async function access() {
  const { ctx, page } = await newPage(1280, 800);
  await check("Access: student and trainer get /403 on other roles' URLs", "", async () => {
    await loginStudent(page);
    for (const p of ["/trainer", "/trainer/batches/101/attendance", "/trainer/batches/101/questions", "/admin/programs"]) {
      await page.goto(`${BASE}${p}`);
      await page.waitForURL(/\/403$/);
    }
    const r = await apiFetch(page, "GET", "/trainer/batches");
    assert(r.status === 403, "student API on trainer endpoint");
    await page.evaluate(() => localStorage.clear());
    await loginTrainer(page);
    for (const p of ["/student", "/student/batches/101/learn", "/student/batches/101/attendance", "/admin"]) {
      await page.goto(`${BASE}${p}`);
      await page.waitForURL(/\/403$/);
    }
    const r2 = await apiFetch(page, "GET", "/batches/103/attendance-summary");
    const r3 = await apiFetch(page, "GET", "/batches/999/attendance");
    assert(r2.status === 403 && r2.json.error_code === "BATCH_ACCESS_DENIED" && r3.status === 404, `${r2.status} ${r3.status}`);
    await page.evaluate(() => localStorage.clear());
    await login(page, "admin@edunet.org", "Admin@123");
    await page.waitForURL(/\/admin$/);
    await page.goto(`${BASE}/trainer`);
    await page.waitForURL(/\/403$/);
    await page.goto(`${BASE}/student`);
    await page.waitForURL(/\/403$/);
    return "student → 4 trainer/admin URLs /403 (API 403); trainer → 4 student/admin URLs /403; other trainer's batch API 403 BATCH_ACCESS_DENIED, bad id 404; admin → /trainer, /student /403";
  });
  await ctx.close();
}

// =================================================================================================
// Forced states: empty lists and zero counts (service worker blocked, Playwright answers the API)
async function forced(width, height) {
  const sfx = ` @${width}`;
  const tag = width < 768 ? "m" : "d";
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
  const mk = async (user) => {
    const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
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
    watchConsole(page, [/Mock API failed to start/]);
    return { ctx, page, H };
  };
  const ok = (data) => ({ body: { success: true, data } });

  {
    const { ctx, page, H } = await mk({ id: 2, full_name: "Ravi Trainer", email: "trainer@edunet.org", role: "TRAINER", is_first_login: false });
    H["GET /trainer/batches"] = () => ok([]);
    H["GET /trainer/dashboard/summary"] = () => ok({ total_batches: 0, active_batches: 0, closed_batches: 0, total_students: 0 });
    await check(`ELAM-201/203: zero counts show 0, empty batch list${sfx}`, "", async () => {
      await page.goto(`${BASE}/trainer`);
      await vis(page.getByText("No batches assigned yet"));
      const v = [await cardValue(page, "total-assigned"), await cardValue(page, "active"), await cardValue(page, "closed"), await cardValue(page, "enrolled-students")];
      assert(v.join() === "0,0,0,0", v.join());
      await noSideScroll(page);
      await page.screenshot({ path: `${SHOTS}${tag}-e3-trainer-empty.png`, fullPage: true });
      return "cards 0/0/0/0 (not —); 'No batches assigned yet'";
    });
    await ctx.close();
  }
  {
    const { ctx, page, H } = await mk({ id: 3, full_name: "Priya Student", email: "student@edunet.org", role: "STUDENT", is_first_login: false });
    H["GET /student/enrollments"] = () => ok([]);
    H["GET /student/dashboard/summary"] = () => ok({ total_programs: 0, total_batches: 0, active_batches: 0, closed_batches: 0, certificates: [] });
    H["GET /student/tests"] = () => ok([]);
    const batch = { id: 1, batch_code: "X-1", program_name: "P", institution_name: "I", course_title: "Empty course", start_date: "2026-01-01", end_date: "2026-02-01", status: "ACTIVE" };
    H["GET /student/batches/1/course"] = () => ok({ batch, course: { id: 9, title: "Empty course", description: "Nothing here yet." }, modules: [], progress_pct: 0 });
    await check(`ELAM-211/219: no enrollments; course with no modules${sfx}`, "", async () => {
      await page.goto(`${BASE}/student`);
      await vis(page.getByText("You're not enrolled in any batch yet"));
      await vis(page.getByText("No upcoming tests"));
      await vis(page.getByText("No certificates yet"));
      assert((await cardValue(page, "programs")) === "0", "0 shows 0");
      await page.screenshot({ path: `${SHOTS}${tag}-e3-student-empty.png`, fullPage: true });
      await page.goto(`${BASE}/student/batches/1/learn`);
      await vis(page.getByText("This course has no modules yet"));
      await noSideScroll(page);
      return "empty enrollments/tests/certificates; cards 0; course with no modules → message";
    });
    await ctx.close();
  }
  // Empty states that the seed no longer has (S4F-2026-003 now has sessions and a bank) — moved here.
  const emptyBatch = { id: 1, batch_code: "EMPTY-1", program_name: "Skills4Future — Foundation Course", institution_name: "Test College", course_title: "Empty course", start_date: "2026-09-01", end_date: "2027-01-31", status: "ACTIVE", student_count: 1 };
  {
    const { ctx, page, H } = await mk({ id: 2, full_name: "Ravi Trainer", email: "trainer@edunet.org", role: "TRAINER", is_first_login: false });
    H["GET /trainer/batches"] = () => ok([emptyBatch]);
    H["GET /batches/1/attendance"] = () => ok([]);
    H["GET /batches/1/attendance-summary"] = () => ok({ batch: emptyBatch, min_attendance_pct: 75, total_sessions: 0, average_attendance_pct: null, students: [{ student_id: 9, full_name: "New Student", email: "new@students.example.in", present: 0, absent: 0, total_recorded: 0, attendance_pct: null, eligibility: "NOT_EVALUATED", is_flagged: false }] });
    H["GET /batches/1/questions"] = () => ok([]);
    await check(`ELAM-227/238/252: batch with no sessions, no attendance and an empty bank${sfx}`, "", async () => {
      await page.goto(`${BASE}/trainer/batches/1/attendance`);
      await vis(page.getByText(/No sessions yet/));
      await page.goto(`${BASE}/trainer/batches/1/attendance-summary`);
      await vis(page.getByText("No attendance recorded yet"));
      assert((await cardValue(page, "average-attendance")) === "—", "null average should be —");
      await page.goto(`${BASE}/trainer/batches/1/questions`);
      await vis(page.getByText("No questions yet — add the first one"));
      await noSideScroll(page);
      await page.screenshot({ path: `${SHOTS}${tag}-e3-questions-empty.png`, fullPage: true });
      return "no sessions → 'No sessions yet'; no attendance → 'No attendance recorded yet', average '—'; empty bank → 'No questions yet — add the first one'";
    });
    await ctx.close();
  }
  {
    const { ctx, page, H } = await mk({ id: 3, full_name: "Priya Student", email: "student@edunet.org", role: "STUDENT", is_first_login: false });
    H["GET /student/enrollments"] = () => ok([{ batch: emptyBatch, program: { id: 1, name: emptyBatch.program_name }, progress_pct: 0, attendance_pct: null, min_attendance_pct: 75, eligibility: "NOT_EVALUATED" }]);
    H["GET /student/dashboard/summary"] = () => ok({ total_programs: 1, total_batches: 1, active_batches: 1, closed_batches: 0, certificates: [] });
    H["GET /student/tests"] = () => ok([]);
    H["GET /student/batches/1/attendance-summary"] = () => ok({ batch: emptyBatch, min_attendance_pct: 75, present: 0, absent: 0, total_recorded: 0, attendance_pct: null, eligibility: "NOT_EVALUATED", sessions: [] });
    await check(`ELAM-208/241: attendance not evaluated yet (no sessions recorded)${sfx}`, "", async () => {
      await page.goto(`${BASE}/student`);
      const c = page.getByTestId("enrollment").first();
      await vis(c);
      const t = (await c.innerText()).replace(/\s+/g, " ");
      assert(/— · minimum 75%/.test(t) && /Not evaluated yet/.test(t), t);
      await page.goto(`${BASE}/student/batches/1/attendance`);
      await vis(page.getByText("No sessions recorded yet"));
      assert((await page.getByTestId("my-pct").innerText()) === "—", "null → —");
      await vis(page.getByTestId("my-attendance-banner").getByText("Not evaluated yet"));
      return "dashboard card '— · minimum 75% Not evaluated yet'; My attendance '—', Not evaluated yet, 'No sessions recorded yet'";
    });
    await ctx.close();
  }
}

// =================================================================================================
const run = async (name, fn) => { if (!ONLY || ONLY === name) await fn(); };
await run("partA", () => partA(1280, 800));
await run("partA", () => partA(375, 812));
await run("trainer", () => trainer(1280, 800));
await run("trainer", () => trainer(375, 812));
await run("student", () => student(1280, 800));
await run("student", () => student(375, 812));
await run("access", () => access());
await run("states", () => forced(1280, 800));
await run("states", () => forced(375, 812));
await browser.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed`);
console.log(consoleProblems.length ? `Console problems:\n${consoleProblems.join("\n")}` : "No console errors");
writeFileSync(new URL(`./output/epic3-results${ONLY ? "-" + ONLY : ""}.json`, import.meta.url), JSON.stringify({ results, consoleProblems }, null, 2));
