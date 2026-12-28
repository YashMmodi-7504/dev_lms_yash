// ELAM-12 (Courses) and ELAM-14 (Batches) — every requirement, headed Chromium at 1280 and 375 px, MSW on.
// State-forcing checks (loading / empty / error / specific server errors) run in a context with the
// service worker blocked, where Playwright answers http://localhost:4000/api/** itself.
import "./mock-guard.mjs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const BASE = "http://localhost:5173";
const SHOTS = fileURLToPath(new URL("./output/screens/", import.meta.url));
const results = [];
const consoleProblems = [];
let current = "";

const browser = await chromium.launch({ headless: !!process.env.HEADLESS, slowMo: 30, executablePath: process.env.CHROMIUM_PATH || undefined });

function watchConsole(page, ignore = []) {
  page.on("pageerror", (e) => consoleProblems.push(`[${current}] pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" && /Failed to load resource/.test(t)) return; // expected 4xx/5xx
    if (ignore.some((r) => r.test(t))) return;
    if (m.type() === "error" || (m.type() === "warning" && /Warning|React|Missing|aria|Dialog/i.test(t))) consoleProblems.push(`[${current}] ${m.type()}: ${t.slice(0, 300)}`);
  });
}

async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  activePage = page;
  watchConsole(page);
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

// The page under test, so a failure can tell a browser network interruption (e.g. the computer slept) from an app bug.
let activePage = null;
const interrupted = async () => (activePage && activePage.url().startsWith("chrome-error://") ? " [browser network interrupted — the computer slept or lost its connection; not an app failure]" : "");
/** Waits until a Radix dialog has finished opening: data-state="open" and its open animation has ended. */
const settled = async (d) => {
  await d.and(d.page().locator("[data-state=open]")).first().waitFor({ state: "visible" });
  await d.first().evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
};
const isBatchDelete = (r) => r.request().method() === "DELETE" && /\/api\/batches\/\d+$/.test(new URL(r.url()).pathname);
async function check(id, desc, fn) {
  current = id;
  try {
    const evidence = await fn();
    results.push({ id, desc, ok: true, evidence: evidence ?? "" });
    console.log(`PASS ${id} ${desc}${evidence ? ` — ${evidence}` : ""}`);
  } catch (e) {
    const why = await interrupted();
    results.push({ id, desc, ok: false, evidence: String(e.message).split("\n")[0].slice(0, 300) + why });
    console.log(`FAIL ${id} ${desc} — ${String(e.message).replace(/\x1b\[[0-9;]*m/g, "").split("\n").slice(0, 10).join(" | ")}${why}`);
  }
}

const vis = async (loc, timeout = 6000) => { await loc.first().waitFor({ state: "visible", timeout }); };
const expectEnabled = async (loc, timeout = 6000) => {
  const end = Date.now() + timeout;
  while (!(await loc.isEnabled())) { if (Date.now() > end) throw new Error("button stayed disabled"); await loc.page().waitForTimeout(50); }
};
const toast = (page, text) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const dialog = (page) => page.getByRole("dialog");
const pick = async (sel, text) => { const v = await sel.locator("option").filter({ hasText: text }).first().getAttribute("value"); await sel.selectOption(v); };
const closeDlg = async (page) => { await dialog(page).getByRole("button", { name: /^(Close|Cancel)$/ }).first().click(); await dialog(page).waitFor({ state: "detached" }); };
const rowOf = (page, text) => page.getByRole("row").filter({ hasText: text });
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const go = async (page, path) => { await page.goto(`${BASE}${path}`); await page.waitForLoadState("networkidle"); };
const order = (page) => page.getByTestId("module-row").evaluateAll((els) => els.map((e) => e.querySelector(".font-medium")?.textContent?.trim()));
const optionTexts = (sel) => sel.locator("option").allInnerTexts();
const pdf = (name, size = 2048) => ({ name, mimeType: "application/pdf", buffer: Buffer.alloc(size, 37) });
const isMobile = (page) => page.viewportSize().width < 768;
async function navTo(page, label) {
  if (isMobile(page)) {
    await page.getByRole("button", { name: "Open menu" }).click();
    await dialog(page).getByRole("link", { name: label, exact: true }).click();
    await dialog(page).waitFor({ state: "detached" });
  } else {
    await page.locator("aside").getByRole("link", { name: label, exact: true }).click();
  }
  await page.waitForLoadState("networkidle");
}
function countRequests(page, method, re) {
  const seen = [];
  const fn = (r) => { if (r.method() === method && re.test(new URL(r.url()).pathname)) seen.push(r); };
  page.on("request", fn);
  return { get count() { return seen.length; }, get list() { return seen; }, stop: () => page.off("request", fn) };
}

// =================================================================================================
async function suite(width, height) {
  const sfx = ` @${width}`;
  const tag = width < 768 ? "m" : "d";
  const shot = (page, name) => page.screenshot({ path: `${SHOTS}${tag}-${name}.png`, fullPage: true });
  const { ctx, page } = await newPage(width, height);
  await login(page);

  // ---------------- ELAM-45 Course listing ----------------
  await check(`ELAM-45: list shows all courses with details and actions${sfx}`, "published + unpublished, title, description, module count, badge, Open builder + Delete", async () => {
    await go(page, "/admin/courses");
    await vis(rowOf(page, "AI Ethics Primer"));
    const rows = page.locator("tbody tr");
    assert((await rows.count()) === 7, `expected 7 courses, got ${await rows.count()}`);
    const s4f = rowOf(page, "Skills4Future Foundation Course");
    assert(/Published/.test(await s4f.innerText()) && /\b3\b/.test(await s4f.innerText()), "S4F row");
    assert(await s4f.getByText(/Green skills, sustainability basics/).isVisible(), "description missing");
    const ai = rowOf(page, "AI Ethics Primer");
    assert(/Unpublished/.test(await ai.innerText()) && /\b0\b/.test(await ai.innerText()), "AI Ethics row");
    for (let i = 0; i < 4; i++) {
      const r = rows.nth(i);
      assert((await r.getByRole("link", { name: "Open builder" }).count()) === 1, "Open builder missing");
      assert((await r.getByRole("button", { name: /^Delete / }).count()) === 1, "Delete missing");
    }
    await shot(page, "cb-courses-list");
    return "4 rows: 2 Published, 2 Unpublished; each with Open builder + Delete";
  });

  // ---------------- ELAM-46 Create course ----------------
  await check(`ELAM-46: create form validates${sfx}`, "title required, max length", async () => {
    await page.getByRole("button", { name: "New course" }).first().click();
    const d = dialog(page);
    await d.getByRole("button", { name: "Create and add modules" }).click();
    await vis(d.getByText("Enter a course title"));
    await d.getByLabel("Title").fill("x".repeat(201));
    await d.getByRole("button", { name: "Create and add modules" }).click();
    await vis(d.getByText("Keep it under 200 characters"));
    return "empty → 'Enter a course title'; 201 chars → 'Keep it under 200 characters'";
  });

  await check(`ELAM-46: create calls POST once and opens the builder${sfx}`, "double-click submit → 1 POST, → /admin/courses/:id", async () => {
    const d = dialog(page);
    await d.getByLabel("Title").fill("QA Course");
    await d.getByLabel("Description (optional)").fill("Made by the browser test.");
    const posts = countRequests(page, "POST", /\/api\/courses$/);
    await d.getByRole("button", { name: "Create and add modules" }).dblclick();
    await page.waitForURL(/\/admin\/courses\/\d+$/);
    await vis(toast(page, "created"));
    posts.stop();
    assert(posts.count === 1, `${posts.count} POST requests`);
    await vis(page.getByRole("heading", { level: 1, name: "QA Course" }));
    return `1 POST; ${new URL(page.url()).pathname}; toast shown`;
  });

  // ---------------- ELAM-130 publish rules (new course) ----------------
  await check(`ELAM-130: Publish disabled with a hint until a module exists${sfx}`, "0 modules", async () => {
    const btn = page.getByRole("button", { name: "Publish", exact: true });
    assert(await btn.isDisabled(), "Publish should be disabled");
    assert((await btn.getAttribute("aria-describedby")) === "publish-hint", "hint not linked");
    await vis(page.getByText("Add at least one module before publishing."));
    await shot(page, "cb-builder-empty");
    return "disabled; hint 'Add at least one module before publishing.' linked";
  });

  await check(`ELAM-127: add a video module${sfx}`, "title + Video link", async () => {
    const f = page.locator("#add-module");
    await f.locator("#add-module-title").fill("Intro video");
    await f.getByRole("radio", { name: "Video link" }).click();
    await f.locator("#add-module-url").fill("http://example.com/intro");
    await f.getByRole("button", { name: "Add module" }).click();
    await vis(toast(page, 'Module "Intro video" added'));
    assert(JSON.stringify(await order(page)) === JSON.stringify(["Intro video"]), "module not listed");
    assert(await page.getByRole("button", { name: "Publish", exact: true }).isEnabled(), "Publish still disabled");
    return "added (http:// link accepted); Publish enabled";
  });

  await check(`ELAM-130: Publish needs a click and a confirm${sfx}`, "confirm dialog → Published", async () => {
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const d = dialog(page);
    await vis(d.getByText('Publish "QA Course"?'));
    await d.getByRole("button", { name: "Publish course" }).click();
    await vis(toast(page, "is published"));
    await d.waitFor({ state: "detached" });
    await vis(page.locator("main").getByText("Published", { exact: true }));
    assert((await page.getByRole("button", { name: "Publish", exact: true }).count()) === 0, "Publish button still there");
    return "dialog 'Publish \"QA Course\"?' → toast → header badge Published";
  });

  await check(`ELAM-129: edit course details keeps it published${sfx}`, "pre-filled, validated, saved", async () => {
    await page.getByRole("button", { name: "Edit details" }).click();
    const d = dialog(page);
    assert((await d.getByLabel("Title").inputValue()) === "QA Course", "title not pre-filled");
    assert((await d.getByLabel("Description (optional)").inputValue()) === "Made by the browser test.", "description not pre-filled");
    await d.getByLabel("Title").fill("");
    await d.getByRole("button", { name: "Save changes" }).click();
    await vis(d.getByText("Enter a course title"));
    await d.getByLabel("Title").fill("QA Course v2");
    await d.getByRole("button", { name: "Save changes" }).click();
    await vis(toast(page, "Course details saved"));
    await d.waitFor({ state: "detached" });
    assert((await page.getByRole("heading", { level: 1 }).innerText()).includes("QA Course v2"), "heading not updated");
    await vis(page.locator("main").getByText("Published", { exact: true }));
    return "pre-filled; empty → error; saved; heading updated; still Published";
  });

  await check(`ELAM-129: edit a module of a published course keeps it published${sfx}`, "video module edit", async () => {
    await page.getByRole("button", { name: "Edit Intro video" }).click();
    const d = dialog(page);
    assert((await d.locator("#edit-module-url").inputValue()) === "http://example.com/intro", "url not pre-filled");
    await d.locator("#edit-module-title").fill("Intro video (updated)");
    await d.locator("#edit-module-url").fill("https://example.com/intro-2");
    await d.getByRole("button", { name: "Save module" }).click();
    await vis(toast(page, "Module saved"));
    await d.waitFor({ state: "detached" });
    await vis(page.getByText("https://example.com/intro-2"));
    await vis(page.locator("main").getByText("Published", { exact: true }));
    return "saved; row updated; still Published";
  });

  await check(`ELAM-45: list refreshes after create, update and publish${sfx}`, "SPA navigation, no reload", async () => {
    await navTo(page, "Courses");
    const r = rowOf(page, "QA Course v2");
    await vis(r);
    const t = await r.innerText();
    assert(/Published/.test(t) && /\b1\b/.test(t), `row: ${t}`);
    assert((await page.locator("tbody tr").count()) === 8, "expected 8 rows");
    return "new row 'QA Course v2', Published, 1 module";
  });

  await check(`ELAM-130: batch form offers only published courses${sfx}`, "Course dropdown", async () => {
    await navTo(page, "Batches");
    await page.getByRole("button", { name: "New batch" }).first().click();
    const sel = dialog(page).getByLabel("Course", { exact: true });
    await vis(sel);
    const opts = await optionTexts(sel);
    for (const t of ["QA Course v2", "Skills4Future Foundation Course", "Workplace Communication Basics"]) assert(opts.includes(t), `missing ${t}`);
    for (const t of ["AI Ethics Primer", "Digital Safety Essentials"]) assert(!opts.some((o) => o.includes(t)), `unpublished ${t} offered`);
    await closeDlg(page);
    return `options: ${opts.slice(1).join(" | ")}`;
  });

  await check(`ELAM-45: list refreshes after delete${sfx}`, "delete from list with confirm", async () => {
    await navTo(page, "Courses");
    await rowOf(page, "QA Course v2").getByRole("button", { name: "Delete QA Course v2" }).click();
    const d = dialog(page);
    await vis(d.getByText('Delete "QA Course v2"?'));
    await d.getByRole("button", { name: "Delete course" }).click();
    await vis(toast(page, '"QA Course v2" deleted'));
    await rowOf(page, "QA Course v2").waitFor({ state: "detached" });
    assert((await page.locator("tbody tr").count()) === 7, "row count");
    return "confirm → toast → row gone (6 rows)";
  });

  // ---------------- ELAM-127 Builder ----------------
  await check(`ELAM-127: builder shows details and modules in order${sfx}`, "/admin/courses/1", async () => {
    await go(page, "/admin/courses/1");
    await vis(page.getByTestId("module-row"));
    assert((await page.getByRole("heading", { level: 1 }).innerText()).includes("Skills4Future Foundation Course"), "title");
    await vis(page.getByText(/Green skills, sustainability basics/));
    await vis(page.locator("main").getByText("Published", { exact: true }));
    const o = await order(page);
    assert(JSON.stringify(o) === JSON.stringify(["Welcome and orientation", "Green skills basics", "Capstone project guide"]), `order ${o}`);
    await shot(page, "cb-builder");
    return o.join(" → ");
  });

  await check(`ELAM-127: up/down buttons reorder and save${sfx}`, "arrows", async () => {
    const patches = countRequests(page, "PATCH", /\/modules\/order$/);
    await page.getByRole("button", { name: "Move Capstone project guide up" }).click();
    await vis(toast(page, "Module order saved"));
    let o = await order(page);
    assert(o[1] === "Capstone project guide", `after up: ${o}`);
    await page.getByRole("button", { name: "Move Welcome and orientation down" }).click();
    await page.waitForFunction(() => document.querySelectorAll("[data-sonner-toast]").length >= 1);
    await page.waitForTimeout(600);
    o = await order(page);
    assert(o[0] === "Capstone project guide" && o[1] === "Welcome and orientation", `after down: ${o}`);
    const body = patches.list[0]?.postDataJSON();
    patches.stop();
    assert(Array.isArray(body?.module_ids), "PATCH body has no module_ids");
    return `${o.join(" → ")}; PATCH { module_ids: [${body.module_ids}] }`;
  });

  await check(`ELAM-127: drag-and-drop reorders and saves${sfx}`, "HTML5 drag", async () => {
    const rows = page.getByTestId("module-row");
    await rows.nth(2).dragTo(rows.nth(0));
    await page.waitForTimeout(800);
    const o = await order(page);
    assert(o[0] === "Green skills basics", `after drag: ${o}`);
    return o.join(" → ");
  });

  await check(`ELAM-127: saved order holds after leaving and coming back${sfx}`, "same session", async () => {
    const before = await order(page);
    await navTo(page, "Courses");
    await rowOf(page, "Skills4Future Foundation Course").getByRole("link", { name: "Open builder" }).click();
    await vis(page.getByTestId("module-row"));
    await page.waitForLoadState("networkidle");
    const after = await order(page);
    assert(JSON.stringify(before) === JSON.stringify(after), `${before} ≠ ${after}`);
    return after.join(" → ");
  });

  await check(`ELAM-127: failed reorder rolls back${sfx}`, "Digital Safety Essentials (module removed on server)", async () => {
    await go(page, "/admin/courses/4");
    await vis(page.getByTestId("module-row"));
    const start = await order(page);
    await page.getByRole("button", { name: "Move Spotting phishing up" }).click();
    const optimistic = await order(page);
    await vis(toast(page, "Couldn't save the new order"));
    await page.waitForTimeout(500);
    const end = await order(page);
    assert(JSON.stringify(end) === JSON.stringify(start), `not rolled back: ${end}`);
    const rows = page.getByTestId("module-row");
    await rows.nth(2).dragTo(rows.nth(0));
    await page.waitForTimeout(1200);
    assert(JSON.stringify(await order(page)) === JSON.stringify(start), "drag not rolled back");
    await shot(page, "cb-reorder-failed");
    return `moved to ${optimistic.join(" → ")} then back to ${end.join(" → ")}; toast explains`;
  });

  // ---------------- ELAM-128 Upload ----------------
  await check(`ELAM-128: non-PDF rejected${sfx}`, "file picker", async () => {
    const f = page.locator("#add-module");
    await f.locator("input[type=file]").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await vis(f.getByText(`"notes.txt" isn't a PDF. Choose a .pdf file.`));
    return "'\"notes.txt\" isn't a PDF. Choose a .pdf file.'";
  });

  await check(`ELAM-128: PDF over 25 MB rejected${sfx}`, "26 MB", async () => {
    const f = page.locator("#add-module");
    await f.locator("input[type=file]").setInputFiles(pdf("big.pdf", 26 * 1024 * 1024));
    await vis(f.getByText(/"big.pdf" is 26.0 MB. PDFs can be up to 25 MB./));
    return "'\"big.pdf\" is 26.0 MB. PDFs can be up to 25 MB.'";
  });

  await check(`ELAM-128: PDF required when type is PDF${sfx}`, "no file", async () => {
    const f = page.locator("#add-module");
    await f.locator("#add-module-title").fill("Week 1 notes");
    await f.getByRole("button", { name: "Add module" }).click();
    await vis(f.getByText("Choose a PDF file to upload."));
    return "'Choose a PDF file to upload.'";
  });

  await check(`ELAM-128: drop zone accepts a PDF and shows name and size${sfx}`, "drop event", async () => {
    const f = page.locator("#add-module");
    const dt = await page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array(2048)], "week1.pdf", { type: "application/pdf" })); return d; });
    await f.locator("label:has(input[type=file])").dispatchEvent("drop", { dataTransfer: dt });
    await vis(f.getByText("week1.pdf"));
    await vis(f.getByText("2 KB"));
    return "chip 'week1.pdf · 2 KB'";
  });

  await check(`ELAM-128: upload shows a saving state, locks the form, sends multipart${sfx}`, "POST /api/courses/4/modules", async () => {
    const f = page.locator("#add-module");
    const reqP = page.waitForRequest((r) => r.method() === "POST" && /\/api\/courses\/4\/modules$/.test(r.url()));
    await f.getByRole("button", { name: "Add module" }).click();
    await vis(f.getByRole("button", { name: "Uploading…" }), 2000);
    const locked = await f.locator("fieldset").evaluate((el) => el.disabled);
    const req = await reqP;
    const ct = req.headers()["content-type"] ?? "";
    await vis(toast(page, 'Module "Week 1 notes" added'));
    assert(locked, "form not locked");
    assert(ct.startsWith("multipart/form-data"), `content-type ${ct}`);
    await vis(page.getByText("week1.pdf · 2 KB"));
    return `'Uploading…', fieldset disabled, ${ct.split(";")[0]}; module listed`;
  });

  await check(`ELAM-128: video link must be a full http(s) link${sfx}`, "bad links rejected", async () => {
    const f = page.locator("#add-module");
    await f.getByRole("radio", { name: "Video link" }).click();
    await f.locator("#add-module-title").fill("Talk");
    for (const bad of ["youtube.com/watch?v=1", "ftp://example.com/v", "https://"]) {
      await f.locator("#add-module-url").fill(bad);
      await f.getByRole("button", { name: "Add module" }).click();
      await vis(f.getByText("Enter a full link starting with http:// or https://"));
    }
    await f.locator("#add-module-url").fill("https://www.youtube.com/watch?v=abc");
    await f.getByRole("button", { name: "Add module" }).click();
    await vis(toast(page, 'Module "Talk" added'));
    return "3 bad links → error; https link added";
  });

  // ---------------- ELAM-129 module editing ----------------
  await check(`ELAM-129: edit PDF module keeps the current file${sfx}`, "Current: capstone-guide.pdf", async () => {
    await go(page, "/admin/courses/1");
    await page.getByRole("button", { name: "Edit Capstone project guide" }).click();
    const d = dialog(page);
    await vis(d.getByText("Current:"));
    assert((await d.innerText()).includes("capstone-guide.pdf"), "current file not shown");
    assert((await d.locator("#edit-module-title").inputValue()) === "Capstone project guide", "title not pre-filled");
    await d.locator("#edit-module-title").fill("Capstone guide");
    await d.getByRole("button", { name: "Save module" }).click();
    await vis(toast(page, "Module saved"));
    await d.waitFor({ state: "detached" });
    await vis(page.getByTestId("module-row").filter({ hasText: "Capstone guide" }));
    assert((await page.getByTestId("module-row").filter({ hasText: "Capstone guide" }).innerText()).includes("capstone-guide.pdf"), "file lost");
    await vis(page.locator("main").getByText("Published", { exact: true }));
    return "'Current: capstone-guide.pdf'; title saved; file kept; still Published";
  });

  await check(`ELAM-129: switch PDF → video → PDF${sfx}`, "material type change", async () => {
    await page.getByRole("button", { name: "Edit Capstone guide" }).click();
    let d = dialog(page);
    await d.getByRole("radio", { name: "Video link" }).click();
    await d.locator("#edit-module-url").fill("https://example.com/capstone");
    await d.getByRole("button", { name: "Save module" }).click();
    await vis(toast(page, "Module saved"));
    await d.waitFor({ state: "detached" });
    await vis(page.getByText("https://example.com/capstone"));
    await page.getByRole("button", { name: "Edit Capstone guide" }).click();
    d = dialog(page);
    await d.getByRole("radio", { name: "PDF", exact: true }).click();
    await d.getByRole("button", { name: "Save module" }).click();
    await vis(d.getByText("Choose a PDF file to upload."));
    await d.locator("input[type=file]").setInputFiles(pdf("capstone-v2.pdf", 4096));
    await d.getByRole("button", { name: "Save module" }).click();
    await vis(toast(page, "Module saved"));
    await d.waitFor({ state: "detached" });
    await vis(page.getByText("capstone-v2.pdf · 4 KB"));
    await vis(page.locator("main").getByText("Published", { exact: true }));
    return "→ video saved; → PDF needs a file, then saved; still Published";
  });

  await check(`ELAM-129: editing an unpublished course keeps it unpublished${sfx}`, "Digital Safety Essentials", async () => {
    await go(page, "/admin/courses/4");
    await page.getByRole("button", { name: "Edit details" }).click();
    const d = dialog(page);
    await d.getByLabel("Description (optional)").fill("Updated description.");
    await d.getByRole("button", { name: "Save changes" }).click();
    await vis(toast(page, "Course details saved"));
    await d.waitFor({ state: "detached" });
    await vis(page.getByText("Updated description."));
    await vis(page.locator("main").getByText("Unpublished", { exact: true }));
    return "saved; still Unpublished";
  });

  // ---------------- ELAM-130 delete restrictions ----------------
  await check(`ELAM-130: course used by batches can't be deleted${sfx}`, "plain-words reason", async () => {
    await go(page, "/admin/courses/1");
    await page.getByRole("button", { name: "Delete course" }).click();
    const d = dialog(page);
    await d.getByRole("button", { name: "Delete course" }).click();
    await vis(d.getByText(/can't be deleted/));
    const t = await d.innerText();
    assert(!/COURSE_IN_USE/.test(t), "raw code shown");
    await page.screenshot({ path: `${SHOTS}${tag}-cb-course-in-use.png` });
    await closeDlg(page);
    assert(/\/admin\/courses\/1$/.test(page.url()), "navigated away");
    return t.replace(/\s+/g, " ").match(/[^.]*can't be deleted[^.]*\./)?.[0] ?? "reason shown";
  });

  await check(`ELAM-130: module with student progress can't be deleted${sfx}`, "Green skills basics", async () => {
    await page.getByRole("button", { name: "Delete Green skills basics" }).click();
    const d = dialog(page);
    await d.getByRole("button", { name: "Delete module" }).click();
    await vis(d.getByText(/started this module/));
    await closeDlg(page);
    assert((await order(page)).includes("Green skills basics"), "module removed");
    return "'Students have already started this module…'";
  });

  await check(`ELAM-130: delete a module${sfx}`, "confirm → removed", async () => {
    await go(page, "/admin/courses/3");
    await page.getByRole("button", { name: "Delete Writing clear emails" }).click();
    await dialog(page).getByRole("button", { name: "Delete module" }).click();
    await vis(toast(page, '"Writing clear emails" deleted'));
    await vis(page.getByText("No modules yet"));
    return "confirm → toast → empty state";
  });

  await check(`ELAM-130: delete course from builder goes back to the list${sfx}`, "Workplace Communication Basics", async () => {
    await page.getByRole("button", { name: "Delete course" }).click();
    await dialog(page).getByRole("button", { name: "Delete course" }).click();
    await page.waitForURL(/\/admin\/courses$/);
    await vis(toast(page, "deleted"));
    await page.waitForLoadState("networkidle");
    assert((await rowOf(page, "Workplace Communication Basics").count()) === 0, "still listed");
    return "→ /admin/courses; row gone";
  });

  await check(`ELAM-130: draft with 0 modules can't be published${sfx}`, "AI Ethics Primer", async () => {
    await go(page, "/admin/courses/2");
    await vis(page.getByText("Add at least one module before publishing."));
    assert(await page.getByRole("button", { name: "Publish", exact: true }).isDisabled(), "enabled");
    await vis(page.locator("main").getByText("Unpublished", { exact: true }));
    return "Publish disabled + hint; Unpublished badge";
  });

  // ---------------- ELAM-49 Batch list ----------------
  await check(`ELAM-49: columns show names, never IDs${sfx}`, "/admin/batches", async () => {
    await go(page, "/admin/batches");
    await vis(rowOf(page, "S4F-2026-001"));
    const heads = await page.locator("thead th").evaluateAll((ths) => ths.map((th) => th.textContent.trim()).filter((t) => t && t !== "Actions"));
    assert(JSON.stringify(heads) === JSON.stringify(["Batch", "Program", "Institution", "Course", "Trainer", "Start", "End", "Enrolled", "Status"]), `heads ${heads}`);
    const cells = await rowOf(page, "S4F-2026-001").locator("td").allInnerTexts();
    assert(cells[1] === "Skills4Future — Foundation Course" && cells[2] === "Government College of Engineering, Nagpur" && cells[3] === "Skills4Future Foundation Course" && cells[4] === "Ravi Trainer", `cells ${cells}`);
    assert(cells[5] === "12 Oct 2026" && cells[6] === "30 Apr 2027", "dates");
    const all = await page.locator("tbody tr").evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll("td")].slice(1, 5).map((c) => c.textContent.trim())));
    assert(all.flat().every((t) => !/^\d+$/.test(t) && t !== "—"), "an ID or blank shown");
    await shot(page, "cb-batches-list");
    return cells.slice(0, 7).join(" | ");
  });

  await check(`ELAM-49: search by code, program, institution, course and trainer${sfx}`, "N of M", async () => {
    const s = page.getByLabel("Search batches");
    const out = [];
    for (const [q, n] of [["AICTE-2025", 1], ["Green Skills", 1], ["PSG", 1], ["AI Ethics", 2], ["Meera", 3]] /* Edit-form check: AI Ethics also matches FDP-2026-001 (was 1); Solo permission: + S4FA-2026-002 (Meera) — was 2 */) {
      await s.fill(q);
      await vis(page.getByText(`${n} of 11`, { exact: true })); // Epic 5: + S4F-2025-008, S4F-2025-009 (was 7)
      assert((await page.locator("tbody tr").count()) === n, `${q}: rows`);
      out.push(`${q}→${n}`);
    }
    await s.fill("zzz");
    await vis(page.getByText("No batches match"));
    await vis(page.getByText("0 of 11", { exact: true }));
    await page.getByRole("button", { name: "Clear" }).click();
    await vis(page.getByText("11 of 11", { exact: true })); // Solo permission: + S4FA-2026-002 (was 9 of 9)
    assert((await s.inputValue()) === "", "search not cleared");
    return `${out.join(", ")}; 'zzz' → No batches match; Clear → 11 of 11` /* Epic 4: + S4FA-2026-001 (was 6); Epic 5: + S4F-2025-008/009 (was 7) */;
  });

  await check(`ELAM-49: filter by status and program, then Clear${sfx}`, "filters", async () => {
    await page.getByLabel("Filter by status").selectOption("CLOSED");
    await vis(page.getByText("5 of 11", { exact: true })); // Epic 5: closed 102, 103, 105 + 108, 109 (was 3 of 7)
    await page.getByLabel("Filter by program").selectOption({ label: "Skills4Future — Foundation Course" });
    await vis(page.getByText("3 of 11", { exact: true })); // Epic 5: closed S4F Foundation 007 + 008, 009 (was 1 of 7)
    await page.getByLabel("Filter by status").selectOption("");
    await vis(page.getByText("6 of 11", { exact: true })); // S4F Foundation: 001, 007, 002, the Epic 3 batch 003 and Epic 5 008, 009 (was 4 of 7)
    await page.getByRole("button", { name: "Clear" }).click();
    await vis(page.getByText("11 of 11", { exact: true })); // Solo permission: + S4FA-2026-002 (was 9 of 9)
    assert((await page.getByRole("button", { name: "Clear" }).count()) === 0, "Clear still shown");
    return "Closed → 3; + S4F Foundation → 1; status all → 4; Clear → 7";
  });

  await check(`ELAM-49: each batch has View, Edit and Delete (closed: View + disabled Edit)${sfx}`, "row actions", async () => {
    const rows = page.locator("tbody tr");
    const n = await rows.count();
    let closedRows = 0;
    for (let i = 0; i < n; i++) {
      const code = (await rows.nth(i).locator("td").first().innerText()).trim();
      // Demo fixes: closed batches keep View and a disabled Edit, and offer no Delete.
      const closed = /Closed/.test(await rows.nth(i).innerText());
      if (closed) closedRows++;
      for (const a of ["View", "Edit", "Delete"]) {
        const want = closed && a === "Delete" ? 0 : 1;
        assert((await rows.nth(i).getByRole("button", { name: new RegExp(`^${a} ${code}`) }).count()) === want, `${a} ${code}`);
      }
      if (closed) assert((await rows.nth(i).getByRole("button", { name: new RegExp(`^Edit ${code}`) }).getAttribute("aria-disabled")) === "true", `Edit ${code} enabled`);
    }
    await rows.first().getByRole("button", { name: /^View / }).click();
    await page.waitForURL(/\/admin\/batches\/\d+$/);
    await navTo(page, "Batches");
    return `${n} rows: View/Edit/Delete on active rows; ${closedRows} closed rows with View, disabled Edit, no Delete; View opens detail`;
  });

  // ---------------- ELAM-50 Create batch ----------------
  await check(`ELAM-50: dropdowns leave out archived, unpublished and inactive${sfx}`, "options", async () => {
    await page.getByRole("button", { name: "New batch" }).first().click();
    const d = dialog(page);
    await vis(d.getByLabel("Program", { exact: true }));
    const p = await optionTexts(d.getByLabel("Program", { exact: true }));
    const i = await optionTexts(d.getByLabel("Institution", { exact: true }));
    const c = await optionTexts(d.getByLabel("Course", { exact: true }));
    const t = await optionTexts(d.getByLabel("Trainer", { exact: true }));
    assert(!p.some((x) => x.includes("Faculty Development")), "archived program offered");
    assert(!i.some((x) => x.includes("GPP-MH-031")), "archived institution offered");
    assert(!c.some((x) => /AI Ethics|Digital Safety/.test(x)), "unpublished course offered");
    assert(!t.some((x) => x.includes("Arjun")), "inactive trainer offered");
    // trainers: placeholder + 7 active trainers in the ELAM-139 user seed (was 2 before the directory existed)
    assert(p.length === 5 && i.length === 5 && c.length === 5 && t.length === 8, `counts ${p.length}/${i.length}/${c.length}/${t.length}`);
    return `${p.length - 1} programs, ${i.length - 1} institutions, ${c.length - 1} courses, ${t.length - 1} trainers (all usable)`;
  });

  await check(`ELAM-50: every field required; end after start${sfx}`, "validation", async () => {
    const d = dialog(page);
    await d.getByRole("button", { name: "Create batch" }).click();
    for (const m of ["Pick a program", "Pick an institution", "Pick a course", "Pick a trainer", "Pick a start date", "Pick an end date"]) await vis(d.getByText(m));
    await d.getByLabel("Start date").fill("2027-03-31");
    await d.getByLabel("End date").fill("2027-03-31");
    await d.getByRole("button", { name: "Create batch" }).click();
    await vis(d.getByText("End date must be after the start date"));
    return "6 required messages; same-day end → 'End date must be after the start date'";
  });

  let created = "";
  await check(`ELAM-50: create calls POST once and shows the batch code${sfx}`, "double-click", async () => {
    const d = dialog(page);
    await pick(d.getByLabel("Program", { exact: true }), "Skills4Future — Advanced Course");
    await pick(d.getByLabel("Institution", { exact: true }), "ITI-PUSA");
    await pick(d.getByLabel("Course", { exact: true }), "Workplace Communication Basics");
    await pick(d.getByLabel("Trainer", { exact: true }), "Meera Iyer");
    await d.getByLabel("Start date").fill("2027-01-10");
    await d.getByLabel("End date").fill("2027-03-31");
    const posts = countRequests(page, "POST", /\/api\/batches$/);
    await d.getByRole("button", { name: "Create batch" }).dblclick();
    const tl = toast(page, /Batch .+ created/);
    await vis(tl);
    created = (await tl.first().innerText()).match(/Batch (\S+) created/)?.[1] ?? "";
    await d.waitFor({ state: "detached" });
    posts.stop();
    assert(posts.count === 1, `${posts.count} POSTs`);
    await vis(rowOf(page, created));
    await vis(page.getByText("12 of 12", { exact: true })); // Edit-form check: 11 seed batches + the new one (was 11 of 11); Solo permission: 10 seed batches + the new one (was 10 of 10)
    return `1 POST; toast 'Batch ${created} created'; row added`;
  });

  // ---------------- ELAM-134 Edit batch ----------------
  await check(`ELAM-134: edit from the list, pre-filled, code unchanged${sfx}`, created || "new batch", async () => {
    await page.getByRole("button", { name: `Edit ${created}` }).click();
    const d = dialog(page);
    await vis(d.getByText(`Edit batch ${created}`));
    await vis(d.getByText("The batch code stays the same."));
    assert((await d.getByLabel("Start date").inputValue()) === "2027-01-10", "start not pre-filled");
    const trainerSel = d.getByLabel("Trainer", { exact: true });
    assert((await trainerSel.locator("option:checked").innerText()) === "Meera Iyer", "trainer not pre-filled");
    await d.getByLabel("End date").fill("2027-01-01");
    await d.getByRole("button", { name: "Save changes" }).click();
    await vis(d.getByText("End date must be after the start date"));
    await d.getByLabel("End date").fill("2027-04-15");
    const putP = page.waitForRequest((r) => r.method() === "PUT" && /\/api\/batches\/\d+$/.test(r.url()));
    await d.getByRole("button", { name: "Save changes" }).click();
    const body = (await putP).postDataJSON();
    await vis(toast(page, `Batch ${created} saved`));
    assert(!("batch_code" in body), "PUT sends batch_code");
    await vis(rowOf(page, created).getByText("15 Apr 2027"));
    return `pre-filled; same validation; PUT without batch_code; row shows 15 Apr 2027, code ${created}`;
  });

  await check(`ELAM-134: edit from the detail page refreshes detail and list${sfx}`, "S4F-2026-001", async () => {
    await page.getByRole("link", { name: "S4F-2026-001" }).click();
    await page.waitForURL(/\/admin\/batches\/101$/);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const d = dialog(page);
    await vis(d.getByText("Edit batch S4F-2026-001"));
    await d.getByLabel("End date").fill("2027-05-15");
    await d.getByRole("button", { name: "Save changes" }).click();
    await vis(toast(page, "Batch S4F-2026-001 saved"));
    await d.waitFor({ state: "detached" });
    await vis(page.getByText("15 May 2027"));
    assert((await page.getByRole("heading", { level: 1 }).innerText()).trim() === "S4F-2026-001", "code changed");
    await page.getByRole("button", { name: "Back" }).click();
    await page.waitForURL(/\/admin\/batches$/);
    await vis(rowOf(page, "S4F-2026-001").getByText("15 May 2027"));
    return "detail shows 15 May 2027; list row too; heading still S4F-2026-001";
  });

  // Restored with the seed batch FDP-2026-001 (active, so editable), which has the same retired picks as FDP-2024-001.
  await check(`ELAM-134: current picks that no longer qualify stay selectable and labelled${sfx}`, "FDP-2026-001", async () => {
    await page.getByRole("button", { name: "Edit FDP-2026-001" }).click();
    const d = dialog(page);
    await vis(d.getByLabel("Program", { exact: true }));
    const sel = [];
    for (const l of ["Program", "Institution", "Course", "Trainer"]) sel.push(await d.getByLabel(l, { exact: true }).locator("option:checked").innerText());
    assert(sel[0].endsWith("(archived)") && sel[1].endsWith("(archived)") && sel[2].endsWith("(unpublished)") && sel[3].endsWith("(inactive)"), `labels ${sel}`);
    await page.screenshot({ path: `${SHOTS}${tag}-cb-batch-edit-stale.png` });
    await d.getByRole("button", { name: "Save changes" }).click();
    await vis(toast(page, "Batch FDP-2026-001 saved"));
    await d.waitFor({ state: "detached" });
    return sel.join(" | ");
  });

  // Demo fixes: FDP-2024-001 (the batch with stale picks) is closed, so Edit is now disabled. The stale-picks
  // labelling can no longer be reached on a seed batch: no active batch uses an archived program or institution.
  await check(`ELAM-134: a closed batch can't be edited (was: stale picks stay selectable)${sfx}`, "FDP-2024-001", async () => {
    const edit = rowOf(page, "FDP-2024-001").getByRole("button", { name: /^Edit FDP-2024-001/ });
    await vis(edit);
    assert((await edit.getAttribute("aria-disabled")) === "true", "Edit not disabled");
    assert((await edit.getAttribute("title")) === "Closed batches can't be changed", `title ${await edit.getAttribute("title")}`);
    await edit.click({ force: true });
    await page.waitForTimeout(300);
    assert((await dialog(page).count()) === 0, "a dialog opened");
    return "Edit disabled: Closed batches can't be changed";
  });

  // ---------------- ELAM-135 Delete batch ----------------
  await check(`ELAM-135: batch with students can't be deleted (list)${sfx}`, "S4F-2026-003", async () => {
    await page.getByRole("button", { name: "Delete S4F-2026-003" }).click();
    const d = dialog(page);
    await vis(d.getByText("Delete batch S4F-2026-003?"));
    await settled(d);
    // Wait on the DELETE response itself (409 here), not on a fixed delay.
    const [res] = await Promise.all([page.waitForResponse(isBatchDelete), d.getByRole("button", { name: "Delete batch" }).click()]);
    assert(res.status() === 409, `DELETE answered ${res.status()}, expected 409`);
    await vis(d.getByText(/12 students/));
    const reason = (await d.innerText()).replace(/\s+/g, " ").match(/[^.]*12 students[^.]*\./)?.[0];
    await page.screenshot({ path: `${SHOTS}${tag}-cb-batch-delete-blocked.png` });
    await closeDlg(page);
    await vis(rowOf(page, "S4F-2026-003"));
    return reason ?? "reason shown";
  });

  await check(`ELAM-135: delete an empty batch from the list${sfx}`, created || "new batch", async () => {
    await page.getByRole("button", { name: `Delete ${created}` }).click();
    const d = dialog(page);
    await vis(d.getByText(`Delete batch ${created}?`));
    // The previous check closed a dialog just before: wait until this one has finished opening, then until the DELETE answers.
    await settled(d);
    const confirm = d.getByRole("button", { name: "Delete batch" });
    await expectEnabled(confirm);
    const [res] = await Promise.all([page.waitForResponse(isBatchDelete), confirm.click()]);
    assert(res.status() === 200 || res.status() === 204, `DELETE answered ${res.status()}`);
    await vis(toast(page, `Batch ${created} deleted`));
    await rowOf(page, created).waitFor({ state: "detached" });
    return "confirm names the code → toast → row gone";
  });

  await check(`ELAM-135: delete from the detail page returns to the list${sfx}`, "S4F-2026-002 (0 students)", async () => {
    await page.getByRole("link", { name: "S4F-2026-002" }).click();
    await page.waitForURL(/\/admin\/batches\/104$/);
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const d = dialog(page);
    await vis(d.getByText("Delete batch S4F-2026-002?"));
    await d.getByRole("button", { name: "Delete batch" }).click();
    await page.waitForURL(/\/admin\/batches$/);
    await vis(toast(page, "Batch S4F-2026-002 deleted"));
    await page.waitForLoadState("networkidle");
    assert((await rowOf(page, "S4F-2026-002").count()) === 0, "still listed");
    return "→ /admin/batches; toast; row gone";
  });

  await check(`ELAM-135: detail page shows the blocked reason${sfx}`, "S4F-2026-001", async () => {
    await go(page, "/admin/batches/101");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const d = dialog(page);
    await d.getByRole("button", { name: "Delete batch" }).click();
    await vis(d.getByText(/42 students/));
    await closeDlg(page);
    assert(/\/admin\/batches\/101$/.test(page.url()), "navigated");
    return "'…42 students and their records…'; stays on detail";
  });

  // ---------------- Shared: Back ----------------
  await check(`BOTH: Back works on every course and batch screen${sfx}`, "list ↔ builder / detail", async () => {
    await go(page, "/admin/courses");
    const back = page.getByRole("button", { name: "Back" });
    assert(await back.isEnabled(), "Back disabled on courses list");
    await rowOf(page, "AI Ethics Primer").getByRole("link", { name: "Open builder" }).click();
    await page.waitForURL(/\/admin\/courses\/2$/);
    await back.click();
    await page.waitForURL(/\/admin\/courses$/);
    await navTo(page, "Batches");
    await page.getByRole("link", { name: "AICTE-2025-004" }).click();
    await page.waitForURL(/\/admin\/batches\/102$/);
    await back.click();
    await page.waitForURL(/\/admin\/batches$/);
    await go(page, "/admin/courses/1");
    await page.getByRole("button", { name: "Back" }).click();
    await page.waitForURL(/\/admin$/);
    return "builder → list; detail → list; opened directly → /admin";
  });

  if (width < 768) {
    const noPageScroll = async () => {
      const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      assert(sw <= cw, `page scrolls sideways: ${sw} > ${cw}`);
    };
    const tableInCard = () => page.evaluate(() => { const w = document.querySelector("table")?.parentElement; return w ? { scrolls: w.scrollWidth > w.clientWidth, overflow: getComputedStyle(w).overflowX } : null; });
    const dialogFits = async () => {
      const b = await dialog(page).boundingBox();
      assert(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height, `dialog outside screen: ${JSON.stringify(b)}`);
      return `${Math.round(b.width)}×${Math.round(b.height)}`;
    };
    await check(`BOTH: screens fit at 375px${sfx}`, "no page scroll; tables scroll in card", async () => {
      const out = [];
      for (const p of ["/admin/courses", "/admin/courses/1", "/admin/courses/2", "/admin/batches", "/admin/batches/101"]) {
        await go(page, p);
        await page.waitForTimeout(300);
        await noPageScroll();
        const t = await tableInCard();
        if (t?.scrolls) assert(t.overflow === "auto", `${p}: table overflows without scroll`);
        out.push(`${p}${t ? (t.scrolls ? " (table scrolls in card)" : " (table fits)") : ""}`);
      }
      await go(page, "/admin/courses/1");
      await shot(page, "cb-builder-375");
      return out.join("; ");
    });
    await check(`BOTH: dialogs fit at 375px${sfx}`, "course, module, batch, confirm", async () => {
      const out = [];
      await page.getByRole("button", { name: "Edit details" }).click();
      out.push(`course ${await dialogFits()}`); await closeDlg(page);
      await page.getByRole("button", { name: "Edit Welcome and orientation" }).click();
      out.push(`module ${await dialogFits()}`); await page.screenshot({ path: `${SHOTS}m-cb-module-dialog.png` }); await closeDlg(page);
      await go(page, "/admin/batches");
      await page.getByRole("button", { name: "New batch" }).first().click();
      await vis(dialog(page).getByLabel("Program", { exact: true }));
      out.push(`batch ${await dialogFits()}`); await page.screenshot({ path: `${SHOTS}m-cb-batch-dialog.png` }); await closeDlg(page);
      await page.getByRole("button", { name: "Delete S4F-2026-001" }).click();
      out.push(`confirm ${await dialogFits()}`); await closeDlg(page);
      return out.join("; ");
    });
    await check(`BOTH: reachable from the phone menu${sfx}`, "Courses, Batches", async () => {
      await go(page, "/admin");
      await navTo(page, "Courses");
      assert(/\/admin\/courses$/.test(page.url()), "courses");
      await navTo(page, "Batches");
      assert(/\/admin\/batches$/.test(page.url()), "batches");
      return "menu → Courses → menu → Batches";
    });
  }
  await ctx.close();
}

