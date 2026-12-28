// Epic 4 capstone: ELAM-25 project setup (72, 73, 295–298), ELAM-27 participation (76, 77, 303–308),
// ELAM-333 submission (334–341), ELAM-351 trainer review (352–360). Headed Chromium at 1280 and 375 px, MSW on
// (forced states: service worker blocked, replies from route mocks).
import "./mock-guard.mjs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const BASE = "http://localhost:5173";
const SHOTS = fileURLToPath(new URL("./output/screens/", import.meta.url));
const results = [];
const consoleProblems = [];
let current = "";
let curPage = null;
const ONLY = process.argv[2] ?? ""; // optional: trainer | student | e2e | forced-student | forced-trainer

const browser = await chromium.launch({ headless: !!process.env.HEADLESS, slowMo: 10, executablePath: process.env.CHROMIUM_PATH || undefined });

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
}
async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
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
/** Signs in as Ravi with the temporary password and the forced change. The login page is a full load, which resets the
 * mock's users (in memory), so every sign-in starts from the temporary password; the projects mock lives in sessionStorage. */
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
async function logout(page) {
  // On desktop a success toast can sit over the top-right Log out button; click it directly instead of waiting.
  await page.getByRole("button", { name: "Log out" }).dispatchEvent("click");
  await page.waitForURL(/\/login$|\/$/);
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
const apiFetch = (page, method, path, body) => page.evaluate(async ([method, path, body]) => {
  const r = await fetch(`http://localhost:4000/api${path}`, { method, headers: { Authorization: `Bearer ${localStorage.getItem("edunet.token")}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() };
}, [method, path, body]);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}${isMobile(page) ? "m" : "d"}-cap-${name}.png`, fullPage: true });
const noToasts = (page) => page.locator("[data-sonner-toast]").first().waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
const RAW = /INTERNAL_ERROR|VALIDATION_ERROR|DEADLINE_OUT_OF_RANGE|ALREADY_IN_TEAM|STUDENT_NOT_IN_BATCH|TEAM_SIZE_EXCEEDED|SOLO_NOT_ALLOWED|TEAM_NOT_ALLOWED|PROJECT_NOT_CONFIGURED|DEADLINE_PASSED|ALREADY_APPROVED|NOT_TEAM_LEADER|INVALID_FILE|INVALID_REPO_URL|INVALID_REVIEW_STATUS|SCORE_OUT_OF_RANGE|NOT_LATEST_VERSION|NOT_REGISTERED/;
const noRaw = async (loc) => { const t = await loc.innerText(); assert(!RAW.test(t), `raw error code shown: ${t.match(RAW)?.[0]}`); };
const pdfFile = (name = "report.pdf", size = 2048) => ({ name, mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(size)]) });
const picker = (page) => page.getByLabel("Batch", { exact: true });
async function pickBatch(page, code) {
  const opt = picker(page).locator("option", { hasText: code });
  await opt.first().waitFor({ state: "attached" });
  await picker(page).selectOption(await opt.first().getAttribute("value"));
}
const bodyOf = (r) => { try { return r.postDataJSON(); } catch { return null; } };

// =================================================================================================
// TRAINER — ELAM-25 project setup and ELAM-351 project reviews (MSW)
async function trainer(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await loginTrainer(page);

  await check(`ELAM-72: "Project setup" in the menu opens a batch; batch info + brief form + read-only Program rules with the Super Admin note${sfx}`, "", async () => {
    await navTo(page, "Project setup");
    await page.waitForURL(/\/trainer\/batches\/\d+\/project$/);
    await pickBatch(page, "S4F-2026-001");
    await page.waitForURL(/\/trainer\/batches\/101\/project$/);
    await vis(page.getByTestId("project-brief-form"));
    const rules = page.getByTestId("program-rules");
    await vis(rules);
    const mode = await rules.getByTestId("rule-mode").innerText();
    const size = await rules.getByTestId("rule-team-size").innerText();
    const req = await rules.getByTestId("rule-required").innerText();
    assert(mode === "Team" && size === "3 members, including the leader" && req === "Yes", `${mode} / ${size} / ${req}`);
    await vis(page.getByText("Set by the program — contact the Super Admin to change."));
    assert((await rules.locator("input, select, textarea, button").count()) === 0, "program rules are editable");
    const info = await page.locator("dl").first().innerText();
    assert(/S4F-2026-001/.test(info) && /Skills4Future/.test(info), "batch info missing");
    await noSideScroll(page);
    await shot(page, "config-101");
    return `101: Team · 3 members, including the leader · required Yes; note shown; no inputs in the rules panel`;
  });

  await check(`ELAM-73/296: configured batch loads its saved values; unconfigured batch shows an empty form; switching never shows the old values${sfx}`, "", async () => {
    const title = await page.getByLabel("Project title").inputValue();
    const brief = await page.getByLabel("Project brief").inputValue();
    const dl = await page.getByLabel("Submission deadline").inputValue();
    assert(title.length > 0 && brief.length > 0 && /^2026-12-20T/.test(dl), `101 values: ${title} | ${dl}`);
    assert(/\d[\d,]* \/ 5,000 characters/.test(await page.getByTestId("brief-counter").innerText()), "counter missing");
    await page.getByLabel("Project title").fill("Unsaved typing in 101");
    await pickBatch(page, "S4F-2026-003");
    await page.waitForURL(/\/batches\/106\/project$/);
    await vis(page.getByText("Not set up yet — students can't register until you save it."));
    assert((await page.getByLabel("Project title").inputValue()) === "", "old title carried over");
    assert((await page.getByLabel("Project brief").inputValue()) === "", "old brief carried over");
    assert((await page.getByLabel("Submission deadline").inputValue()) === "", "old deadline carried over");
    assert((await page.getByRole("button", { name: "Save project brief" }).count()) === 1, "save label");
    await pickBatch(page, "S4F-2026-001");
    await page.waitForURL(/\/batches\/101\/project$/);
    await until(async () => (await page.getByLabel("Project title").inputValue()) === title, `101 after switching back: "${await page.getByLabel("Project title").inputValue()}"`);
    return `101 "${title.slice(0, 40)}" + deadline ${dl}; 106 empty with "Save project brief"; back on 101 the saved title again`;
  });

  await check(`ELAM-297: required fields, title ≤150, brief ≤5000 with counter, deadline inside the batch dates (browser) — nothing sent${sfx}`, "", async () => {
    await pickBatch(page, "S4F-2026-003");
    await page.waitForURL(/\/batches\/106\/project$/);
    const patches = track(page, "PATCH", /\/project-config$/);
    await page.getByRole("button", { name: "Save project brief" }).click();
    await vis(page.getByText("Enter a project title"));
    await vis(page.getByText("Enter the project brief"));
    await vis(page.getByText("Choose the submission deadline"));
    await page.getByLabel("Project title").fill("x".repeat(200));
    assert((await page.getByLabel("Project title").inputValue()).length === 150, "title not capped at 150");
    await page.getByLabel("Project brief").fill("b".repeat(5000));
    assert(/5,000 \/ 5,000 characters/.test(await page.getByTestId("brief-counter").innerText()), "counter at 5000");
    await page.getByLabel("Submission deadline").fill("2027-02-15T17:00");
    await page.getByRole("button", { name: "Save project brief" }).click();
    await vis(page.getByText(/The deadline must fall within the batch dates/));
    await page.getByLabel("Submission deadline").fill("2026-09-01T17:00");
    await page.getByRole("button", { name: "Save project brief" }).click();
    await vis(page.getByText(/The deadline must fall within the batch dates/));
    await sleep(300);
    assert(patches.count === 0, `${patches.count} PATCH sent on invalid input`);
    patches.stop();
    await noSideScroll(page);
    await shot(page, "config-validation");
    return `3 required messages; title capped at 150; 5,000 / 5,000 counter; 15 Feb 2027 and 1 Sep 2026 both outside 7 Sep 2026 – 29 Jan 2027 → message; 0 PATCH`;
  });

  await check(`ELAM-295: save sends exactly project_title/project_brief/project_deadline; double-click → one PATCH; toast; form shows the server's values${sfx}`, "", async () => {
    await page.getByLabel("Project title").fill("Campus energy saver");
    await page.getByLabel("Project brief").fill("Build a tool that tracks and reduces energy use on campus.");
    await page.getByLabel("Submission deadline").fill("2027-01-20T17:00");
    const patches = track(page, "PATCH", /\/batches\/106\/project-config$/);
    await page.getByRole("button", { name: "Save project brief" }).dblclick();
    await vis(toast(page, "Project brief saved"));
    await sleep(400);
    assert(patches.count === 1, `${patches.count} PATCH requests`);
    const body = bodyOf(patches.list[0]);
    assert(JSON.stringify(Object.keys(body).sort()) === JSON.stringify(["project_brief", "project_deadline", "project_title"]), `body keys ${Object.keys(body)}`);
    patches.stop();
    await vis(page.getByText(/Saved · deadline/));
    await vis(page.getByRole("button", { name: "Save changes" }));
    assert((await page.getByLabel("Submission deadline").inputValue()) === "2027-01-20T17:00", "deadline not kept");
    await page.reload();
    await vis(page.getByTestId("project-brief-form"));
    assert((await page.getByLabel("Project title").inputValue()) === "Campus energy saver", "not saved after reload");
    return `1 PATCH with ${JSON.stringify(body).slice(0, 140)}; "Project brief saved"; status "Saved · deadline …"; button "Save changes"; values kept after reload`;
  });

  await check(`ELAM-298: server failure keeps typed values and shows a plain error; server deadline check enforced${sfx}`, "", async () => {
    await setLS(page, "mockFail", "project-config");
    await page.getByLabel("Project title").fill("Typed before the failure");
    await page.getByRole("button", { name: "Save changes" }).click();
    const err = page.getByTestId("config-error");
    await vis(err);
    await noRaw(err);
    assert((await page.getByLabel("Project title").inputValue()) === "Typed before the failure", "typed value lost");
    await setLS(page, "mockFail", null);
    const r = await apiFetch(page, "PATCH", "/batches/106/project-config", { project_title: "t", project_brief: "b", project_deadline: "2027-03-01T10:00:00.000Z" });
    assert(r.status === 400 && r.json.error_code === "DEADLINE_OUT_OF_RANGE", `server: ${r.status} ${r.json.error_code}`);
    const v = await apiFetch(page, "PATCH", "/batches/106/project-config", { project_title: "", project_brief: "", project_deadline: "" });
    assert(v.status === 400 && v.json.error_code === "VALIDATION_ERROR", `server empty: ${v.status}`);
    await page.reload();
    return `500 → "${(await err.innerText().catch(() => "")).slice(0, 60) || "plain error"}" with typed title kept; server: deadline after the batch → 400 DEADLINE_OUT_OF_RANGE, empty → 400 VALIDATION_ERROR`;
  });

  await check(`ELAM-298: closed batch is read-only; another trainer's batch shows no-access; loading skeleton${sfx}`, "", async () => {
    await pickBatch(page, "AICTE-2025-004");
    await page.waitForURL(/\/batches\/102\/project$/);
    await vis(page.getByTestId("config-closed"));
    assert(await page.getByLabel("Project title").isDisabled(), "title editable on a closed batch");
    assert((await page.getByRole("button", { name: /Save/ }).count()) === 0, "save shown on a closed batch");
    assert((await page.getByTestId("rule-mode").innerText()) === "Solo", "102 mode");
    assert((await page.getByTestId("rule-team-size").innerText()) === "—", "102 size");
    const r = await apiFetch(page, "PATCH", "/batches/102/project-config", { project_title: "t", project_brief: "b", project_deadline: "2025-10-01T10:00:00.000Z" });
    assert(r.status === 409 && r.json.error_code === "BATCH_CLOSED", `closed PATCH ${r.status}`);
    await page.goto(`${BASE}/trainer/batches/104/project`);
    await vis(page.getByTestId("batch-no-access"));
    await page.goto(`${BASE}/trainer/batches/104/projects`);
    await vis(page.getByTestId("batch-no-access"));
    const other = await apiFetch(page, "PATCH", "/batches/104/project-config", { project_title: "t", project_brief: "b", project_deadline: "2026-04-01T10:00:00.000Z" });
    assert(other.status === 403, `other trainer PATCH ${other.status}`);
    await noSideScroll(page);
    return `102 closed: inputs disabled, no Save, Solo / —, server 409 BATCH_CLOSED; 104 (Meena's) setup + reviews → no-access, server 403`;
  });

  await check(`ELAM-352: "Project reviews" in the menu; team rows (code + leader) and solo rows, date, status, score; chips with counts; search; Resubmitted label${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer`);
    await navTo(page, "Project reviews");
    await page.waitForURL(/\/trainer\/batches\/\d+\/projects$/);
    await pickBatch(page, "S4FA-2026-001");
    await page.waitForURL(/\/batches\/107\/projects$/);
    await vis(page.getByTestId("submission-row"));
    const rows = page.getByTestId("submission-row");
    assert((await rows.count()) === 5, `${await rows.count()} rows`);
    const chips = (await page.getByTestId("status-chips").innerText()).replace(/\s+/g, " ");
    assert(/All 5/.test(chips) && /Submitted 2/.test(chips) && /Under review 1/.test(chips) && /Needs changes 1/.test(chips) && /Approved 1/.test(chips), chips);
    const all = (await page.getByTestId("submissions-table").innerText()).replace(/\s+/g, " ");
    assert(/S4FA-T-0001/.test(all) && /led by/.test(all) && /Solo/.test(all) && /91\.5 \/ 100/.test(all), "rows content");
    assert((await page.getByTestId("resubmitted").count()) === 1, "Resubmitted label count");
    await page.getByTestId("status-chips").getByRole("button", { name: /Needs changes/ }).click();
    assert((await rows.count()) === 1, "filter Needs changes");
    await page.getByTestId("status-chips").getByRole("button", { name: /^All/ }).click();
    await page.getByLabel("Search submissions").fill("S4FA-T-0003");
    assert((await rows.count()) === 1 && /Resubmitted — needs review/.test(await rows.first().innerText()), "search by code");
    await page.getByLabel("Search submissions").fill("zzz");
    await vis(page.getByText("No submissions match"));
    await page.getByLabel("Search submissions").fill("");
    await noSideScroll(page);
    await shot(page, "review-list");
    return `107: 5 rows; chips "${chips}"; 1 "Resubmitted — needs review" (S4FA-T-0003 v2); Needs changes → 1; search code → 1; no match → message`;
  });

  await check(`ELAM-352: empty, loading-error with Retry, and reload on batch change${sfx}`, "", async () => {
    await pickBatch(page, "S4F-2026-003");
    await page.waitForURL(/\/batches\/106\/projects$/);
    await vis(page.getByText("No submissions yet"));
    await setLS(page, "mockFail", "project-submissions");
    await page.reload();
    await vis(page.getByText("Couldn't load the submissions"));
    await setLS(page, "mockFail", null);
    await page.getByRole("button", { name: /Retry|Try again/ }).first().click();
    await vis(page.getByText("No submissions yet"));
    await pickBatch(page, "S4F-2026-001");
    await page.waitForURL(/\/batches\/101\/projects$/);
    await vis(page.getByTestId("submission-row"));
    assert((await page.getByTestId("submission-row").count()) === 2, "101 rows");
    return `106 empty → "No submissions yet"; failure → "Couldn't load the submissions" + Retry recovers; 101 → 2 rows`;
  });

  await check(`ELAM-353/354/355: details panel — members, date, version, status, latest review, earlier versions; Download with auth; PDF opens in a new tab; GitHub link noopener${sfx}`, "", async () => {
    await page.getByTestId("submission-row").filter({ hasText: "S4F-T-0001" }).getByRole("button", { name: "Open" }).click();
    const d = page.getByTestId("submission-drawer");
    await vis(d.getByTestId("detail-latest"));
    const box = await d.boundingBox();
    if (isMobile(page)) assert(box.width >= width - 1 && box.x <= 1 && box.y <= 1 && box.height >= height - 2, `phone: not full screen (${box.x}, ${box.y}, ${box.width}×${box.height})`);
    else assert(box.x > 300 && box.height >= height - 2, `desktop: not a right drawer (${box.x}, ${box.height})`);
    const members = await d.getByTestId("detail-members").innerText();
    assert(/Team Leader/.test(members) && /Priya/.test(members), "members");
    assert(/Version 1/.test(await d.getByTestId("detail-version").innerText()), "version");
    assert(/55 \/ 100/.test(await d.getByTestId("detail-review").innerText()), "latest review score");
    const dl = page.waitForEvent("download");
    await d.getByRole("button", { name: /^Download / }).click();
    const file = await dl;
    assert(/\.pdf$/.test(file.suggestedFilename()), file.suggestedFilename());
    const pop = page.waitForEvent("popup");
    await d.getByRole("button", { name: /in a new tab/ }).click();
    const tab = await pop;
    await until(() => tab.url().startsWith("blob:"), `PDF tab url ${tab.url()}`);
    await tab.close();
    await d.getByRole("button", { name: "Close" }).last().click();
    await gone(d);
    await page.getByTestId("submission-row").filter({ hasText: "S4F-T-0002" }).getByRole("button", { name: "Open" }).click();
    const repo = d.getByTestId("submission-repo");
    await vis(repo);
    assert((await repo.getAttribute("rel")) === "noopener noreferrer" && (await repo.getAttribute("target")) === "_blank", "repo link attrs");
    await vis(d.getByTestId("review-locked"));
    assert((await d.getByTestId("review-form").count()) === 0, "approved has a review form");
    await noSideScroll(page);
    await shot(page, "review-drawer");
    await d.getByRole("button", { name: "Close" }).last().click();
    return `${isMobile(page) ? "full screen" : "right drawer"}; members incl. Priya; v1; 55 / 100; download "${file.suggestedFilename()}"; PDF → blob tab; S4F-T-0002 repo rel=noopener noreferrer target=_blank; Approved read-only`;
  });

  await check(`ELAM-356/357: v2 resubmission — new version starts empty, earlier version with its review below; Needs changes needs feedback; score 0–100 with decimals${sfx}`, "", async () => {
    await pickBatch(page, "S4FA-2026-001");
    await page.waitForURL(/\/batches\/107\/projects$/);
    await page.getByTestId("submission-row").filter({ hasText: "S4FA-T-0003" }).getByRole("button", { name: "Open" }).click();
    const d = page.getByTestId("submission-drawer");
    await vis(d.getByTestId("review-form"));
    assert(/Version 2/.test(await d.getByTestId("detail-version").innerText()), "v2");
    await vis(d.getByText("Resubmitted — needs review"));
    assert((await d.getByLabel(/^Score/).inputValue()) === "" && (await d.getByLabel(/^Feedback/).inputValue()) === "", "v2 not empty");
    const hist = d.getByTestId("history-item");
    assert((await hist.count()) === 1 && /Version 1/.test(await hist.first().innerText()) && /60 \/ 100/.test(await hist.first().innerText()), "history v1");
    const posts = track(page, "POST", /\/review$/);
    await d.getByRole("radio", { name: "Needs changes" }).click();
    await d.getByLabel(/^Score/).fill("101");
    await d.getByRole("button", { name: "Submit review" }).click();
    await vis(d.getByText("The score must be between 0 and 100"));
    await vis(d.getByText("Tell the student what to change"));
    await d.getByLabel(/^Score/).fill("7.555");
    await d.getByRole("button", { name: "Submit review" }).click();
    await vis(d.getByText("Enter a number, with up to 2 decimals"));
    await sleep(200);
    assert(posts.count === 0, "POST sent on invalid review");
    posts.stop();
    await d.getByRole("button", { name: "Close" }).last().click();
    return `v2 empty form; "Resubmitted — needs review"; history v1 60 / 100; 101 → range message; no feedback on Needs changes → "Tell the student what to change"; 7.555 → decimals message; 0 POST`;
  });

  await check(`ELAM-358: Approve with a confirm ("Approving locks the project…"); double-click → one POST; details and list update at once; then read-only${sfx}`, "", async () => {
    await page.getByTestId("submission-row").filter({ hasText: "S4FA-T-0001" }).getByRole("button", { name: "Open" }).click();
    const d = page.getByTestId("submission-drawer");
    await vis(d.getByTestId("review-form"));
    await d.getByRole("radio", { name: "Approved" }).click();
    await d.getByLabel(/^Score/).fill("78.5");
    await d.getByLabel(/^Feedback/).fill("Clear dashboard, good data sources.");
    await d.getByRole("button", { name: "Submit review" }).click();
    const c = page.getByRole("dialog").filter({ hasText: "Approve this project?" });
    await vis(c);
    await vis(c.getByText("Approving locks the project; the student can't resubmit."));
    const posts = track(page, "POST", /\/project-submissions\/\d+\/review$/);
    await c.getByRole("button", { name: "Approve" }).dblclick();
    await vis(toast(page, "Project approved"));
    await sleep(400);
    assert(posts.count === 1, `${posts.count} POST`);
    const body = bodyOf(posts.list[0]);
    assert(body.score === 78.5 && body.status === "APPROVED" && body.feedback && body.version === 1, JSON.stringify(body));
    posts.stop();
    await vis(d.getByTestId("review-locked"));
    await d.getByRole("button", { name: "Close" }).last().click();
    const row = page.getByTestId("submission-row").filter({ hasText: "S4FA-T-0001" });
    await until(async () => /Approved/.test(await row.innerText()) && /78\.5 \/ 100/.test(await row.innerText()), "row not updated");
    const again = await apiFetch(page, "POST", `/project-submissions/711/review`, { score: 50, feedback: "x", status: "NEEDS_CHANGES" });
    assert(again.status === 409 && again.json.error_code === "ALREADY_APPROVED", `re-review ${again.status}`);
    return `confirm text shown; 1 POST ${JSON.stringify(body)}; drawer locked; row → Approved 78.5 / 100; server re-review → 409 ALREADY_APPROVED`;
  });

  await check(`ELAM-358: Needs changes with feedback; the server validates status, score and feedback${sfx}`, "", async () => {
    await page.getByTestId("submission-row").filter({ hasText: "S4FA-T-0003" }).getByRole("button", { name: "Open" }).click();
    const d = page.getByTestId("submission-drawer");
    await vis(d.getByTestId("review-form"));
    await d.getByRole("radio", { name: "Needs changes" }).click();
    await d.getByLabel(/^Score/).fill("64");
    await d.getByLabel(/^Feedback/).fill("Add the wiring diagram.");
    await d.getByRole("button", { name: "Submit review" }).click();
    const c = page.getByRole("dialog").filter({ hasText: "Ask for changes?" });
    await c.getByRole("button", { name: "Ask for changes" }).click();
    await vis(toast(page, "Changes requested"));
    await until(async () => /Needs changes/.test(await d.getByTestId("detail-latest").innerText()), "detail status");
    assert((await d.getByLabel(/^Score/).inputValue()) === "64", "pre-fill from the review");
    await d.getByRole("button", { name: "Close" }).last().click();
    const a = await apiFetch(page, "POST", `/project-submissions/712/review`, { score: 50, feedback: "", status: "SUBMITTED" });
    const b = await apiFetch(page, "POST", `/project-submissions/712/review`, { score: 150, feedback: "x", status: "APPROVED" });
    const n = await apiFetch(page, "POST", `/project-submissions/712/review`, { score: 50, feedback: "  ", status: "NEEDS_CHANGES" });
    const v = await apiFetch(page, "POST", `/project-submissions/715/review`, { score: 50, feedback: "x", status: "NEEDS_CHANGES", version: 1 });
    assert(a.json.error_code === "INVALID_REVIEW_STATUS" && b.json.error_code === "SCORE_OUT_OF_RANGE" && n.json.error_code === "VALIDATION_ERROR" && v.json.error_code === "NOT_LATEST_VERSION", `${a.json.error_code} ${b.json.error_code} ${n.json.error_code} ${v.json.error_code}`);
    return `S4FA-T-0003 v2 → Needs changes 64, form keeps the review; server: SUBMITTED → INVALID_REVIEW_STATUS, 150 → SCORE_OUT_OF_RANGE, blank feedback → VALIDATION_ERROR, version 1 of a v2 → NOT_LATEST_VERSION`;
  });

  await check(`ELAM-298/352: quick links "Project setup" and "Project reviews" on the dashboard; Back works${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer`);
    await page.getByRole("link", { name: "Project setup for S4F-2026-003" }).click();
    await page.waitForURL(/\/batches\/106\/project$/);
    await page.locator("main").getByRole("link", { name: "Project reviews", exact: true }).click();
    await page.waitForURL(/\/batches\/106\/projects$/);
    await page.getByRole("button", { name: "Back" }).click();
    await page.waitForURL(/\/batches\/106\/project$/);
    await page.getByRole("button", { name: "Back" }).click();
    await page.waitForURL(/\/trainer$/);
    await page.getByRole("link", { name: "Project reviews for S4FA-2026-001" }).click();
    await page.waitForURL(/\/batches\/107\/projects$/);
    await noSideScroll(page);
    return `dashboard → Project setup 106 → Project reviews (header link) → Back → Back → dashboard → Project reviews 107`;
  });
  await ctx.close();
}

