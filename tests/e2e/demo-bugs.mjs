// Demo-bug fixes (fix/demo-testing-bugs), mock mode only, at 1280 and 375.
// Each viewport uses a fresh browser context, so the mock starts from the seed.
import "./mock-guard.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { chromium } from "playwright";

const BASE = "http://localhost:5173";
const API = "http://localhost:4000/api";
const SHOTS = fileURLToPath(new URL("./output/screens/", import.meta.url));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
const results = [];
const problems = [];
let curPage = null;

async function check(id, fn) {
  try {
    const ev = await fn();
    results.push({ id, ok: true });
    console.log(`PASS ${id} — ${ev ?? ""}`);
  } catch (e) {
    results.push({ id, ok: false });
    const why = curPage && curPage.url().startsWith("chrome-error://") ? " [browser network interrupted — not an app failure]" : "";
    if (curPage) await curPage.screenshot({ path: `${SHOTS}FAIL-demo-${id.replace(/[^\w@-]+/g, "_").slice(0, 70)}.png`, fullPage: true }).catch(() => {});
    console.log(`FAIL ${id} — ${String(e.message).replace(/\x1b\[[0-9;]*m/g, "").split("\n").slice(0, 8).join(" | ")}${why}`);
  }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const vis = async (loc, timeout = 10000) => { await loc.first().waitFor({ state: "visible", timeout }); };
const toast = (page, text) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const apiFetch = (page, method, path, body) => page.evaluate(async ([API, method, path, body]) => {
  const r = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${localStorage.getItem("edunet.token")}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* CSV */ }
  return { status: r.status, json, text };
}, [API, method, path, body]);
const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const istLong = () => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(new Date());
const pctText = (n) => (n === null || n === undefined ? "—" : `${Number.isInteger(n) ? n : n.toFixed(1)}%`);

async function login(page, email, password, role) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Sign in as").selectOption({ label: role });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
}
async function logout(page) {
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL((u) => u.pathname === "/login" || u.pathname === "/");
}
async function openMenuIfMobile(page) { /* navigation is by URL in this script */ }

