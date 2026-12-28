// Trainer controls Solo participation (frontend only): trainer switch (BOTH only, locked badge for SOLO/TEAM), confirm on
// turning off with Solo students, student Solo option only when the API says solo_allowed, race → SOLO_NOT_ALLOWED toast.
// Headed Chromium at 1280 and 375 px, MSW on. Other users are signed in by setting the mock token (the projects mock state
// lives in sessionStorage, so it is shared between users in the same tab).
import "./mock-guard.mjs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const BASE = "http://localhost:5173";
const API = "http://localhost:4000/api";
const SHOTS = fileURLToPath(new URL("./output/screens/", import.meta.url));
const results = [];
const consoleProblems = [];
let current = "";
let curPage = null;

const browser = await chromium.launch({ headless: !!process.env.HEADLESS, slowMo: 10, executablePath: process.env.CHROMIUM_PATH || undefined });

function watch(page) {
  page.on("pageerror", (e) => consoleProblems.push(`[${current}] pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    const loc = m.location()?.url ?? "";
    if (loc && !loc.startsWith(BASE) && !loc.startsWith("blob:")) return;
    if (m.type() === "error" && /Failed to load resource/.test(t)) return;
    if (m.type() === "error" || (m.type() === "warning" && /Warning|React|Missing|aria|Dialog/i.test(t))) consoleProblems.push(`[${current}] ${m.type()}: ${t.slice(0, 300)}`);
  });
}
async function check(id, fn) {
  current = id;
  try {
    const evidence = await fn();
    results.push({ id, ok: true });
    console.log(`PASS ${id} — ${evidence ?? ""}`);
  } catch (e) {
    results.push({ id, ok: false });
    if (curPage) await curPage.screenshot({ path: `${SHOTS}FAIL-solo-${id.replace(/[^\w@-]+/g, "_").slice(0, 80)}.png`, fullPage: true }).catch(() => {});
    console.log(`FAIL ${id} — ${String(e.message).split("\n").slice(0, 4).join(" | ")}`);
  }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const vis = async (loc, timeout = 8000) => { await loc.first().waitFor({ state: "visible", timeout }); };
const gone = async (loc, timeout = 8000) => { await loc.first().waitFor({ state: "hidden", timeout }); };
const toast = (page, text) => page.locator("[data-sonner-toast]").filter({ hasText: text });
async function until(fn, msg, timeout = 6000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await fn()) return; await sleep(100); }
  throw new Error(msg);
}
function track(page, method, re) {
  const seen = [];
  const fn = (r) => { if (r.method() === method && re.test(new URL(r.url()).pathname)) seen.push(r); };
  page.on("request", fn);
  return { get count() { return seen.length; }, get list() { return seen; }, stop: () => page.off("request", fn) };
}
const noSideScroll = async (page) => {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert(sw <= iw, `page scrolls sideways: ${sw} > ${iw}`);
};
/** Calls the mock API from inside the page as any user (MSW answers in the page, so it shares the page's state). */
const apiAs = (page, userId, method, path, body) => page.evaluate(async ([api, userId, method, path, body]) => {
  const r = await fetch(`${api}${path}`, { method, headers: { Authorization: `Bearer mock-token-${userId}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() };
}, [API, userId, method, path, body]);

const USERS = {
  2: { id: 2, full_name: "Ravi Trainer", email: "trainer@edunet.org", role: "TRAINER" },
  10: { id: 10, full_name: "Meera Iyer", email: "meera.iyer@edunet.org", role: "TRAINER" },
  3: { id: 3, full_name: "Priya Student", email: "student@edunet.org", role: "STUDENT" },
};
const studentUser = (id) => USERS[id] ?? { id, full_name: `Student ${id}`, email: `student${id}@students.example.in`, role: "STUDENT" };
/** Signs in as a seeded user (mock token) and opens `path` with a full load. */
async function openAs(page, userId, path) {
  if (!page.url().startsWith(BASE)) { await page.goto(`${BASE}/login`); await page.waitForLoadState("networkidle"); }
  await page.evaluate(([u]) => {
    localStorage.setItem("edunet.token", `mock-token-${u.id}`);
    localStorage.setItem("edunet.user", JSON.stringify({ ...u, is_first_login: false }));
  }, [{ ...studentUser(userId) }]);
  await page.goto(`${BASE}${path}`);
}
const sw = (page) => page.getByTestId("allow-solo");
const swOn = async (page) => (await sw(page).getAttribute("aria-checked")) === "true";
const saveBtn = (page) => page.getByTestId("project-brief-form").getByRole("button", { name: /^Save/ });
const participation = (page) => page.getByTestId("participation-section");
const soloRadio = (page) => page.getByRole("radio", { name: "Participate solo" });
const soloButton = (page) => page.getByRole("button", { name: "Participate solo" });