// =================================================================================================
// STUDENT — ELAM-27 participation and ELAM-333 submission (MSW, Priya)
async function student(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await loginStudent(page);

  await check(`ELAM-76: Project button on each enrolment card; unconfigured batch → "Your trainer hasn't published the project yet", no actions${sfx}`, "", async () => {
    await vis(page.getByRole("link", { name: "Project for S4F-2026-003" }));
    assert((await page.getByRole("link", { name: /^Project for / }).count()) === 7, "Project links"); // Epic 5: Priya has 7 batches (was 4)
    await page.getByRole("link", { name: "Project for S4F-2026-003" }).click();
    await page.waitForURL(/\/student\/batches\/106\/project$/);
    await vis(page.getByText("Your trainer hasn't published the project yet"));
    assert((await page.getByRole("button", { name: /Participate solo|Create team|Submit/ }).count()) === 0, "actions on unconfigured");
    await noSideScroll(page);
    await page.getByRole("button", { name: "Back" }).click();
    await page.waitForURL(/\/student$/);
    return `7 Project links; 106 → "Your trainer hasn't published the project yet", no actions; Back → dashboard`;
  });

  await check(`ELAM-77/334/308: regular team member (101) — header, team code, members, no Remove; submission shown without controls ("Only your Team Leader can submit"); deadline passed${sfx}`, "", async () => {
    await page.getByRole("link", { name: "Project for S4F-2026-001" }).click();
    await page.waitForURL(/\/batches\/101\/project$/);
    await vis(page.getByTestId("team-card"));
    assert((await page.getByTestId("team-code").innerText()) === "S4F-T-0001", "team code");
    await vis(page.getByTestId("member-note"));
    assert((await page.getByTestId("team-member").count()) === 3, "members");
    assert((await page.getByRole("button", { name: /^Remove / }).count()) === 0, "member sees Remove");
    assert((await page.getByTestId("rule-mode").innerText()) === "Team", "rules in header");
    await vis(page.getByTestId("project-brief"));
    const cur = page.getByTestId("current-submission");
    await vis(cur);
    assert(/Needs changes/.test(await cur.innerText()) && /55 \/ 100/.test(await cur.innerText()), "submission + score");
    await vis(page.getByTestId("review-feedback"));
    await vis(page.getByTestId("submit-locked").getByText("Only your Team Leader can submit."));
    assert((await page.getByTestId("upload-box").count()) === 0, "upload box for a member");
    assert(/Deadline passed/.test(await page.getByTestId("countdown").innerText()), "countdown");
    await noSideScroll(page);
    await shot(page, "student-member");
    return `S4F-T-0001, "You're a member", 3 members, no Remove; v1 Needs changes 55 / 100 + feedback; "Only your Team Leader can submit."; "Deadline passed"`;
  });

  await check(`ELAM-339/341: closed batch (102) — solo, Approved with feedback and score; controls hidden with the reason${sfx}`, "", async () => {
    await page.goto(`${BASE}/student/batches/102/project`);
    await vis(page.getByTestId("solo-registered"));
    await vis(page.getByTestId("project-closed"));
    const cur = page.getByTestId("current-submission");
    assert(/Approved/.test(await cur.innerText()) && /88 \/ 100/.test(await cur.innerText()), "approved");
    await vis(page.getByTestId("submit-locked").getByText(/approved/));
    assert((await page.getByTestId("upload-box").count()) === 0, "upload on approved");
    const dl = page.waitForEvent("download");
    await cur.getByRole("button", { name: /^Download / }).click();
    assert(/green-campus-audit\.pdf/.test((await dl).suggestedFilename()), "download name");
    return `102: solo, closed alert, Approved 88 / 100, locked reason, download green-campus-audit.pdf`;
  });

  await check(`ELAM-303/305: BOTH-mode batch (107) — choice of team or solo; searchable list; "X of 3 members (including you)"; limit blocks more; nothing to submit yet${sfx}`, "", async () => {
    await page.goto(`${BASE}/student/batches/107/project`);
    await vis(page.getByRole("radiogroup", { name: "How do you want to take part?" }));
    await vis(page.getByTestId("submission-not-registered"));
    await vis(page.getByTestId("team-builder"));
    const items = page.getByTestId("available-list").locator("li");
    await vis(items);
    assert((await items.count()) === 4, `${await items.count()} available`);
    assert(/^1 of 3 members \(including you\)$/.test(await page.getByTestId("team-count").innerText()), "count 1");
    await page.getByLabel("Search batchmates").fill("zzzz");
    await vis(page.getByText(/No batchmates match/));
    await page.getByLabel("Search batchmates").fill("");
    const boxes = page.getByTestId("available-list").getByRole("checkbox");
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    assert(/^3 of 3 members/.test(await page.getByTestId("team-count").innerText()), "count 3");
    assert(await boxes.nth(2).isDisabled(), "4th member not blocked");
    await vis(page.getByText("Your team is full."));
    await page.getByRole("radio", { name: "Participate solo" }).click();
    await vis(page.getByTestId("solo-option"));
    assert((await page.getByTestId("team-builder").count()) === 0, "builder with solo choice");
    await page.getByRole("radio", { name: "Create a team" }).click();
    await noSideScroll(page);
    await shot(page, "student-builder");
    return `choice shown; 4 batchmates; 1 → 3 of 3 (including you), the rest disabled + "Your team is full."; solo choice hides the builder`;
  });

  await check(`ELAM-306/307: create team — double-click → one POST {member_ids}; team code + Copy; "You are the Team Leader"; Remove (not self) with a confirm${sfx}`, "", async () => {
    const boxes = page.getByTestId("available-list").getByRole("checkbox");
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    const posts = track(page, "POST", /\/batches\/107\/teams$/);
    await page.getByRole("button", { name: "Create team" }).dblclick();
    await vis(toast(page, "Team created"));
    await sleep(300);
    assert(posts.count === 1, `${posts.count} POST`);
    const body = bodyOf(posts.list[0]);
    assert(Array.isArray(body.member_ids) && body.member_ids.length === 2 && Object.keys(body).length === 1, JSON.stringify(body));
    posts.stop();
    const code = await page.getByTestId("team-code").innerText();
    assert(code === "S4FA-T-0004", code);
    await vis(page.getByTestId("leader-note").getByText("You are the Team Leader"));
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
    await page.getByRole("button", { name: `Copy team code ${code}` }).click();
    await vis(toast(page, "Team code copied"));
    const removes = page.getByRole("button", { name: /^Remove / });
    assert((await removes.count()) === 2, `remove buttons ${await removes.count()}`);
    assert((await page.getByRole("button", { name: /Remove Priya/ }).count()) === 0, "self remove");
    const del = track(page, "DELETE", /\/teams\/\d+\/members\/\d+$/);
    await removes.first().click();
    const c = page.getByRole("dialog");
    await c.getByRole("button", { name: "Remove member" }).dblclick();
    await vis(toast(page, "Member removed"));
    await sleep(300);
    assert(del.count === 1, `${del.count} DELETE`);
    del.stop();
    assert((await page.getByTestId("team-member").count()) === 2, "after remove");
    const self = await apiFetch(page, "DELETE", `/teams/${(await apiFetch(page, "GET", "/batches/107/my-team")).json.data.team.id}/members/3`);
    assert(self.json.error_code === "CANNOT_REMOVE_LEADER", self.json.error_code);
    await noSideScroll(page);
    await shot(page, "student-team");
    return `1 POST ${JSON.stringify(body)}; ${code}; Copy toast; leader note; 2 Remove buttons, none for self; 1 DELETE → 2 members; server self-remove → CANNOT_REMOVE_LEADER`;
  });

  await check(`ELAM-335/336/337: upload — type and 20 MB checks with clear messages; name, size, Replace/Remove; invalid GitHub link; progress bar (slow upload)${sfx}`, "", async () => {
    await vis(page.getByTestId("upload-box"));
    await page.getByLabel("Project file").setInputFiles({ name: "virus.exe", mimeType: "application/octet-stream", buffer: Buffer.from("x") });
    await vis(page.getByTestId("file-error").getByText(/isn't accepted/));
    await page.getByLabel("Project file").setInputFiles({ name: "big.zip", mimeType: "application/zip", buffer: Buffer.alloc(21 * 1024 * 1024) });
    await vis(page.getByTestId("file-error").getByText(/The limit is 20 MB/));
    await page.getByLabel("Project file").setInputFiles(pdfFile("draft.pdf", 4096));
    assert((await page.getByTestId("chosen-name").innerText()) === "draft.pdf", "name");
    assert(/KB/.test(await page.getByTestId("chosen-size").innerText()), "size");
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await vis(page.getByTestId("drop-zone"));
    await page.getByRole("radio", { name: "GitHub link" }).click();
    await page.getByLabel("GitHub repository link").fill("https://gitlab.com/a/b");
    const posts = track(page, "POST", /\/teams\/\d+\/submit$/);
    await page.getByRole("button", { name: "Submit project" }).click();
    await vis(page.getByText(/Enter a full GitHub repository link/));
    assert(posts.count === 0, "POST on an invalid link");
    await page.getByRole("radio", { name: "Upload a file" }).click();
    await page.getByLabel("Project file").setInputFiles(pdfFile("energy-final.pdf", 300 * 1024));
    await setLS(page, "mockSlowUpload", "on");
    await page.getByRole("button", { name: "Submit project" }).dblclick();
    await vis(page.getByTestId("upload-progress"));
    await vis(page.getByRole("progressbar", { name: "Upload progress" }));
    await vis(toast(page, "Project submitted"), 15000);
    await setLS(page, "mockSlowUpload", null);
    assert(posts.count === 1, `${posts.count} submit POST`);
    posts.stop();
    const cur = page.getByTestId("current-submission");
    await vis(cur);
    assert(/Submitted/.test(await cur.innerText()) && /energy-final\.pdf/.test(await cur.innerText()) && /by Priya/.test(await cur.innerText()), "current");
    await vis(page.getByTestId("submit-locked"));
    assert((await page.getByTestId("upload-box").count()) === 0, "upload box after submit");
    assert(/^· Due in \d+ (days|hours)/.test(await page.getByTestId("countdown").innerText()), "countdown");
    await noSideScroll(page);
    await shot(page, "student-submitted");
    return `.exe → type message; 21 MB → "The limit is 20 MB"; name + KB size; Remove; gitlab link → message, 0 POST; slow upload → progress bar; 1 POST; Submitted v1 by Priya; controls hidden with the reason; countdown "${await page.getByTestId("countdown").innerText()}"`;
  });

  await check(`ELAM-338/340: server rules — resubmit before changes are asked, bad file and repo, non-leader submit, unregistered${sfx}`, "", async () => {
    const r1 = await apiFetch(page, "POST", "/batches/107/project/submit", { repo_url: "https://github.com/a/b" });
    const team = (await apiFetch(page, "GET", "/batches/107/my-team")).json.data.team;
    const r2 = await apiFetch(page, "POST", `/teams/${team.id}/submit`, { repo_url: "https://github.com/a/b" });
    const r3 = await apiFetch(page, "POST", "/teams/501/submit", { repo_url: "https://github.com/a/b" });
    const r4 = await apiFetch(page, "POST", "/batches/101/project/submit", { repo_url: "https://github.com/a/b" });
    assert(r1.json.error_code === "NOT_TEAM_LEADER" || r1.json.error_code === "NOT_REGISTERED", `solo path for a team: ${r1.json.error_code}`);
    assert(r2.json.error_code === "RESUBMIT_NOT_ALLOWED", `resubmit: ${r2.json.error_code}`);
    assert(r3.json.error_code === "NOT_TEAM_LEADER", `member: ${r3.json.error_code}`);
    assert(r4.status >= 400, `101 solo path: ${r4.status}`);
    return `solo path as a team leader → ${r1.json.error_code}; resubmit while Submitted → RESUBMIT_NOT_ALLOWED; member of S4F-T-0001 → NOT_TEAM_LEADER; 101 solo path → ${r4.json.error_code}`;
  });
  await ctx.close();

  // a second Priya session: solo registration in 107 (BOTH)
  const s2 = await newPage(width, height);
  await loginStudent(s2.page);
  await check(`ELAM-304: solo registration in a BOTH batch — confirm, double-click → one POST, then "You're participating solo" and the upload box${sfx}`, "", async () => {
    const p = s2.page;
    await p.goto(`${BASE}/student/batches/107/project`);
    await p.getByRole("radio", { name: "Participate solo" }).click();
    await p.getByRole("button", { name: "Participate solo" }).click();
    const posts = track(p, "POST", /\/batches\/107\/solo$/);
    await p.getByRole("dialog").getByRole("button", { name: "Yes, participate solo" }).dblclick();
    await vis(toast(p, "You're registered solo"));
    await sleep(300);
    assert(posts.count === 1, `${posts.count} POST`);
    posts.stop();
    await vis(p.getByTestId("solo-registered"));
    await vis(p.getByTestId("upload-box"));
    const again = await apiFetch(p, "POST", "/batches/107/teams", { member_ids: [120] });
    assert(again.json.error_code === "ALREADY_IN_TEAM", again.json.error_code);
    await noSideScroll(p);
    return `1 POST; "You're participating solo"; upload box shown; creating a team afterwards → ALREADY_IN_TEAM`;
  });
  await s2.ctx.close();
}

// =================================================================================================
// END TO END — trainer configures 106 → Priya creates a team and submits → Needs changes → resubmit → Approved → locked
async function e2e(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await check(`E2E (295 → 306 → 335 → 358 → 338 → 358 → 339): configure, team, submit, needs changes, resubmit, approve, locked${sfx}`, "", async () => {
    await loginTrainer(page);
    await page.goto(`${BASE}/trainer/batches/106/project`);
    await page.getByLabel("Project title").fill("Smart water meter");
    await page.getByLabel("Project brief").fill("Design a low-cost water meter for hostels.");
    await page.getByLabel("Submission deadline").fill("2027-01-25T18:00");
    await page.getByRole("button", { name: "Save project brief" }).click();
    await vis(toast(page, "Project brief saved"));
    await logout(page);

    await loginStudent(page);
    await page.getByRole("link", { name: "Project for S4F-2026-003" }).click();
    await vis(page.getByRole("heading", { name: "Smart water meter" }));
    assert((await page.getByRole("radiogroup", { name: "How do you want to take part?" }).count()) === 0, "TEAM mode shows a choice");
    assert((await page.getByTestId("solo-option").count()) === 0, "TEAM mode shows solo");
    await page.getByTestId("available-list").getByRole("checkbox").nth(0).check();
    await page.getByRole("button", { name: "Create team" }).click();
    await vis(page.getByTestId("team-code"));
    const code = await page.getByTestId("team-code").innerText();
    assert(code === "S4F-T-0003", code);
    await page.getByLabel("Project file").setInputFiles(pdfFile("water-meter.pdf"));
    await page.getByRole("button", { name: "Submit project" }).click();
    await vis(toast(page, "Project submitted"));
    await logout(page);

    await loginTrainer(page);
    await page.goto(`${BASE}/trainer/batches/106/projects`);
    await page.getByTestId("submission-row").filter({ hasText: code }).getByRole("button", { name: "Open" }).click();
    let d = page.getByTestId("submission-drawer");
    await d.getByRole("radio", { name: "Needs changes" }).click();
    await d.getByLabel(/^Score/).fill("58.25");
    await d.getByLabel(/^Feedback/).fill("Add a cost table.");
    await d.getByRole("button", { name: "Submit review" }).click();
    await page.getByRole("dialog").filter({ hasText: "Ask for changes?" }).getByRole("button", { name: "Ask for changes" }).click();
    await vis(toast(page, "Changes requested"));
    await d.getByRole("button", { name: "Close" }).last().click();
    await gone(d);
    await logout(page);

    await loginStudent(page);
    await page.goto(`${BASE}/student/batches/106/project`);
    const fb = page.getByTestId("review-feedback");
    await vis(fb);
    assert(/Add a cost table\./.test(await fb.innerText()) && /58\.25 \/ 100/.test(await fb.innerText()), await fb.innerText());
    await vis(page.getByRole("heading", { name: "Resubmit your project" }));
    await page.getByRole("radio", { name: "GitHub link" }).click();
    await page.getByLabel("GitHub repository link").fill("https://github.com/priya-demo/water-meter");
    await page.getByRole("button", { name: "Resubmit project" }).click();
    const c = page.getByRole("dialog").filter({ hasText: "Resubmit your project?" });
    await vis(c.getByText("This replaces your previous submission."));
    await c.getByRole("button", { name: "Yes, resubmit" }).click();
    await vis(toast(page, "Project resubmitted"));
    await vis(page.getByTestId("history-item"));
    assert(/Version 2/.test(await page.getByTestId("current-submission").innerText()), "v2");
    await logout(page);

    await loginTrainer(page);
    await page.goto(`${BASE}/trainer/batches/106/projects`);
    const row = page.getByTestId("submission-row").filter({ hasText: code });
    await vis(row.getByText("Resubmitted — needs review"));
    await row.getByRole("button", { name: "Open" }).click();
    d = page.getByTestId("submission-drawer");
    await vis(d.getByTestId("submission-repo"));
    await d.getByRole("radio", { name: "Approved" }).click();
    await d.getByLabel(/^Score/).fill("86");
    await d.getByRole("button", { name: "Submit review" }).click();
    await page.getByRole("dialog").filter({ hasText: "Approve this project?" }).getByRole("button", { name: "Approve" }).click();
    await vis(toast(page, "Project approved"));
    await d.getByRole("button", { name: "Close" }).last().click();
    await gone(d);
    await logout(page);

    await loginStudent(page);
    await page.goto(`${BASE}/student/batches/106/project`);
    const cur = page.getByTestId("current-submission");
    await vis(cur);
    assert(/Approved/.test(await cur.innerText()) && /86 \/ 100/.test(await cur.innerText()), "approved");
    await vis(page.getByTestId("submit-locked").getByText(/approved/));
    assert((await page.getByTestId("upload-box").count()) === 0, "upload after approve");
    await noSideScroll(page);
    await shot(page, "e2e-approved");
    return `trainer saves 106 → Priya (TEAM only, no choice) creates ${code}, uploads water-meter.pdf → trainer Needs changes 58.25 + feedback → Priya sees it, resubmits a GitHub link with the confirm → trainer sees "Resubmitted — needs review", approves 86 → Priya sees Approved 86 / 100, controls hidden`;
  });
  await ctx.close();
}

// =================================================================================================
// FORCED REPLIES — states the seed can't hold at once (service worker blocked, route mocks)
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
const ok = (data, status = 200) => ({ status, body: { success: true, data } });
const err = (status, code, message, details) => ({ status, body: { success: false, error_code: code, message, ...(details ? { details } : {}) } });
async function forcedContext(width, height, user) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
  await ctx.addInitScript((u) => { localStorage.setItem("edunet.token", `mock-token-${u.id}`); localStorage.setItem("edunet.user", JSON.stringify(u)); }, user);
  const H = {};
  const calls = [];
  await ctx.route("http://localhost:4000/api/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const key = `${req.method()} ${new URL(req.url()).pathname.replace(/^\/api/, "")}`;
    calls.push(key);
    const res = H[key] ? await H[key](req) : { status: 404, body: { success: false, error_code: "NOT_FOUND", message: "Not found." } };
    await route.fulfill({ status: res.status ?? 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(res.body) });
  });
  const page = await ctx.newPage();
  watch(page, [/Mock API failed to start/]);
  curPage = page;
  return { ctx, page, H, calls };
}
const PRIYA = { id: 3, full_name: "Priya Sharma", email: "student@edunet.org", role: "STUDENT", is_first_login: false };
const RAVI = { id: 2, full_name: "Ravi Trainer", email: "trainer@edunet.org", role: "TRAINER", is_first_login: false };
const fbatch = (rules, extra = {}) => ({
  id: 9, batch_code: "F-PRJ-001", program_name: "Forced program", institution_name: "Test College", course_title: "Forced course",
  start_date: "2026-09-01", end_date: "2027-03-31", status: "ACTIVE",
  project_title: "Forced project", project_brief: "Forced brief.", project_deadline: "2027-03-15T12:30:00.000Z", project_rules: rules, ...extra,
});
const enrol = (b) => [{ batch: b, program: { id: 9, name: "Forced program" }, progress_pct: 10, attendance_pct: 80, min_attendance_pct: 75 }];
const mySubNone = (extra = {}) => ({ mode: "SOLO", team_code: null, submission: null, history: [], deadline: "2027-03-15T12:30:00.000Z", can_submit: true, can_resubmit: false, reason: null, ...extra });