/** Elements a badge must never cover: visible buttons, links, inputs, headings and text cells. */
async function badgeOverlaps(page) {
  return page.evaluate(() => {
    const badge = document.querySelector("[data-testid=demo-badge]");
    if (!badge) return { badge: false, hits: [] };
    const pills = [...badge.querySelectorAll("span.rounded-full")].filter((el) => el.getBoundingClientRect().width > 0);
    const hits = [];
    for (const pill of pills) {
      const b = pill.getBoundingClientRect();
      for (const el of document.querySelectorAll("button, a, input, select, textarea, h1, h2, h3, p, td, th, li, label, [role=button]")) {
        if (badge.contains(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
        const overlap = r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
        if (overlap) hits.push(`${el.tagName.toLowerCase()} "${(el.textContent || "").trim().slice(0, 30)}"`);
      }
    }
    return { badge: pills.length > 0, hits };
  });
}

async function run(width, height) {
  const sfx = ` @${width}`;
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  const page = await ctx.newPage();
  curPage = page;
  page.on("pageerror", (e) => problems.push(`${width}: ${String(e).slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(`${width}: ${m.text().slice(0, 200)}`); });

  // ---------- admin: before closing ----------
  await login(page, "admin@edunet.org", "Admin@123", "Super Admin");
  await page.waitForURL(/\/admin$/);
  let before;
  await check(`Bug 5: dashboard says "Students (unique)" with help text; 49 is the unique count${sfx}`, async () => {
    const card = page.getByTestId("summary-total-students");
    await vis(card);
    const t = (await card.innerText()).replace(/\s+/g, " ");
    assert(/Students \(unique\)/i.test(t) && t.includes("49") && t.includes("Each student counted once, even if enrolled in several batches"), `card: ${t}`);
    before = (await apiFetch(page, "GET", "/admin/reports")).json.data;
    const enrolments = before.rows.reduce((a, r) => a + r.students, 0);
    assert(before.total_students === 49 && enrolments > 49, `unique ${before.total_students}, enrolments ${enrolments}`);
    const users = (await apiFetch(page, "GET", "/users?role=STUDENT&limit=100")).json.data;
    const total = Array.isArray(users) ? users.length : users.total;
    assert(total === 49, `directory students ${total}`);
    return `card "${t.slice(0, 90)}"; unique 49 = directory 49; by-batch enrolments add up to ${enrolments}`;
  });

  await check(`Bug 4: dashboard recent batches show "Ended — ready to close" for S4F-2026-002${sfx}`, async () => {
    const row = page.locator("[data-testid=recent-batch], [data-testid=recent-batch-row]").filter({ hasText: "S4F-2026-002" }).filter({ visible: true });
    await vis(row);
    await vis(row.getByTestId("ended-badge"));
    const active = page.locator("[data-testid=recent-batch], [data-testid=recent-batch-row]").filter({ hasText: "S4FA-2026-002" }).filter({ visible: true });
    assert((await active.getByTestId("ended-badge").count()) === 0, "a running batch shows the Ended badge");
    return "S4F-2026-002 (ended 30 Jun 2026, ACTIVE) has the badge; S4FA-2026-002 (running) doesn't";
  });

  await check(`Bug 4: batches list badge + "Ended (not closed)" filter; detail page badge${sfx}`, async () => {
    await page.goto(`${BASE}/admin/batches`);
    const row = page.getByRole("row").filter({ hasText: "S4F-2026-002" });
    await vis(row.getByTestId("ended-badge"));
    await vis(row.getByText("Active", { exact: true }));
    await page.getByLabel("Filter by status").selectOption("ENDED_NOT_CLOSED");
    const codes = await page.getByRole("row").filter({ has: page.getByRole("link") }).evaluateAll((rs) => rs.map((r) => r.querySelector("a")?.textContent?.trim()));
    assert(codes.length === 1 && codes[0] === "S4F-2026-002", `filtered: ${codes}`);
    await page.getByLabel("Filter by status").selectOption("");
    await page.getByRole("link", { name: "S4F-2026-002" }).click();
    await page.waitForURL(/\/admin\/batches\/104$/);
    await vis(page.getByTestId("ended-badge"));
    return `list: Active + Ended — ready to close; filter → ${codes.join(", ")}; detail shows the badge`;
  });

  await check(`Bug 3: closed batch FDP-2024-001 — list: Edit disabled with reason, no Delete${sfx}`, async () => {
    await page.goto(`${BASE}/admin/batches`);
    const row = page.getByRole("row").filter({ hasText: "FDP-2024-001" });
    await vis(row);
    const edit = row.getByRole("button", { name: /^Edit FDP-2024-001/ });
    assert((await edit.getAttribute("aria-disabled")) === "true", "Edit not disabled");
    assert((await edit.getAttribute("title")) === "Closed batches can't be changed", `title ${await edit.getAttribute("title")}`);
    assert((await row.getByRole("button", { name: /^Delete FDP-2024-001/ }).count()) === 0, "Delete offered");
    await edit.click({ force: true }); // aria-disabled: Playwright won't click it normally — force it to prove nothing opens
    await page.waitForTimeout(300);
    assert((await page.getByRole("dialog").count()) === 0, "a disabled Edit opened the form");
    const active = page.getByRole("row").filter({ hasText: "S4F-2026-003" });
    assert((await active.getByRole("button", { name: /^Delete S4F-2026-003/ }).count()) === 1, "active batch lost Delete");
    return "Edit aria-disabled, tooltip \"Closed batches can't be changed\", no dialog on click; Delete hidden (still on active rows)";
  });

  await check(`Bug 3: PUT / DELETE on a closed batch → 409 BATCH_CLOSED (mock)${sfx}`, async () => {
    const b = (await apiFetch(page, "GET", "/batches/105")).json.data;
    const put = await apiFetch(page, "PUT", "/batches/105", { program_id: b.program_id, institution_id: b.institution_id, course_id: b.course_id, trainer_id: b.trainer_id, start_date: b.start_date, end_date: b.end_date });
    const del = await apiFetch(page, "DELETE", "/batches/105");
    assert(put.status === 409 && put.json.error_code === "BATCH_CLOSED", `PUT ${put.status} ${put.json?.error_code}`);
    assert(del.status === 409 && del.json.error_code === "BATCH_CLOSED", `DELETE ${del.status} ${del.json?.error_code}`);
    assert(b.can_edit === false && b.can_delete === false, `can_edit ${b.can_edit} can_delete ${b.can_delete}`);
    return "PUT 409 BATCH_CLOSED, DELETE 409 BATCH_CLOSED; can_edit/can_delete false";
  });

  // ---------- Bug 1 + 2: close S4F-2026-001 ----------
  let after;
  await check(`Bug 1: admin closes S4F-2026-001 — Closed, "Closed on" = today (IST), Edit disabled, no Delete${sfx}`, async () => {
    await page.goto(`${BASE}/admin/batches/101`);
    await vis(page.getByTestId("close-batch"));
    await page.getByTestId("close-batch").click();
    await page.getByRole("dialog").getByRole("button", { name: "Close batch" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await vis(page.getByTestId("eligibility-results"), 20000);
    const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    assert(text.includes(`CLOSED ON ${istLong()}`) || text.includes(`Closed on ${istLong()}`), `closed on: ${text.match(/closed on [^A-Z]*/i)?.[0]}`);
    assert(await page.getByTestId("edit-batch").isDisabled(), "Edit enabled");
    assert((await page.getByTestId("delete-batch").count()) === 0, "Delete shown");
    await vis(page.getByTestId("batch-locked-reason"));
    const summary = (await page.getByTestId("eligibility-summary").innerText()).replace(/\s+/g, " ");
    return `closed on ${istLong()} (IST); eligibility ${summary}`;
  });

  await check(`Bug 2: reports, dashboard and CSV show the new certification for S4F-2026-001${sfx}`, async () => {
    after = (await apiFetch(page, "GET", "/admin/reports")).json.data;
    const r = after.rows.find((x) => x.batch_code === "S4F-2026-001");
    const r0 = before.rows.find((x) => x.batch_code === "S4F-2026-001");
    assert(r0.certification_pct === null && r.certification_pct !== null, `row ${r0.certification_pct} → ${r.certification_pct}`);
    assert(after.certification_rate_pct !== before.certification_rate_pct, `overall unchanged ${after.certification_rate_pct}`);
    // Reports page (client-side navigation keeps the cache: it must have been refreshed after the close).
    await page.goto(`${BASE}/admin/reports`);
    const row = page.getByTestId("breakdown-row").filter({ hasText: "S4F-2026-001" }).filter({ visible: true });
    await vis(row);
    const cells = (await row.innerText()).replace(/\s+/g, " ");
    assert(cells.includes(pctText(r.certification_pct)), `reports row "${cells}" lacks ${pctText(r.certification_pct)}`);
    const rate = (await page.getByTestId("summary-certification-rate").innerText()).replace(/\s+/g, " ");
    assert(rate.includes(pctText(after.certification_rate_pct)), `reports card ${rate}`);
    // CSV
    const dl = page.waitForEvent("download", { timeout: 15000 });
    await page.getByTestId("export-csv").click();
    const csv = fs.readFileSync(await (await dl).path(), "utf8").replace(/^\uFEFF/, "");
    const lines = csv.trim().split(/\r?\n/);
    const metrics = lines[1].split(",");
    const line = lines.find((l) => l.startsWith("S4F-2026-001,"));
    assert(line && line.split(",").at(-1) === String(r.certification_pct), `CSV row ${line}`);
    assert(metrics.at(-1) === String(after.certification_rate_pct), `CSV rate ${metrics.at(-1)}`);
    // Dashboard
    await page.goto(`${BASE}/admin`);
    const dash = (await page.getByTestId("summary-certification-rate").innerText()).replace(/\s+/g, " ");
    assert(dash.includes(pctText(after.certification_rate_pct)), `dashboard ${dash}`);
    return `S4F-2026-001 certification — → ${pctText(r.certification_pct)}; overall ${pctText(before.certification_rate_pct)} → ${pctText(after.certification_rate_pct)} on reports, CSV and dashboard`;
  });

  await check(`Bug 1: the closure survives a reload (shared, persisted batch status)${sfx}`, async () => {
    await page.goto(`${BASE}/admin/batches/101`);
    await page.reload();
    await vis(page.getByText("Closed", { exact: true }));
    const again = (await apiFetch(page, "GET", "/admin/reports")).json.data;
    assert(again.certification_rate_pct === after.certification_rate_pct, `after reload ${again.certification_rate_pct}`);
    return "still Closed after reload; reports unchanged";
  });

  // ---------- student side ----------
  await logout(page);
  await login(page, "student@edunet.org", "Student@123", "Student");
  await page.waitForURL(/\/student$/);
  await check(`Bug 1: Priya sees S4F-2026-001 Closed and her eligibility result${sfx}`, async () => {
    const card = page.getByTestId("enrollment").filter({ hasText: "S4F-2026-001" });
    await vis(card);
    await vis(card.getByText("Closed", { exact: true }));
    const cert = page.getByTestId("certificate-item").filter({ hasText: "S4F-2026-001" });
    await vis(cert);
    const status = await cert.getAttribute("data-status");
    const enr = (await apiFetch(page, "GET", "/student/enrollments")).json.data.find((e) => e.batch.batch_code === "S4F-2026-001");
    assert(enr.batch.status === "CLOSED", `enrollment status ${enr.batch.status}`);
    assert(status !== "NONE" && status === enr.certificate?.status, `certificate ${status} vs API ${enr.certificate?.status}`);
    const reasons = (enr.certificate.reasons ?? []).map((x) => x.message).join("; ");
    return `card Closed; certificate ${status}${reasons ? ` (${reasons})` : ""}`;
  });

  await check(`Bug 1: "Quick check" in the closed batch can't be started (no button; API 409 BATCH_CLOSED)${sfx}`, async () => {
    await page.goto(`${BASE}/student/tests/8102`);
    await vis(page.getByTestId("batch-closed-note"));
    const note = (await page.getByTestId("batch-closed-note").innerText()).replace(/\s+/g, " ");
    assert(/This batch is closed/.test(note) && /Tests can no longer be taken/.test(note), `note ${note}`);
    assert((await page.getByTestId("start-test").count()) === 0 && (await page.getByTestId("retake-test").count()) === 0, "a Start/Retake button is shown");
    const forced = await apiFetch(page, "POST", "/tests/8102/start");
    assert(forced.status === 409 && forced.json.error_code === "BATCH_CLOSED", `forced start ${forced.status} ${forced.json?.error_code}`);
    const list = (await apiFetch(page, "GET", "/student/tests")).json.data.find((t) => t.id === 8102);
    assert(list.batch.status === "CLOSED", `list batch.status ${list.batch.status}`);
    return `note "${note}"; no Start; forced POST /tests/8102/start → 409 BATCH_CLOSED`;
  });

  // ---------- trainer side ----------
  await logout(page);
  await login(page, "trainer@edunet.org", "Temp@123", "Trainer");
  await page.waitForURL(/\/change-password$/);
  await page.getByLabel("Temporary password").fill("Temp@123");
  await page.getByLabel("New password", { exact: true }).fill("NewPass@2026");
  await page.getByLabel("Confirm new password").fill("NewPass@2026");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL(/\/trainer$/);

  await check(`Bug 1: trainer views of the closed batch are read-only (attendance, tests, project review)${sfx}`, async () => {
    await page.goto(`${BASE}/trainer/batches/101/attendance`);
    await vis(page.getByTestId("closed-note"));
    await page.goto(`${BASE}/trainer/batches/101/tests`);
    await vis(page.getByText("This batch is closed").first());
    assert(await page.getByRole("button", { name: "Create test" }).first().isDisabled(), "Create test enabled");
    await page.goto(`${BASE}/trainer/batches/101/projects`);
    await vis(page.getByTestId("review-closed-note"));
    const review = await apiFetch(page, "POST", "/project-submissions/701/review", { status: "APPROVED", score: 80, feedback: "x", version: 1 });
    assert(review.status === 409 && review.json.error_code === "BATCH_CLOSED", `review ${review.status} ${review.json?.error_code}`);
    return "attendance note; Create test disabled with note; review note; POST review → 409 BATCH_CLOSED";
  });

  await check(`Bug 6: test form refuses a window outside the batch (S4F-2026-003 ends 29 Jan 2027)${sfx}`, async () => {
    await page.goto(`${BASE}/trainer/batches/106/tests`);
    await page.getByRole("button", { name: "Create test" }).first().click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Title").fill("Window check");
    await d.getByRole("button", { name: "Next" }).click();
    await d.getByRole("button", { name: "Select all" }).click();
    await d.getByRole("button", { name: "Next" }).click();
    await vis(d.getByTestId("batch-window"));
    const hint = (await d.getByTestId("batch-window").innerText()).replace(/\s+/g, " ");
    assert(hint.includes("7 Sept 2026") || hint.includes("7 Sep 2026"), `hint ${hint}`);
    const tomorrow = new Date(Date.now() + 86_400_000);
    const p = (n) => String(n).padStart(2, "0");
    await d.getByLabel("Open at").fill(`${tomorrow.getFullYear()}-${p(tomorrow.getMonth() + 1)}-${p(tomorrow.getDate())}T10:00`);
    await d.getByLabel("Close at").fill("2027-02-15T10:00");
    let posts = 0;
    page.on("request", (r) => { if (r.method() === "POST" && /\/api\/batches\/106\/tests$/.test(r.url())) posts++; });
    await d.getByRole("button", { name: "Create test" }).click();
    await vis(d.getByText(/The test must close by the end of the batch \(29 Jan 2027\)/));
    assert(posts === 0, `sent ${posts} POST`);
    // The server enforces the same rule (assumed): a direct POST is refused.
    const bank = (await apiFetch(page, "GET", "/batches/106/questions")).json.data;
    const res = await apiFetch(page, "POST", "/batches/106/tests", { title: "x", duration_minutes: 10, open_at: new Date(Date.now() + 3600_000).toISOString(), close_at: "2027-02-15T10:00:00.000Z", question_ids: bank.slice(0, 3).map((q) => q.id), question_count: 3 });
    assert(res.status === 400 && res.json.details?.fields?.close_at, `server ${res.status} ${JSON.stringify(res.json?.details)}`);
    await d.getByRole("button", { name: /Cancel|Close/ }).first().click();
    return `hint "${hint}"; message shown, no request; server 400 close_at "${res.json.details.fields.close_at}"`;
  });

  await check(`Bug 6: seeded tests sit inside their batch's dates${sfx}`, async () => {
    const out = [];
    for (const id of [101, 106]) {
      const b = (await apiFetch(page, "GET", "/trainer/batches")).json.data.find((x) => x.id === id);
      const from = Date.parse(`${b.start_date}T00:00:00+05:30`), to = Date.parse(`${b.end_date}T23:59:59+05:30`);
      const list = (await apiFetch(page, "GET", `/batches/${id}/tests`)).json.data;
      for (const t of list) assert(Date.parse(t.open_at) >= from && Date.parse(t.close_at) <= to, `${b.batch_code} "${t.title}" ${t.open_at} – ${t.close_at} outside ${b.start_date} – ${b.end_date}`);
      out.push(`${b.batch_code} ${list.length} tests inside ${b.start_date} – ${b.end_date}`);
    }
    return out.join("; ");
  });

  // ---------- Bug 8: badge ----------
  await check(`Bug 8: demo badge never covers content; dismiss is remembered; hidden on /verify${sfx}`, async () => {
    const pages = ["/trainer", "/trainer/batches/101/attendance"];
    const seen = [];
    for (const p of pages) {
      await page.goto(`${BASE}${p}`);
      await page.waitForLoadState("networkidle");
      for (const y of [0, 100000]) {
        await page.evaluate((y) => window.scrollTo(0, y), y);
        const o = await badgeOverlaps(page);
        assert(o.badge, `no badge on ${p}`);
        assert(o.hits.length === 0, `badge covers on ${p}: ${o.hits.slice(0, 4).join(", ")}`);
      }
      seen.push(p);
    }
    await logout(page);
    await page.waitForLoadState("networkidle");
    const o = await badgeOverlaps(page);
    assert(o.badge && o.hits.length === 0, `login page: ${o.hits.join(", ")}`);
    if (width < 640) {
      const box = await page.getByTestId("demo-badge").locator("span.rounded-full").filter({ visible: true }).boundingBox();
      const card = await page.getByRole("button", { name: /sign in/i }).boundingBox();
      assert(box.y > card.y + card.height, "on phones the badge should sit below the content");
    }
    await page.screenshot({ path: `${SHOTS}demo-badge-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Hide the demo mode label" }).filter({ visible: true }).click();
    assert((await page.getByTestId("demo-badge").count()) === 0, "badge still shown after dismiss");
    await page.reload();
    await page.waitForLoadState("networkidle");
    assert((await page.getByTestId("demo-badge").count()) === 0, "dismiss not remembered after reload");
    await page.evaluate(() => sessionStorage.removeItem("edunet.demoBadgeDismissed"));
    await page.goto(`${BASE}/verify/not-a-real-id`);
    await vis(page.getByTestId("verify-page"));
    assert((await page.getByTestId("demo-badge").count()) === 0, "badge on /verify");
    return `no overlap on ${seen.join(", ")}, /login (top and bottom); dismiss remembered; hidden on /verify`;
  });

  await ctx.close();
}

await run(1280, 800);
await run(375, 740);
await browser.close();
const ok = results.filter((r) => r.ok).length;
console.log(`\nconsole/page problems: ${problems.length ? problems.join(" | ") : "none"}`);
console.log(`demo-bugs: ${ok}/${results.length} passed`);
process.exit(ok === results.length && !problems.length ? 0 : 1);