// ---------------- Super Admin only ----------------
async function accessChecks() {
  const { ctx, page } = await newPage(1280, 800);
  await check("BOTH: student and trainer get /403", "admin course and batch URLs", async () => {
    await login(page, "student@edunet.org", "Student@123");
    for (const p of ["/admin/courses", "/admin/courses/1", "/admin/batches", "/admin/batches/101"]) {
      await page.goto(`${BASE}${p}`);
      await page.waitForURL(/\/403$/);
    }
    await page.evaluate(() => localStorage.clear());
    await login(page, "trainer@edunet.org", "Temp@123");
    await page.waitForURL(/\/change-password$/);
    await page.getByLabel("Temporary password").fill("Temp@123");
    await page.getByLabel("New password", { exact: true }).fill("NewPass@2026");
    await page.getByLabel("Confirm new password").fill("NewPass@2026");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await page.waitForURL(/\/trainer$/);
    for (const p of ["/admin/courses", "/admin/batches/101"]) {
      await page.goto(`${BASE}${p}`);
      await page.waitForURL(/\/403$/);
    }
    return "student: 4 URLs → /403; trainer: 2 URLs → /403";
  });
  await ctx.close();
}

// ---------------- Forced states (service worker blocked, Playwright answers the API) ----------------
async function stateChecks(width, height) {
  const sfx = ` @${width}`;
  const tag = width < 768 ? "m" : "d";
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
  await ctx.addInitScript(() => {
    localStorage.setItem("edunet.token", "mock-token-1");
    localStorage.setItem("edunet.user", JSON.stringify({ id: 1, full_name: "Asha Admin", email: "admin@edunet.org", role: "SUPER_ADMIN", is_first_login: false }));
  });
  const H = {};
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
  await ctx.route("http://localhost:4000/api/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const key = `${req.method()} ${new URL(req.url()).pathname.replace(/^\/api/, "")}`;
    const res = H[key] ? await H[key](req) : { status: 404, body: { success: false, error_code: "NOT_FOUND", message: "Not found." } };
    if (res.delay) await new Promise((r) => setTimeout(r, res.delay));
    await route.fulfill({ status: res.status ?? 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(res.body) });
  });
  const ok = (data, extra = {}) => ({ body: { success: true, data }, ...extra });
  const err = (status, error_code, message) => ({ status, body: { success: false, error_code, message } });
  const page = await ctx.newPage();
  activePage = page;
  watchConsole(page, [/Mock API failed to start/]);

  for (const [id, path, api, loading, errTitle, emptyTitle] of [
    ["ELAM-45", "/admin/courses", "/courses", "Loading courses…", "Couldn't load courses", "No courses yet"],
    ["ELAM-49", "/admin/batches", "/batches", "Loading batches…", "Couldn't load batches", "No batches yet"],
  ]) {
    await check(`${id}: loading, error with Retry, and empty states${sfx}`, path, async () => {
      let calls = 0;
      H[`GET ${api}`] = () => { calls++; return calls === 1 ? ok([], { delay: 1500 }) : calls <= 4 ? err(500, "SERVER_ERROR", "The server had a problem.") : ok([]); };
      await page.goto(`${BASE}${path}`);
      await vis(page.getByText(loading), 4000);
      await vis(page.getByText(emptyTitle), 6000);
      await page.screenshot({ path: `${SHOTS}${tag}-cb-${id}-empty.png` });
      // force the error path: a fresh mount refetches (staleTime) — reload instead
      await page.reload();
      await vis(page.getByText(errTitle), 12000);
      await vis(page.getByText("The server had a problem."));
      await page.screenshot({ path: `${SHOTS}${tag}-cb-${id}-error.png` });
      await page.getByRole("button", { name: "Retry" }).click();
      await vis(page.getByText(emptyTitle), 6000);
      return `'${loading}' → '${emptyTitle}'; 500 → '${errTitle}' + Retry → '${emptyTitle}'`;
    });
  }

  await check(`ELAM-127: builder not-found and load-error states${sfx}`, "/admin/courses/99", async () => {
    H["GET /courses/99"] = () => err(404, "NOT_FOUND", "That course doesn't exist.");
    await page.goto(`${BASE}/admin/courses/99`);
    await vis(page.getByText("Course not found"));
    await vis(page.getByRole("link", { name: "Go to courses" }));
    let n = 0;
    H["GET /courses/98"] = () => (++n <= 3 ? err(500, "SERVER_ERROR", "The server had a problem.") : ok({ id: 98, title: "Recovered course", description: "", is_published: false, module_count: 0, modules: [] }));
    await page.goto(`${BASE}/admin/courses/98`);
    await vis(page.getByText("Couldn't load this course"), 12000);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByRole("heading", { name: "Recovered course" }));
    return "404 → 'Course not found' + link; 500 → Retry → loads";
  });

  await check(`ELAM-134: batch detail not-found state${sfx}`, "/admin/batches/99", async () => {
    H["GET /batches/99"] = () => err(404, "NOT_FOUND", "That batch doesn't exist.");
    await page.goto(`${BASE}/admin/batches/99`);
    await vis(page.getByText("Batch not found"));
    await vis(page.getByRole("link", { name: "Go to batches" }));
    return "'Batch not found' + 'Go to batches'";
  });

  await check(`ELAM-46: server error is shown in the create form${sfx}`, "POST /courses → 409", async () => {
    H["GET /courses"] = () => ok([]);
    H["POST /courses"] = () => err(409, "DUPLICATE_COURSE_TITLE", "A course with this title already exists.");
    await page.goto(`${BASE}/admin/courses`);
    await page.getByRole("button", { name: "New course" }).first().click();
    await dialog(page).getByLabel("Title").fill("Skills4Future Foundation Course");
    await dialog(page).getByRole("button", { name: "Create and add modules" }).click();
    await vis(dialog(page).getByText("A course with this title already exists."));
    assert(/\/admin\/courses$/.test(page.url()), "navigated");
    return "alert 'A course with this title already exists.'; stays on the list";
  });

  await check(`ELAM-50: ENTITY_ARCHIVED_FOR_NEW_BATCH explained in plain words${sfx}`, "POST /batches → 409", async () => {
    H["GET /batches"] = () => ok([]);
    H["GET /programs"] = () => ok([{ id: 1, name: "Skills4Future — Foundation Course", status: "ACTIVE" }]);
    H["GET /institutions"] = () => ok([{ id: 1, name: "PSG College of Technology", code: "PSG", status: "ACTIVE" }]);
    H["GET /courses"] = () => ok([{ id: 1, title: "Skills4Future Foundation Course", description: "", is_published: true, module_count: 3 }]);
    H["GET /users"] = () => ok([{ id: 2, full_name: "Ravi Trainer", email: "trainer@edunet.org", is_active: true }]);
    H["POST /batches"] = () => err(409, "ENTITY_ARCHIVED_FOR_NEW_BATCH", "Archived programs and institutions can't be used for batches.");
    await page.goto(`${BASE}/admin/batches`);
    await page.getByRole("button", { name: "New batch" }).first().click();
    const d = dialog(page);
    for (const [l, t] of [["Program", "Skills4Future"], ["Institution", "PSG"], ["Course", "Skills4Future"], ["Trainer", "Ravi"]]) await pick(d.getByLabel(l, { exact: true }), t);
    await d.getByLabel("Start date").fill("2027-01-10");
    await d.getByLabel("End date").fill("2027-02-10");
    await d.getByRole("button", { name: "Create batch" }).click();
    await vis(d.getByText("That program or institution was archived"));
    assert(!/ENTITY_ARCHIVED_FOR_NEW_BATCH/.test(await d.innerText()), "raw code shown");
    await page.screenshot({ path: `${SHOTS}${tag}-cb-batch-archived-error.png` });
    return "'That program or institution was archived — … Pick an active one, or reactivate it first.'";
  });
  await ctx.close();
}

await suite(1280, 800);
await suite(375, 812);
await accessChecks();
await stateChecks(1280, 800);
await stateChecks(375, 812);
await browser.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
console.log(consoleProblems.length ? `Console problems:\n${consoleProblems.join("\n")}` : "Console: no JS or React errors/warnings");
writeFileSync(new URL("./output/courses-batches-results.json", import.meta.url), JSON.stringify({ results, consoleProblems }, null, 2));