async function forcedStudent(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page, H, calls } = await forcedContext(width, height, PRIYA);
  const SOLO = { project_mode: "SOLO", max_team_size: null, project_required: false };
  let registered = false;
  H["GET /student/enrollments"] = () => ok(enrol(fbatch(SOLO)));
  H["GET /batches/9/my-team"] = () => ok(registered ? { mode: "SOLO", team: null } : { mode: null, team: null });
  H["GET /batches/9/my-submission"] = () => ok(registered ? mySubNone() : { ...mySubNone({ mode: null, can_submit: false, reason: "Choose solo or create a team first." }) });
  H["GET /batches/9/available-students"] = () => ok([]);
  H["POST /batches/9/solo"] = async () => { await sleep(400); registered = true; return ok({ mode: "SOLO", team: null }, 201); };

  await check(`ELAM-303/304 (forced): active SOLO-mode batch, Priya not registered — only "Participate solo", no team builder; one request on double-click; optional note${sfx}`, "", async () => {
    await page.goto(`${BASE}/student/batches/9/project`);
    await vis(page.getByTestId("solo-option"));
    assert((await page.getByTestId("team-builder").count()) === 0, "team builder shown in SOLO mode");
    assert((await page.getByRole("radiogroup", { name: "How do you want to take part?" }).count()) === 0, "choice shown in SOLO mode");
    assert((await page.getByRole("button", { name: "Create team" }).count()) === 0, "Create team shown");
    assert((await page.getByTestId("rule-team-size").innerText()) === "—", "team size");
    await vis(page.getByTestId("project-optional"));
    await vis(page.getByTestId("submission-not-registered"));
    assert(!calls.includes("GET /batches/9/available-students"), "available-students fetched in SOLO mode");
    await page.getByRole("button", { name: "Participate solo" }).click();
    const before = calls.filter((c) => c === "POST /batches/9/solo").length;
    await page.getByRole("dialog").getByRole("button", { name: "Yes, participate solo" }).dblclick();
    await vis(toast(page, "You're registered solo"));
    await sleep(300);
    const n = calls.filter((c) => c === "POST /batches/9/solo").length - before;
    assert(n === 1, `${n} solo POST`);
    await vis(page.getByTestId("solo-registered"));
    await vis(page.getByTestId("upload-box"));
    await noSideScroll(page);
    await shot(page, "forced-solo");
    return `only "Participate solo"; no builder, no choice, no available-students request; team size "—"; optional note; 1 POST on double-click → "You're participating solo" + upload box`;
  });

  await check(`ELAM-308 (forced): plain errors — SOLO_NOT_ALLOWED, PROJECT_NOT_CONFIGURED, DEADLINE_PASSED on solo${sfx}`, "", async () => {
    registered = false;
    const seenMsgs = [];
    for (const [code, expect] of [["SOLO_NOT_ALLOWED", "Solo participation isn't open for this batch. Create a team instead."] /* Solo permission: wording now covers TEAM programs and trainer-closed Solo (was "This program only allows teams. Create a team instead.") */, ["PROJECT_NOT_CONFIGURED", "Your trainer hasn't set up the project for this batch yet."], ["DEADLINE_PASSED", "Submissions are closed for this project."]]) {
      H["POST /batches/9/solo"] = () => err(409, code, "raw");
      await page.goto(`${BASE}/student/batches/9/project`);
      await page.getByRole("button", { name: "Participate solo" }).click();
      const dlg = page.getByRole("dialog");
      await dlg.getByRole("button", { name: "Yes, participate solo" }).click();
      await vis(dlg.getByText(expect));
      await noRaw(dlg);
      seenMsgs.push(`${code} → "${expect}"`);
      await dlg.getByRole("button", { name: "Close" }).first().click();
      await gone(dlg);
    }
    return seenMsgs.join("; ");
  });

  // TEAM-only batch with team errors
  const TEAM = { project_mode: "TEAM", max_team_size: 3, project_required: true };
  H["GET /student/enrollments"] = () => ok(enrol(fbatch(TEAM)));
  H["GET /batches/9/my-team"] = () => ok({ mode: null, team: null });
  H["GET /batches/9/available-students"] = () => ok([
    { student_id: 201, full_name: "Asha Rao", email: "asha@student.test" },
    { student_id: 202, full_name: "Vikram Joshi", email: "vikram@student.test" },
    { student_id: 203, full_name: "Neha Gupta", email: "neha@student.test" },
  ]);
  await check(`ELAM-305/306/308 (forced): TEAM-only — builder only; TEAM_SIZE_EXCEEDED / ALREADY_IN_TEAM / STUDENT_NOT_IN_BATCH / TEAM_NOT_ALLOWED in plain words, selection kept${sfx}`, "", async () => {
    await page.goto(`${BASE}/student/batches/9/project`);
    await vis(page.getByTestId("team-builder"));
    assert((await page.getByTestId("solo-option").count()) === 0 && (await page.getByRole("button", { name: "Participate solo" }).count()) === 0, "solo shown in TEAM mode");
    const boxes = page.getByTestId("available-list").getByRole("checkbox");
    await boxes.nth(0).check();
    await boxes.nth(2).check();
    const out = [];
    for (const [status, code, title] of [[400, "TEAM_SIZE_EXCEEDED", "Too many members"], [409, "ALREADY_IN_TEAM", "Already registered"], [400, "STUDENT_NOT_IN_BATCH", "Student not in this batch"], [409, "TEAM_NOT_ALLOWED", "Teams aren't allowed"], [500, "INTERNAL_ERROR", "That didn't work"]]) {
      H["POST /batches/9/teams"] = () => err(status, code, "raw");
      await page.getByRole("button", { name: "Create team" }).click();
      const e = page.getByTestId("team-error");
      await vis(e.getByText(title));
      await noRaw(e);
      assert((await boxes.nth(0).isChecked()) && (await boxes.nth(2).isChecked()), `selection lost after ${code}`);
      out.push(`${code} → "${title}"`);
    }
    await noSideScroll(page);
    return `builder only; ${out.join("; ")}; selection kept every time`;
  });

  // Submission errors as a solo student
  H["GET /student/enrollments"] = () => ok(enrol(fbatch(SOLO)));
  H["GET /batches/9/my-team"] = () => ok({ mode: "SOLO", team: null });
  H["GET /batches/9/my-submission"] = () => ok(mySubNone());
  await check(`ELAM-340/341 (forced): DEADLINE_PASSED, ALREADY_APPROVED, NOT_TEAM_LEADER, INVALID_FILE, INVALID_REPO_URL in plain words${sfx}`, "", async () => {
    await page.goto(`${BASE}/student/batches/9/project`);
    await vis(page.getByTestId("upload-box"));
    const out = [];
    for (const [status, code, title] of [[409, "DEADLINE_PASSED", "The deadline has passed"], [409, "ALREADY_APPROVED", "Already approved"], [403, "NOT_TEAM_LEADER", "Only the Team Leader can do this"]]) {
      H["POST /batches/9/project/submit"] = () => err(status, code, "raw");
      await page.getByLabel("Project file").setInputFiles(pdfFile("f.pdf"));
      await page.getByRole("button", { name: "Submit project" }).click();
      const e = page.getByTestId("submit-error");
      await vis(e.getByText(title));
      await noRaw(e);
      assert((await page.getByTestId("chosen-name").innerText()) === "f.pdf", "file lost on error");
      out.push(`${code} → "${title}"`);
    }
    H["POST /batches/9/project/submit"] = () => err(400, "INVALID_FILE", "The file is larger than 20 MB.");
    await page.getByRole("button", { name: "Submit project" }).click();
    await vis(page.getByTestId("file-error").getByText("The file is larger than 20 MB."));
    out.push(`INVALID_FILE → under the file`);
    H["POST /batches/9/project/submit"] = () => err(400, "INVALID_REPO_URL", "raw");
    await page.getByRole("radio", { name: "GitHub link" }).click();
    await page.getByLabel("GitHub repository link").fill("https://github.com/owner/repo");
    await page.getByRole("button", { name: "Submit project" }).click();
    await vis(page.getByText("Enter a full link like https://github.com/owner/repo."));
    out.push(`INVALID_REPO_URL → under the link`);
    await noRaw(page.getByTestId("upload-box"));
    return out.join("; ");
  });

  await check(`ELAM-339 (forced): server says can_submit false with a reason → controls hidden, reason shown; can_resubmit → "Resubmit your project"${sfx}`, "", async () => {
    H["GET /batches/9/my-submission"] = () => ok(mySubNone({ can_submit: false, reason: "The submission deadline has passed." }));
    await page.goto(`${BASE}/student/batches/9/project`);
    await vis(page.getByTestId("submit-locked").getByText("The submission deadline has passed."));
    assert((await page.getByTestId("upload-box").count()) === 0, "upload box shown");
    const v1 = { id: 1, version: 1, file_name: "a.pdf", file_url: "/api/project-files/1", submitted_at: "2027-01-02T10:00:00Z", submitted_by: { full_name: "Priya Sharma" }, status: "NEEDS_CHANGES", feedback: "Fix the charts.", score: 40 };
    H["GET /batches/9/my-submission"] = () => ok(mySubNone({ submission: v1, can_submit: false, can_resubmit: true }));
    await page.reload();
    await vis(page.getByRole("heading", { name: "Resubmit your project" }));
    await vis(page.getByTestId("review-feedback").getByText("Fix the charts."));
    return `reason shown, no upload; NEEDS_CHANGES + can_resubmit → "Resubmit your project" with the feedback`;
  });

  await check(`ELAM-307 (forced): my-team failure → error with Retry; another student's batch → no-access${sfx}`, "", async () => {
    H["GET /batches/9/my-team"] = () => err(500, "INTERNAL_ERROR", "boom");
    await page.goto(`${BASE}/student/batches/9/project`);
    await vis(page.getByText("Couldn't load your team"));
    H["GET /batches/9/my-team"] = () => ok({ mode: "SOLO", team: null });
    await page.getByRole("button", { name: /Retry|Try again/ }).first().click();
    await vis(page.getByTestId("solo-registered"));
    await page.goto(`${BASE}/student/batches/55/project`);
    await vis(page.getByTestId("batch-no-access"));
    return `500 → "Couldn't load your team" + Retry recovers; batch not in my enrolments → no-access`;
  });
  await ctx.close();
}

