// Epic 2 (ELAM-2) browser checks — headed Chromium at 1280 and 375 px against the dev server with MSW on.
import "./mock-guard.mjs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const BASE = "http://localhost:5173";
const SHOTS = fileURLToPath(new URL("./output/screens/", import.meta.url));
const results = [];
const consoleProblems = [];
let current = "";

const browser = await chromium.launch({ headless: !!process.env.HEADLESS, slowMo: 40, executablePath: process.env.CHROMIUM_PATH || undefined });

async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => consoleProblems.push(`[${current}] pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" && /Failed to load resource/.test(t)) return; // expected 4xx from the fake API
    if (m.type() === "error" || (m.type() === "warning" && /Warning|React|Missing|aria|Dialog/i.test(t))) consoleProblems.push(`[${current}] ${m.type()}: ${t.slice(0, 300)}`);
  });
  return { ctx, page };
}

const ROLE_OF = { "admin@edunet.org": "Super Admin", "trainer@edunet.org": "Trainer", "student@edunet.org": "Student" };
async function login(page, email = "admin@edunet.org", password = "Admin@123") {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Sign in as").selectOption({ label: ROLE_OF[email] });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

async function check(id, desc, fn) {
  current = id;
  try {
    const evidence = await fn();
    results.push({ id, desc, ok: true, evidence: evidence ?? "" });
    console.log(`PASS ${id} ${desc}${evidence ? ` — ${evidence}` : ""}`);
  } catch (e) {
    results.push({ id, desc, ok: false, evidence: String(e.message).split("\n")[0].slice(0, 300) });
    console.log(`FAIL ${id} ${desc} — ${String(e.message).split("\n").slice(0, 4).join(" | ")}`);
  }
}

const expectVisible = async (loc, timeout = 5000) => { await loc.first().waitFor({ state: "visible", timeout }); };
const toast = (page, text) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const dialog = (page) => page.getByRole("dialog");
const pick = async (sel, text) => { const v = await sel.locator("option").filter({ hasText: text }).first().getAttribute("value"); await sel.selectOption(v); };
const closeDlg = async (page) => { await dialog(page).getByRole("button", { name: /^(Close|Cancel)$/ }).first().click(); await dialog(page).waitFor({ state: "detached" }); };
const rowOf = (page, text) => page.getByRole("row").filter({ hasText: text });
const shot = (page, name) => page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: true });
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const expect_enabled = async (loc, timeout = 5000) => { const end = Date.now() + timeout; while (Date.now() < end) { if (await loc.isEnabled()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error("button stayed disabled"); };
const go = async (page, path) => { await page.goto(`${BASE}${path}`); await page.waitForLoadState("networkidle"); };
const FORBIDDEN_TEXT = /\bF\d{1,2}\b|planned for Day|\bDay \d\b|ELAM-\d|<\w+ \/>/;
const noDevText = async (page) => { const t = await page.locator("main").innerText(); const m = t.match(FORBIDDEN_TEXT); assert(!m, `developer text shown: "${m?.[0]}"`); };

// ======================= Desktop 1280 =======================
{
  const { ctx, page } = await newPage(1280, 800);
  await login(page);

  // ---------- Programs (ELAM-91) ----------
  await check("ELAM-109", "Programs list shows seeded programs, archived row muted with Edit disabled", async () => {
    await go(page, "/admin/programs");
    await expectVisible(rowOf(page, "Faculty Development Program 2024"));
    const n = await page.locator("tbody tr").count();
    assert(n === 5, `expected 5 rows, got ${n}`);
    const fdp = rowOf(page, "Faculty Development Program 2024");
    await expectVisible(fdp.getByText("Archived"));
    const edit = fdp.getByRole("button", { name: /^Edit .*Reactivate this program to edit it/ });
    assert((await edit.getAttribute("aria-disabled")) === "true", "archived Edit not aria-disabled");
    await expectVisible(page.getByRole("radio", { name: /All \(5\)/ }));
    await noDevText(page);
    await shot(page, "d-programs-list");
    return "5 rows; FDP Archived; Edit aria-disabled with reason";
  });

  await check("ELAM-109b", "Status filter shows only archived programs", async () => {
    await page.getByRole("radio", { name: /Archived \(1\)/ }).click();
    // Wait for the list to apply the filter (was: counted at once, which raced on slow runs and left the filter on Archived).
    const n = await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 1, null, { timeout: 5000 }).then(() => 1, async () => page.locator("tbody tr").count());
    await page.getByRole("radio", { name: /All \(5\)/ }).click();
    assert(n === 1, `archived filter count ${n}`);
    await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 5, null, { timeout: 5000 });
    return "Archived (1) → 1 row";
  });

  await check("ELAM-110", "Create program: validation, team size rules, success toast", async () => {
    await page.getByRole("button", { name: "New program" }).click();
    await expectVisible(dialog(page));
    const team = page.getByLabel("Maximum team size");
    assert(await team.isDisabled(), "team size should be disabled for SOLO default");
    await page.getByLabel("Program name").fill("");
    await page.getByRole("button", { name: "Create program" }).click();
    await expectVisible(dialog(page).getByText(/required|Pick|at least one/i));
    await shot(page, "d-program-create-errors");
    await page.getByLabel("Program name").fill("Women in Tech 2026");
    await page.getByLabel("Sponsor").fill("Microsoft · Edunet Foundation");
    await page.getByRole("group", { name: "Years of study" }).getByText("Year 3").click();
    await page.getByRole("group", { name: "Branches" }).getByText("Computer Science").click();
    await page.getByRole("radiogroup", { name: "Gender" }).getByRole("radio", { name: "Female" }).click();
    await page.getByRole("radiogroup", { name: "Project mode" }).getByRole("radio", { name: "Team", exact: true }).click();
    assert(await team.isEnabled(), "team size should enable for TEAM");
    await page.getByLabel("Certificate template").selectOption({ label: "Co-branded with sponsor" });
    await team.fill("12");
    await page.getByRole("button", { name: "Create program" }).click();
    await expectVisible(dialog(page).getByText(/2.*10/));
    await team.fill("4");
    await page.getByRole("button", { name: "Create program" }).click();
    await expectVisible(toast(page, 'Program "Women in Tech 2026" created'));
    await dialog(page).waitFor({ state: "detached" });
    const row = rowOf(page, "Women in Tech 2026");
    await expectVisible(row.getByText("Teams · up to 4"));
    await expectVisible(row.getByText("Women only"));
    return "errors shown; team 12 rejected; created row 'Teams · up to 4', 'Women only'";
  });

  await check("ELAM-111", "Edit program saves; unsaved changes ask before closing", async () => {
    await rowOf(page, "Skills4Future — Advanced Course").getByRole("button", { name: /^Edit Skills4Future — Advanced Course$/ }).click();
    await expectVisible(dialog(page));
    assert((await page.getByLabel("Program name").inputValue()) === "Skills4Future — Advanced Course", "form not prefilled");
    await page.getByLabel("Pass mark %").fill("55");
    await page.keyboard.press("Escape");
    await expectVisible(page.getByText("Discard your changes?"));
    await shot(page, "d-program-discard");
    await page.getByRole("button", { name: "Keep editing" }).click();
    await page.waitForTimeout(600);
    assert(await dialog(page).isVisible(), "Keep editing closed the dialog");
    assert((await toast(page, "Changes saved").count()) === 0, "Keep editing submitted the form");
    assert((await page.getByLabel("Pass mark %").inputValue()) === "55", "edit lost");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expectVisible(toast(page, "Changes saved"));
    await dialog(page).waitFor({ state: "detached" });
    await expectVisible(rowOf(page, "Skills4Future — Advanced Course").getByText("55%"));
    return "prefilled; Escape → discard prompt; saved 55%";
  });

  await check("ELAM-112a", "Delete program with active batch is blocked and lists the batch", async () => {
    await page.getByRole("button", { name: "Delete Skills4Future — Foundation Course" }).click();
    await page.getByRole("button", { name: "Delete program" }).click();
    await expectVisible(dialog(page).getByText("S4F-2026-001"));
    await expectVisible(dialog(page).getByRole("alert"));
    await shot(page, "d-program-delete-blocked");
    const txt = await dialog(page).getByRole("alert").innerText();
    await closeDlg(page);
    return txt.replace(/\s+/g, " ").slice(0, 120);
  });

  await check("ELAM-112b", "Archive program with active batch is blocked", async () => {
    await page.getByRole("button", { name: "Archive Skills4Future — Foundation Course" }).click();
    await page.getByRole("button", { name: "Archive program" }).click();
    await expectVisible(dialog(page).getByRole("alert"));
    await closeDlg(page);
    return "blocked with alert";
  });

  await check("ELAM-112c", "Delete program with only closed batches offers Archive instead", async () => {
    await page.getByRole("button", { name: "Delete AICTE Green Skills 2025" }).click();
    await page.getByRole("button", { name: "Delete program" }).click();
    await expectVisible(page.getByRole("button", { name: "Archive instead" }));
    await expectVisible(dialog(page).getByText("AICTE-2025-004"));
    await shot(page, "d-program-archive-instead");
    await page.getByRole("button", { name: "Archive instead" }).click();
    await expectVisible(toast(page, '"AICTE Green Skills 2025" archived'));
    await expectVisible(rowOf(page, "AICTE Green Skills 2025").getByText("Archived"));
    return "Archive instead → archived";
  });

  await check("ELAM-112d", "Reactivate archived program; delete unused program", async () => {
    await page.getByRole("button", { name: "Reactivate Faculty Development Program 2024" }).click();
    await page.getByRole("button", { name: "Reactivate", exact: true }).click();
    await expectVisible(toast(page, "is active again"));
    await expectVisible(rowOf(page, "Faculty Development Program 2024").getByText("Active"));
    await page.getByRole("button", { name: "Delete Women in Tech 2026" }).click();
    await page.getByRole("button", { name: "Delete program" }).click();
    await expectVisible(toast(page, '"Women in Tech 2026" deleted'));
    await rowOf(page, "Women in Tech 2026").waitFor({ state: "detached" });
    return "FDP Active; new program deleted";
  });

  // ---------- Institutions (ELAM-10) ----------
  await check("ELAM-41", "Institutions list, search and status filter", async () => {
    await go(page, "/admin/institutions");
    await expectVisible(rowOf(page, "GECN-MH-014"));
    assert((await page.locator("tbody tr").count()) === 5, "expected 5 rows");
    await page.getByLabel("Search institutions").fill("kolhapur");
    await expectVisible(page.getByText(/1 of 5/));
    assert((await page.locator("tbody tr").count()) === 1, "search should leave 1");
    await page.getByLabel("Search institutions").fill("");
    await page.getByRole("radio", { name: /Archived \(1\)/ }).click();
    await expectVisible(rowOf(page, "GPP-MH-031"));
    await page.getByRole("radio", { name: /All/ }).click();
    await noDevText(page);
    await shot(page, "d-institutions-list");
    return "5 rows; 'kolhapur' → 1 of 5; archived filter";
  });

  await check("ELAM-42a", "Create institution: validation and success with code in capitals", async () => {
    await page.getByRole("button", { name: "New institution" }).click();
    await page.getByRole("button", { name: /^(Add|Create|Save)/ }).last().click();
    await expectVisible(dialog(page).locator("[id$='-error']"));
    await page.getByLabel("Institution name").fill("Sardar Patel Institute of Technology");
    await page.getByLabel("Code").fill("spit-mh-101");
    await page.getByLabel("State").selectOption("Maharashtra");
    await page.getByLabel("District").fill("Mumbai");
    await page.getByLabel("Contact person").fill("Dr. Neha Shah");
    await page.getByLabel("Mobile number").fill("12345");
    await page.getByLabel("Email").fill("tpo@spit.ac.in");
    await page.getByRole("button", { name: /^(Add|Create|Save)/ }).last().click();
    await expectVisible(page.locator("#contact_phone-error"));
    const phoneErr = await page.locator("#contact_phone-error").innerText();
    await page.getByLabel("Mobile number").fill("9876543210");
    await page.getByRole("button", { name: /^(Add|Create|Save)/ }).last().click();
    await expectVisible(toast(page, '"Sardar Patel Institute of Technology" added'));
    await expectVisible(rowOf(page, "SPIT-MH-101"));
    return `phone error "${phoneErr}"; saved as SPIT-MH-101`;
  });

  await check("ELAM-42b", "Duplicate active code shows a Code field error", async () => {
    await page.getByRole("button", { name: "New institution" }).click();
    await page.getByLabel("Institution name").fill("Duplicate PSG");
    await page.getByLabel("Code").fill("psg");
    await page.getByLabel("State").selectOption("Tamil Nadu");
    await page.getByLabel("District").fill("Coimbatore");
    await page.getByLabel("Contact person").fill("Someone");
    await page.getByLabel("Mobile number").fill("9876543210");
    await page.getByLabel("Email").fill("x@psg.ac.in");
    await page.getByRole("button", { name: /^(Add|Create|Save)/ }).last().click();
    await expectVisible(page.locator("#code-error"));
    const msg = await page.locator("#code-error").innerText();
    await shot(page, "d-institution-duplicate");
    return `Code error: "${msg}"`;
  });

  await check("ELAM-42c", "Archived code offers to reactivate the existing institution", async () => {
    await page.getByLabel("Code").fill("gpp-mh-031");
    await page.getByRole("button", { name: /^(Add|Create|Save)/ }).last().click();
    await expectVisible(page.getByText("This code belongs to an archived institution"));
    await shot(page, "d-institution-archived-code");
    await page.getByRole("button", { name: "Reactivate existing institution" }).click();
    await expectVisible(toast(page, '"Government Polytechnic, Pune" is active again'));
    await dialog(page).waitFor({ state: "detached" });
    await expectVisible(rowOf(page, "GPP-MH-031").getByText("Active"));
    return "warning + reactivate → Active";
  });

  await check("ELAM-116", "Edit institution saves", async () => {
    await page.getByRole("button", { name: /^Edit ITI Pusa$/ }).click();
    assert((await page.getByLabel("Code").inputValue()) === "ITI-PUSA", "code prefill");
    await page.getByLabel("District").fill("South West Delhi");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expectVisible(toast(page, "Changes saved"));
    await expectVisible(rowOf(page, "ITI-PUSA").getByText("South West Delhi"));
    return "district updated";
  });

  await check("ELAM-117", "Institution lifecycle: blocked, certificates generating, archive, delete", async () => {
    await page.getByRole("button", { name: /^Delete Government College of Engineering, Nagpur$/ }).click();
    await page.getByRole("button", { name: "Delete institution" }).click();
    await expectVisible(dialog(page).getByText("S4F-2026-001"));
    await closeDlg(page);

    await page.getByRole("button", { name: /^Archive KIT's College of Engineering, Kolhapur$/ }).click();
    await page.getByRole("button", { name: "Archive institution" }).click();
    await expectVisible(dialog(page).getByRole("alert"));
    const certTxt = (await dialog(page).getByRole("alert").innerText()).replace(/\s+/g, " ");
    assert(/certificate/i.test(certTxt), `certificate message missing: ${certTxt}`);
    await shot(page, "d-institution-cert-generating");
    await closeDlg(page);

    await page.getByRole("button", { name: /^Archive PSG College of Technology$/ }).click();
    await page.getByRole("button", { name: "Archive institution" }).click();
    await expectVisible(rowOf(page, "PSG College of Technology").getByText("Archived"));

    await page.getByRole("button", { name: /^Delete ITI Pusa$/ }).click();
    await page.getByRole("button", { name: "Delete institution" }).click();
    await rowOf(page, "ITI-PUSA").waitFor({ state: "detached" });
    return `GECN blocked; KITK: "${certTxt.slice(0, 90)}"; PSG archived; ITI deleted`;
  });

  // ---------- Courses (ELAM-12) ----------
  await check("ELAM-45", "Course list shows publish status and module counts", async () => {
    await go(page, "/admin/courses");
    await expectVisible(rowOf(page, "AI Ethics Primer").getByText("Unpublished"));
    await expectVisible(rowOf(page, "Skills4Future Foundation Course").getByText("Published"));
    await noDevText(page);
    await shot(page, "d-courses-list");
    return "Published / Unpublished badges";
  });

  await check("ELAM-130a", "Deleting a course used by batches is blocked", async () => {
    await page.getByRole("button", { name: /^Delete Skills4Future Foundation Course$/ }).click();
    await page.getByRole("button", { name: "Delete course" }).click();
    await expectVisible(dialog(page).getByRole("alert"));
    const t = (await dialog(page).getByRole("alert").innerText()).replace(/\s+/g, " ");
    await closeDlg(page);
    return t.slice(0, 110);
  });

  await check("ELAM-46", "Create course opens its builder with Publish disabled", async () => {
    await page.getByRole("button", { name: "New course" }).click();
    await page.getByRole("button", { name: /^(Create|Save)/ }).last().click();
    await expectVisible(page.locator("#course-title-error"));
    await page.getByLabel("Title").fill("Cloud Basics");
    await page.getByLabel("Description (optional)").fill("Intro to cloud computing.");
    await page.getByRole("button", { name: /^(Create|Save)/ }).last().click();
    await page.waitForURL(/\/admin\/courses\/\d+/);
    await expectVisible(toast(page, '"Cloud Basics" created — now add its modules'));
    const pub = page.getByRole("button", { name: "Publish" });
    assert(await pub.isDisabled(), "Publish should be disabled with 0 modules");
    assert((await pub.getAttribute("aria-describedby")) === "publish-hint", "hint not linked");
    await shot(page, "d-course-builder-empty");
    return `URL ${new URL(page.url()).pathname}; Publish disabled + hint`;
  });

  await check("ELAM-128", "Add video and PDF modules with validation", async () => {
    await page.getByRole("radiogroup", { name: "Material type" }).getByRole("radio", { name: "Video link" }).click();
    await page.getByLabel("Module title").fill("Cloud intro video");
    await page.getByLabel("Video link").fill("youtube.com/x");
    await page.getByRole("button", { name: "Add module" }).click();
    await expectVisible(page.locator("[id$='-url-error']"));
    const urlErr = await page.locator("[id$='-url-error']").innerText();
    await page.getByLabel("Video link").fill("https://www.youtube.com/watch?v=cloud");
    await page.getByRole("button", { name: "Add module" }).click();
    await expectVisible(page.getByTestId("module-row").filter({ hasText: "Cloud intro video" }));

    await page.getByRole("radiogroup", { name: "Material type" }).getByRole("radio", { name: "PDF" }).click();
    await page.getByLabel("Module title").fill("Cloud notes");
    await page.getByLabel("PDF file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expectVisible(page.getByText(/PDF/i).filter({ hasText: /only|must|choose/i }));
    const typeErr = await page.getByText(/PDF/i).filter({ hasText: /only|must|choose/i }).first().innerText();
    await page.getByLabel("PDF file").setInputFiles({ name: "cloud-notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%mock\n") });
    await page.getByRole("button", { name: "Add module" }).click();
    await expectVisible(page.getByTestId("module-row").filter({ hasText: "Cloud notes" }));
    assert((await page.getByTestId("module-row").count()) === 2, "expected 2 modules");
    await shot(page, "d-course-builder-modules");
    return `url error "${urlErr}"; file error "${typeErr}"; 2 modules`;
  });

  await check("ELAM-130b", "Publish course once it has modules", async () => {
    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByRole("button", { name: "Publish course" }).click();
    await expectVisible(page.locator("main").getByText("Published", { exact: true }));
    return "Published badge";
  });

  await check("ELAM-127", "Reorder modules with arrows and drag-and-drop", async () => {
    await go(page, "/admin/courses/1");
    const titles = async () => (await page.getByTestId("module-row").allInnerTexts()).map((t) => t.split("\n").find((l) => /[a-z]{3}/i.test(l) && !/^\d+$/.test(l)));
    const before = await titles();
    await page.getByRole("button", { name: "Move Welcome and orientation down" }).click();
    await expectVisible(toast(page, "Module order saved"));
    const afterArrow = await titles();
    assert(afterArrow[1]?.includes("Welcome"), `arrow move failed: ${afterArrow}`);
    const rows = page.getByTestId("module-row");
    await rows.nth(2).dragTo(rows.nth(0));
    await page.waitForTimeout(800);
    const afterDrag = await titles();
    assert(afterDrag[0]?.includes("Capstone"), `drag failed: ${afterDrag}`);
    const first = await rows.nth(0).innerText();
    assert(/^\s*1/.test(first) || first.includes("1"), "sequence numbering");
    await shot(page, "d-course-reorder");
    return `${before.join(" / ")} → ${afterDrag.join(" / ")}`;
  });

  await check("ELAM-129", "Edit module and course details", async () => {
    await page.getByRole("button", { name: "Edit Welcome and orientation" }).click();
    await expectVisible(dialog(page));
    await dialog(page).getByLabel("Module title").fill("Welcome and course tour");
    await dialog(page).getByRole("button", { name: "Save module" }).click();
    await dialog(page).waitFor({ state: "detached" });
    await expectVisible(page.getByTestId("module-row").filter({ hasText: "Welcome and course tour" }));
    await page.getByRole("button", { name: "Edit details" }).click();
    await page.getByLabel("Description (optional)").fill("Updated description for the course.");
    await dialog(page).getByRole("button", { name: /Save/ }).click();
    await expectVisible(toast(page, "Course details saved"));
    await expectVisible(page.getByText("Updated description for the course."));
    return "module renamed; description saved";
  });

  await check("ELAM-130c", "Module with student progress can't be deleted; other module can", async () => {
    await page.getByRole("button", { name: "Delete Green skills basics" }).click();
    await page.getByRole("button", { name: "Delete module" }).click();
    await expectVisible(dialog(page).getByRole("alert"));
    const t = (await dialog(page).getByRole("alert").innerText()).replace(/\s+/g, " ");
    await closeDlg(page);
    await page.getByRole("button", { name: "Delete Capstone project guide" }).click();
    await page.getByRole("button", { name: "Delete module" }).click();
    await page.getByTestId("module-row").filter({ hasText: "Capstone project guide" }).waitFor({ state: "detached" });
    assert((await page.getByTestId("module-row").count()) === 2, "should be 2 modules");
    return t.slice(0, 100);
  });

  await check("ELAM-127b", "Unknown course shows a friendly not-found", async () => {
    await go(page, "/admin/courses/9999");
    await expectVisible(page.getByText("Course not found"));
    return "Course not found";
  });

  // ---------- Batches (ELAM-14) ----------
  await check("ELAM-49", "Batch list with search, status and program filters", async () => {
    await go(page, "/admin/batches");
    await expectVisible(rowOf(page, "S4F-2026-001"));
    assert((await page.locator("tbody tr").count()) === 11, "11 batches"); // Edit-form check: + FDP-2026-001 (was 10); Epic 4: + S4FA-2026-001 (was 6); Epic 5: + S4F-2025-008, S4F-2025-009 (was 7); Solo permission: + S4FA-2026-002 (was 9)
    await page.getByLabel("Filter by status").selectOption({ label: "Closed" });
    assert((await page.locator("tbody tr").count()) === 5, "5 closed"); // Epic 5: + S4F-2025-008, S4F-2025-009 (was 3)
    await page.getByLabel("Filter by status").selectOption({ index: 0 });
    await page.getByLabel("Filter by program").selectOption({ label: "AICTE Green Skills 2025" });
    assert((await page.locator("tbody tr").count()) === 1, "1 AICTE");
    await page.getByRole("button", { name: /Clear/ }).click();
    await page.getByLabel("Search batches").fill("meera");
    const n = await page.locator("tbody tr").count();
    await page.getByLabel("Search batches").fill("");
    await noDevText(page);
    await shot(page, "d-batches-list");
    return `7 rows; Closed → 3; AICTE → 1; 'meera' → ${n}`;
  });

  await check("ELAM-50", "Create batch: only usable choices, date rule, generated code", async () => {
    await page.getByRole("button", { name: "New batch" }).click();
    await expectVisible(dialog(page).getByLabel("Program", { exact: true }));
    const progOpts = await dialog(page).getByLabel("Program", { exact: true }).locator("option").allInnerTexts();
    const courseOpts = await dialog(page).getByLabel("Course", { exact: true }).locator("option").allInnerTexts();
    const trainerOpts = await dialog(page).getByLabel("Trainer", { exact: true }).locator("option").allInnerTexts();
    assert(!progOpts.some((o) => o.includes("Faculty Development")), "archived program offered");
    assert(!courseOpts.some((o) => o.includes("AI Ethics")), "unpublished course offered");
    assert(!trainerOpts.some((o) => o.includes("Arjun")), "inactive trainer offered");
    await page.getByRole("button", { name: "Create batch" }).click();
    await expectVisible(page.getByText("Pick a program"));
    await shot(page, "d-batch-create-errors");
    await pick(dialog(page).getByLabel("Program", { exact: true }), "Skills4Future — Foundation Course");
    await pick(dialog(page).getByLabel("Institution", { exact: true }), "Government College of Engineering, Nagpur");
    await pick(dialog(page).getByLabel("Course", { exact: true }), "Skills4Future Foundation Course");
    await pick(dialog(page).getByLabel("Trainer", { exact: true }), "Meera Iyer");
    await page.getByLabel("Start date").fill("2026-05-01");
    await page.getByLabel("End date").fill("2026-04-01");
    await page.getByRole("button", { name: "Create batch" }).click();
    await expectVisible(page.getByText("End date must be after the start date"));
    await page.getByLabel("End date").fill("2026-08-31");
    await page.getByRole("button", { name: "Create batch" }).click();
    await expectVisible(toast(page, "Batch S4F-2026-004 created"));
    await expectVisible(rowOf(page, "S4F-2026-004"));
    return `options: ${progOpts.length - 1} programs, ${courseOpts.length - 1} courses, ${trainerOpts.length - 1} trainers; created S4F-2026-004`;
  });

  await check("ELAM-135", "Delete empty batch; batch with students is blocked", async () => {
    await page.getByRole("button", { name: /^Delete S4F-2026-002$/ }).click();
    await page.getByRole("button", { name: "Delete batch" }).click();
    await rowOf(page, "S4F-2026-002").waitFor({ state: "detached" });
    await page.getByRole("button", { name: /^Delete S4F-2026-001$/ }).click();
    await page.getByRole("button", { name: "Delete batch" }).click();
    await expectVisible(dialog(page).getByRole("alert"));
    const t = (await dialog(page).getByRole("alert").innerText()).replace(/\s+/g, " ");
    await shot(page, "d-batch-delete-blocked");
    await closeDlg(page);
    return `002 deleted; 001: "${t.slice(0, 90)}"`;
  });

  await check("ELAM-134", "Batch detail page and edit keeps the code", async () => {
    await page.getByRole("link", { name: "S4F-2026-001" }).click();
    await page.waitForURL(/\/admin\/batches\/101/);
    await expectVisible(page.getByRole("heading", { name: "S4F-2026-001" })); // Epic 5 run: wait for the detail page itself, not the list row
    await expectVisible(page.getByText("Ravi Trainer"));
    assert(await page.getByRole("button", { name: /back/i }).first().isEnabled(), "Back should be enabled off the dashboard");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expectVisible(page.getByRole("heading", { name: "Edit batch S4F-2026-001" }));
    await page.getByLabel("End date").fill("2027-05-15");
    await page.getByRole("button", { name: "Save changes" }).click();
    await dialog(page).waitFor({ state: "detached" });
    await expectVisible(page.getByText("15 May 2027"));
    await noDevText(page);
    await shot(page, "d-batch-detail");
    return "detail shown; end date → 15 May 2027; code unchanged";
  });

  await check("ELAM-134b", "Unknown batch shows a friendly not-found", async () => {
    await go(page, "/admin/batches/9999");
    await expectVisible(page.getByRole("link", { name: "Go to batches" }));
    return "not-found with link";
  });

  // ---------- General ----------
  // Updated for ELAM-139: /admin/users is now the built user directory, not a placeholder.
  await check("GEN-1", "Users page is built (no dev text); Back disabled on dashboard", async () => {
    await go(page, "/admin/users");
    await expectVisible(page.getByRole("heading", { level: 1, name: "Users" }));
    await noDevText(page);
    await expectVisible(page.getByRole("link", { name: "Users" }));
    await go(page, "/admin");
    assert(await page.getByRole("button", { name: /back/i }).first().isDisabled(), "Back should be disabled on dashboard");
    await shot(page, "d-users-placeholder");
    return "Users directory; no feature/day text; Back disabled on /admin";
  });

  await ctx.close();
}

// ======================= Non-admin =======================
{
  const { ctx, page } = await newPage(1280, 800);
  await check("GEN-2", "Fake API refuses non-admin tokens (403) and the guard blocks the page", async () => {
    await login(page, "student@edunet.org", "Student@123");
    const status = await page.evaluate(async () => (await fetch("http://localhost:4000/api/programs", { headers: { Authorization: "Bearer mock-token-3" } })).status);
    assert(status === 403, `expected 403 got ${status}`);
    await page.goto(`${BASE}/admin/programs`);
    await page.waitForURL(/\/403/);
    return "student token → 403; /admin/programs → /403";
  });
  await ctx.close();
}

// ======================= Mobile 375 =======================
{
  const { ctx, page } = await newPage(375, 812);
  await login(page);
  const noPageScroll = async () => {
    const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    assert(sw <= cw, `page scrolls sideways: ${sw} > ${cw}`);
  };
  const tableScrolls = async () => page.evaluate(() => { const w = document.querySelector("table")?.parentElement; return !!w && w.scrollWidth > w.clientWidth && getComputedStyle(w).overflowX === "auto"; });
  const dialogFits = async () => {
    const b = await dialog(page).boundingBox();
    assert(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= 375 && b.y + b.height <= 812, `dialog outside screen: ${JSON.stringify(b)}`);
    return `${Math.round(b.width)}×${Math.round(b.height)}`;
  };

  for (const [id, path, name, ready] of [
    ["M-109", "/admin/programs", "m-programs-list", "Faculty Development Program 2024"],
    ["M-41", "/admin/institutions", "m-institutions-list", "GECN-MH-014"],
    ["M-45", "/admin/courses", "m-courses-list", "AI Ethics Primer"],
    ["M-49", "/admin/batches", "m-batches-list", "S4F-2026-001"],
  ]) {
    await check(id, `375px ${path}: no page sideways scroll, table scrolls inside its card`, async () => {
      await go(page, path);
      await expectVisible(page.getByText(ready));
      await noPageScroll();
      assert(await tableScrolls(), "table wrapper doesn't scroll horizontally");
      await shot(page, name);
      return "page fits; table scrolls in card";
    });
  }

  await check("M-110", "375px program dialog fits the screen and its body scrolls", async () => {
    await go(page, "/admin/programs");
    await page.getByRole("button", { name: "New program" }).click();
    await expectVisible(dialog(page));
    const size = await dialogFits();
    await noPageScroll();
    await page.screenshot({ path: `${SHOTS}m-program-dialog.png` });
    const scrolls = await page.evaluate(() => { const b = [...document.querySelectorAll("[role=dialog] div")].find((d) => getComputedStyle(d).overflowY === "auto"); return !!b && b.scrollHeight > b.clientHeight; });
    assert(scrolls, "dialog body should scroll");
    assert(await page.getByRole("button", { name: "Create program" }).isVisible(), "submit not visible");
    await closeDlg(page);
    return `dialog ${size}; body scrolls; footer visible`;
  });

  await check("M-112", "375px confirm dialog with blocking batches fits", async () => {
    await page.getByRole("button", { name: "Delete Skills4Future — Foundation Course" }).click();
    await page.getByRole("button", { name: "Delete program" }).click();
    await expectVisible(dialog(page).getByRole("alert"));
    const size = await dialogFits();
    await page.screenshot({ path: `${SHOTS}m-program-delete-blocked.png` });
    await closeDlg(page);
    return size;
  });

  await check("M-42", "375px institution dialog fits", async () => {
    await go(page, "/admin/institutions");
    await page.getByRole("button", { name: "New institution" }).click();
    const size = await dialogFits();
    await page.screenshot({ path: `${SHOTS}m-institution-dialog.png` });
    await closeDlg(page);
    return size;
  });

  await check("M-127", "375px course builder fits; arrows reorder", async () => {
    await go(page, "/admin/courses/1");
    await expectVisible(page.getByTestId("module-row").first());
    await noPageScroll();
    // Wait for the save request itself, then the toast (with room for a slow first render), then check the new order.
    const btn = page.getByRole("button", { name: "Move Capstone project guide up" });
    await btn.waitFor({ state: "visible" });
    await expect_enabled(btn);
    const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && /\/api\/courses\/1\/modules\/order$/.test(new URL(r.url()).pathname), { timeout: 15000 });
    await btn.click();
    const res = await saved;
    assert(res.status() === 200, `order save ${res.status()}`);
    await expectVisible(toast(page, "Module order saved"), 10000);
    const names = (await page.getByTestId("module-row").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
    const cap = names.findIndex((t) => t.includes("Capstone project guide"));
    assert(cap >= 0 && cap < names.length - 1, `Capstone not moved up: ${names.join(" | ")}`);
    await noPageScroll();
    await shot(page, "m-course-builder");
    return `fits; PATCH order 200; toast; Capstone now at position ${cap + 1} of ${names.length}`;
  });

  await check("M-50", "375px batch dialog fits; detail page fits", async () => {
    await go(page, "/admin/batches");
    await page.getByRole("button", { name: "New batch" }).click();
    await expectVisible(dialog(page).getByLabel("Program", { exact: true }));
    const size = await dialogFits();
    await page.screenshot({ path: `${SHOTS}m-batch-dialog.png` });
    await closeDlg(page);
    await page.getByRole("link", { name: "S4F-2026-001" }).click();
    await expectVisible(page.getByText("Ravi Trainer"));
    await noPageScroll();
    await shot(page, "m-batch-detail");
    return `dialog ${size}; detail fits`;
  });

  await ctx.close();
}

await browser.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
console.log(consoleProblems.length ? `Console problems:\n${consoleProblems.join("\n")}` : "Console: no JS or React errors/warnings");
writeFileSync(new URL("./output/results.json", import.meta.url), JSON.stringify({ results, consoleProblems }, null, 2));