async function run(width, height) {
  const sfx = ` @${width}`;
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  watch(page);
  curPage = page;

  // ---------------- Trainer: the switch only for BOTH ----------------
  await check(`T1 trainer BOTH batch (S4FA-2026-002, Meera): Participation section, mode + size read-only, switch default OFF with help text${sfx}`, async () => {
    await openAs(page, 10, "/trainer/batches/110/project");
    const sec = page.getByTestId("participation-config");
    await vis(sec);
    assert((await sec.getByTestId("participation-mode").innerText()) === "Solo or Team", "mode");
    assert(/3 members/.test(await sec.getByTestId("participation-team-size").innerText()), "team size");
    await vis(sw(page));
    assert(!(await swOn(page)), "switch should start OFF");
    assert(await sec.getByText("Allow students to participate solo").isVisible(), "label");
    assert(await sec.getByText("When off, students must form teams.").isVisible(), "help text");
    assert((await sec.getByTestId("participation-locked-badge").count()) === 0, "no locked badge on BOTH");
    assert((await sw(page).getAttribute("aria-labelledby")) === "allow-solo-label", "switch labelled");
    if (width < 768) await noSideScroll(page);
    return "Solo or Team · 3 members · switch OFF · help text";
  });

  await check(`T2 trainer SOLO/TEAM batches show a locked badge and no switch; BOTH batch with Solo students shows the count${sfx}`, async () => {
    await openAs(page, 2, "/trainer/batches/101/project");
    await vis(page.getByTestId("participation-locked-badge"));
    assert(/Teams only/.test(await page.getByTestId("participation-locked-badge").innerText()), "Teams only");
    assert(/Set by program/.test(await page.getByTestId("participation-locked-badge").innerText()), "Set by program");
    assert((await sw(page).count()) === 0, "no switch on TEAM");
    await openAs(page, 2, "/trainer/batches/102/project");
    await vis(page.getByTestId("participation-locked-badge"));
    assert(/Solo only/.test(await page.getByTestId("participation-locked-badge").innerText()), "Solo only");
    assert((await sw(page).count()) === 0, "no switch on SOLO");
    await openAs(page, 2, "/trainer/batches/107/project");
    await vis(sw(page));
    assert(await swOn(page), "S4FA-2026-001 seeded ON");
    assert(/2 students are registered as Solo/.test(await page.getByTestId("solo-count").innerText()), "solo count");
    const locked = await apiAs(page, 2, "PATCH", "/batches/101/project-config", { project_title: "x", project_brief: "y", project_deadline: "2026-12-20T12:30:00.000Z", allow_solo: true });
    assert(locked.status === 422 && locked.json.error_code === "SOLO_SETTING_LOCKED", `TEAM allow_solo → ${locked.status}`);
    const other = await apiAs(page, 10, "PATCH", "/batches/107/project-config", { project_title: "x", project_brief: "y", project_deadline: "2027-03-15T12:30:00.000Z", allow_solo: false });
    assert(other.status === 403, `other trainer → ${other.status}`);
    return "TEAM → Teams only; SOLO → Solo only; no switch; 107 ON with 2 Solo; PATCH allow_solo on TEAM → 422 SOLO_SETTING_LOCKED; other trainer → 403";
  });

  // ---------------- Student, BOTH + OFF ----------------
  let names = {};
  await check(`S1 student in BOTH batch with Solo OFF: no Solo option, info note, team creation works${sfx}`, async () => {
    const api = await apiAs(page, 120, "GET", "/batches/110/my-team");
    assert(api.json.data.solo_allowed === false && api.json.data.team_allowed === true && api.json.data.project_mode === "BOTH", `my-team flags ${JSON.stringify(api.json.data)}`);
    const avail = await apiAs(page, 120, "GET", "/batches/110/available-students");
    for (const s of avail.json.data) names[s.student_id] = s.full_name;
    await openAs(page, 120, "/student/batches/110/project");
    await vis(page.getByTestId("solo-off-note"));
    assert((await page.getByTestId("solo-off-note").innerText()).includes("Solo participation isn't enabled for this batch. Talk to your trainer if you need to work alone."), "note text");
    assert((await soloRadio(page).count()) === 0 && (await soloButton(page).count()) === 0 && (await page.getByTestId("solo-option").count()) === 0, "Solo option shown");
    await vis(page.getByTestId("team-builder"));
    await page.getByRole("checkbox", { name: `Add ${names[121]}` }).check();
    await page.getByRole("button", { name: "Create team" }).click();
    await vis(page.getByTestId("team-card"));
    if (width < 768) await noSideScroll(page);
    return `flags solo_allowed=false team_allowed=true; note shown; no Solo; team created with ${names[121]}`;
  });

  // ---------------- Trainer turns ON ----------------
  await check(`T3 trainer turns Solo ON: one PATCH with allow_solo true, toast, still ON after reload${sfx}`, async () => {
    await openAs(page, 10, "/trainer/batches/110/project");
    await vis(sw(page));
    await sw(page).click();
    assert(await swOn(page), "switch ON");
    assert(await page.getByText("Unsaved changes").isVisible(), "dirty");
    const patches = track(page, "PATCH", /\/batches\/110\/project-config$/);
    await saveBtn(page).dblclick();
    await vis(toast(page, "Project brief updated"));
    await sleep(500);
    patches.stop();
    assert(patches.count === 1, `${patches.count} PATCH`);
    const body = patches.list[0].postDataJSON();
    assert(body.allow_solo === true && body.project_title, `body ${JSON.stringify(body)}`);
    await page.reload();
    await vis(sw(page));
    assert(await swOn(page), "ON after reload");
    return "1 PATCH {allow_solo:true}; toast; ON after reload";
  });

  await check(`S2 student sees Solo, registers Solo → Solo view; no longer in batchmate lists${sfx}`, async () => {
    await openAs(page, 125, "/student/batches/110/project");
    await vis(soloRadio(page));
    assert((await page.getByTestId("solo-off-note").count()) === 0, "note should be gone");
    await soloRadio(page).click();
    await soloButton(page).click();
    await page.getByRole("button", { name: "Yes, participate solo" }).click();
    await vis(page.getByTestId("solo-registered"));
    await openAs(page, 123, "/student/batches/110/project");
    await vis(page.getByTestId("available-list"));
    const list = await page.getByTestId("available-list").innerText();
    assert(names[125] && names[121] && names[124], "batchmate names should be known");
    assert(list.includes(names[124]), "a free batchmate should still be listed");
    assert(!list.includes(names[125]), `${names[125]} still listed`);
    assert(!list.includes(names[121]), "team member still listed");
    return `${names[125]} Solo; hidden from ${names[123]}'s batchmates`;
  });

  // ---------------- Trainer turns OFF ----------------
  await check(`T4 turning OFF with Solo students asks first; Cancel keeps ON; confirm + save once → OFF after reload${sfx}`, async () => {
    await openAs(page, 10, "/trainer/batches/110/project");
    await vis(sw(page));
    assert(await swOn(page), "ON before");
    await sw(page).click();
    const dlg = page.getByTestId("solo-off-dialog");
    await vis(dlg);
    const text = await dlg.innerText();
    assert(/1 student has already registered as Solo\. They will stay Solo\./.test(text) && /New students won't be able to choose Solo\./.test(text), text);
    await dlg.getByRole("button", { name: "Cancel" }).click();
    await gone(dlg);
    assert(await swOn(page), "Cancel should keep ON");
    await sw(page).click();
    await vis(dlg);
    await dlg.getByRole("button", { name: "Turn off Solo" }).click();
    await gone(dlg);
    assert(!(await swOn(page)), "OFF after confirm");
    const patches = track(page, "PATCH", /\/batches\/110\/project-config$/);
    await saveBtn(page).dblclick();
    await vis(toast(page, "Project brief updated"));
    await sleep(500);
    patches.stop();
    assert(patches.count === 1 && patches.list[0].postDataJSON().allow_solo === false, `${patches.count} PATCH`);
    await page.reload();
    await vis(sw(page));
    assert(!(await swOn(page)), "OFF after reload");
    if (width < 768) await noSideScroll(page);
    return "confirm text; Cancel restores; 1 PATCH {allow_solo:false}; OFF after reload";
  });

  await check(`S3 existing Solo student keeps the Solo view and can submit; a new student sees no Solo option${sfx}`, async () => {
    await openAs(page, 125, "/student/batches/110/project");
    await vis(page.getByTestId("solo-registered"));
    await vis(page.getByTestId("upload-box"));
    await page.getByRole("radio", { name: "GitHub link" }).click();
    await page.getByLabel("GitHub repository link").fill("https://github.com/edunet-demo/irrigation-planner");
    await page.getByRole("button", { name: "Submit project" }).click();
    await vis(page.getByTestId("current-submission"));
    await openAs(page, 124, "/student/batches/110/project");
    await vis(page.getByTestId("solo-off-note"));
    assert((await soloRadio(page).count()) === 0 && (await soloButton(page).count()) === 0, "Solo shown to a new student");
    const post = await apiAs(page, 124, "POST", "/batches/110/solo");
    assert(post.status === 403 && post.json.error_code === "SOLO_NOT_ALLOWED", `POST /solo → ${post.status}`);
    return "Solo view kept; submitted GitHub link; new student: note, no Solo; POST /solo → 403 SOLO_NOT_ALLOWED";
  });

  // ---------------- Race ----------------
  await check(`R1 race: page open with Solo, trainer turns it off, student clicks Solo → toast, option disappears${sfx}`, async () => {
    await openAs(page, 3, "/student/batches/107/project");
    await vis(soloRadio(page));
    await soloRadio(page).click();
    await vis(soloButton(page));
    // The trainer switches Solo off now (same mock state, as if from another device).
    const cfg = await apiAs(page, 2, "GET", "/trainer/batches");
    const b = cfg.json.data.find((x) => x.id === 107);
    const off = await apiAs(page, 2, "PATCH", "/batches/107/project-config", { project_title: b.project_title, project_brief: b.project_brief, project_deadline: b.project_deadline, allow_solo: false });
    assert(off.status === 200 && off.json.data.allow_solo === false, `trainer PATCH ${off.status}`);
    const solos = track(page, "POST", /\/batches\/107\/solo$/);
    await soloButton(page).click();
    await page.getByRole("button", { name: "Yes, participate solo" }).click();
    await vis(toast(page, "Your trainer has turned off Solo participation for this batch"));
    await gone(page.getByRole("dialog"));
    await vis(page.getByTestId("solo-off-note"));
    assert((await soloRadio(page).count()) === 0 && (await soloButton(page).count()) === 0, "Solo still shown");
    await vis(page.getByTestId("team-builder"));
    solos.stop();
    assert(solos.count === 1, `${solos.count} POST /solo`);
    const text = await participation(page).innerText();
    assert(!/SOLO_NOT_ALLOWED/.test(text), "raw code shown");
    // Put it back on for later runs in this tab.
    await apiAs(page, 2, "PATCH", "/batches/107/project-config", { project_title: b.project_title, project_brief: b.project_brief, project_deadline: b.project_deadline, allow_solo: true });
    if (width < 768) await noSideScroll(page);
    return "1 POST → 403; toast; dialog closed; Solo option gone; note + team builder shown";
  });

  // ---------------- SOLO and TEAM programs unchanged ----------------
  await check(`P1 SOLO and TEAM programs behave as before${sfx}`, async () => {
    const solo = await apiAs(page, 3, "GET", "/batches/102/my-team");
    assert(solo.json.data.project_mode === "SOLO" && solo.json.data.solo_allowed === true && solo.json.data.team_allowed === false, "SOLO flags");
    await openAs(page, 3, "/student/batches/102/project");
    await vis(page.getByTestId("solo-registered"));
    assert((await page.getByTestId("solo-off-note").count()) === 0, "no note on SOLO");
    // TEAM program: configure S4F-2026-003 (Ravi), then a student who isn't registered sees only the team builder.
    const set = await apiAs(page, 2, "PATCH", "/batches/106/project-config", { project_title: "Community digital help desk", project_brief: "Run a help desk for basic digital tasks.", project_deadline: "2027-01-20T12:30:00.000Z" });
    assert(set.status === 200, `configure 106 → ${set.status}`);
    const team = await apiAs(page, 105, "GET", "/batches/106/my-team");
    assert(team.json.data.project_mode === "TEAM" && team.json.data.solo_allowed === false && team.json.data.team_allowed === true, "TEAM flags");
    await openAs(page, 105, "/student/batches/106/project");
    await vis(page.getByTestId("team-builder"));
    assert((await soloRadio(page).count()) === 0 && (await soloButton(page).count()) === 0, "Solo on TEAM");
    assert((await page.getByTestId("solo-off-note").count()) === 0, "no note on TEAM");
    const post = await apiAs(page, 105, "POST", "/batches/106/solo");
    assert(post.status === 409 && post.json.error_code === "SOLO_NOT_ALLOWED", `TEAM POST /solo → ${post.status}`);
    if (width < 768) await noSideScroll(page);
    return "SOLO: Solo view, no note; TEAM: team builder only, no note; POST /solo → 409 (unchanged)";
  });

  await ctx.close();
}

await run(1280, 900);
await run(375, 812);
await browser.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed; console problems: ${consoleProblems.length}`);
for (const p of consoleProblems) console.log("  " + p);
process.exit(passed === results.length && !consoleProblems.length ? 0 : 1);