async function forcedTrainer(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page, H, calls } = await forcedContext(width, height, RAVI);
  const rules = { project_mode: "BOTH", max_team_size: 4, project_required: true };
  const b = fbatch(rules, { project_title: null, project_brief: null, project_deadline: null });
  H["GET /trainer/batches"] = () => ok([b]);
  await check(`ELAM-298 (forced): server DEADLINE_OUT_OF_RANGE under the deadline; field errors from VALIDATION_ERROR; values kept; response fills the form${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer/batches/9/project`);
    await page.getByLabel("Project title").fill("Forced title");
    await page.getByLabel("Project brief").fill("Forced brief");
    await page.getByLabel("Submission deadline").fill("2027-03-01T10:00");
    H["PATCH /batches/9/project-config"] = () => err(400, "DEADLINE_OUT_OF_RANGE", "raw", { fields: { project_deadline: "x" } });
    await page.getByRole("button", { name: "Save project brief" }).click();
    await vis(page.getByText("The submission deadline must fall within the batch's start and end dates."));
    H["PATCH /batches/9/project-config"] = () => err(400, "VALIDATION_ERROR", "Fix the fields.", { fields: { project_title: "A project with this title already exists." } });
    await page.getByRole("button", { name: "Save project brief" }).click();
    await vis(page.getByText("A project with this title already exists."));
    assert((await page.getByLabel("Project brief").inputValue()) === "Forced brief", "values lost");
    H["PATCH /batches/9/project-config"] = () => ok({ project_title: "Forced title (saved)", project_brief: "Forced brief", project_deadline: "2027-03-01T04:30:00.000Z", project_rules: rules });
    await page.getByRole("button", { name: "Save project brief" }).click();
    await vis(toast(page, "Project brief saved"));
    await until(async () => (await page.getByLabel("Project title").inputValue()) === "Forced title (saved)", "form not from the response");
    assert(/4 members, including the leader/.test(await page.getByTestId("rule-team-size").innerText()), "rules from server");
    void calls;
    return `DEADLINE_OUT_OF_RANGE → under the deadline in plain words; VALIDATION_ERROR fields → under the title, typed values kept; success → title "Forced title (saved)" from the response; rules BOTH / 4 from the server`;
  });

  const v1 = { id: 801, version: 1, file_name: "f.zip", file_url: "/api/project-files/801", submitted_at: "2027-01-02T10:00:00Z", submitted_by: { full_name: "Asha Rao" }, status: "SUBMITTED", feedback: null, score: null };
  H["GET /batches/9/project-submissions"] = () => ok([{ id: 801, kind: "SOLO", team_code: null, leader_name: null, student_name: "Asha Rao", version: 1, submitted_at: v1.submitted_at, status: "SUBMITTED", score: null }]);
  H["GET /project-submissions/801"] = () => ok({ ...v1, batch_id: 9, kind: "SOLO", student: { student_id: 201, full_name: "Asha Rao", email: "asha@student.test" }, history: [], score_min: 0, score_max: 10 });
  await check(`ELAM-357/360 (forced): server score limits (0–10) used in the form; SCORE_OUT_OF_RANGE, NOT_LATEST_VERSION, ALREADY_APPROVED, INVALID_REVIEW_STATUS in plain words${sfx}`, "", async () => {
    await page.goto(`${BASE}/trainer/batches/9/projects`);
    await page.getByTestId("submission-row").getByRole("button", { name: "Open" }).click();
    const d = page.getByTestId("submission-drawer");
    await vis(d.getByLabel("Score (0–10)"));
    await d.getByRole("radio", { name: "Approved" }).click();
    await d.getByLabel(/^Score/).fill("11");
    await d.getByRole("button", { name: "Submit review" }).click();
    await vis(d.getByText("The score must be between 0 and 10"));
    await d.getByLabel(/^Score/).fill("9.5");
    const out = [];
    H["POST /project-submissions/801/review"] = () => err(400, "SCORE_OUT_OF_RANGE", "raw");
    await d.getByRole("button", { name: "Submit review" }).click();
    await page.getByRole("dialog").filter({ hasText: "Approve this project?" }).getByRole("button", { name: "Approve" }).click();
    await vis(d.getByText("The score is outside the allowed range."));
    out.push("SCORE_OUT_OF_RANGE → under the score");
    for (const [status, code, title] of [[409, "NOT_LATEST_VERSION", "A newer version exists"], [409, "ALREADY_APPROVED", "Already approved"], [400, "INVALID_REVIEW_STATUS", "Choose an outcome"]]) {
      H["POST /project-submissions/801/review"] = () => err(status, code, "raw");
      await d.getByRole("button", { name: "Submit review" }).click();
      await page.getByRole("dialog").filter({ hasText: "Approve this project?" }).getByRole("button", { name: "Approve" }).click();
      const e = d.getByTestId("review-error");
      await vis(e.getByText(title));
      await noRaw(e);
      out.push(`${code} → "${title}"`);
    }
    await noSideScroll(page);
    await shot(page, "forced-review-errors");
    return `form uses 0–10 from the server (11 rejected); ${out.join("; ")}`;
  });
  await ctx.close();
}

// =================================================================================================
const run = async (name, fn) => { if (!ONLY || ONLY === name) await fn(); };
await run("trainer", () => trainer(1280, 800));
await run("trainer", () => trainer(375, 812));
await run("student", () => student(1280, 800));
await run("student", () => student(375, 812));
await run("e2e", () => e2e(1280, 800));
await run("e2e", () => e2e(375, 812));
await run("forced-student", () => forcedStudent(1280, 800));
await run("forced-student", () => forcedStudent(375, 812));
await run("forced-trainer", () => forcedTrainer(1280, 800));
await run("forced-trainer", () => forcedTrainer(375, 812));

await browser.close();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed; console problems: ${consoleProblems.length}`);
for (const c of consoleProblems) console.log("  " + c);
writeFileSync(new URL(`./output/capstone-results${ONLY ? "-" + ONLY : ""}.json`, import.meta.url), JSON.stringify({ results, consoleProblems }, null, 2));
process.exit(passed === results.length && consoleProblems.length === 0 ? 0 : 1);
