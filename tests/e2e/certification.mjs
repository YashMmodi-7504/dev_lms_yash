// Epic 5 certification: ELAM-29 batch closure & eligibility (80, 81, 377–382), ELAM-31 student certificates (84, 85,
// 389–394), ELAM-402 public verification (403–410), ELAM-420 reports (421–430) and ELAM-439 CSV export (440–445).
// Headed Chromium at 1280 and 375 px, MSW on. Waits are on responses / selectors (no fixed sleeps for app state).
import "./mock-guard.mjs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import jsQR from "jsqr";

const BASE = "http://localhost:5173";
const API = "http://localhost:4000/api";
const DIR = fileURLToPath(new URL("./", import.meta.url));
const SHOTS = `${DIR}output/screens/`;
const results = [];
const consoleProblems = [];
let current = "";
let curPage = null;
const ONLY = process.argv[2] ?? ""; // optional: admin | student | public | reports

const ISSUED_UID = "q8Zt3VnK7LmP2xR9wBc4Hs6J";
const REVOKED_UID = "R3vK9mT2pX7bN4qL8sW1yZ6d";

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
async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  const page = await ctx.newPage();
  watch(page);
  curPage = page;
  return { ctx, page };
}
const ROLE_OF = { "admin@edunet.org": "Super Admin", "trainer@edunet.org": "Trainer", "student@edunet.org": "Student" };
async function login(page, email, password) {
  await page.goto(`${BASE}/login`);
  await page.evaluate(() => { localStorage.removeItem("mockFail"); });
  await page.getByLabel("Sign in as").selectOption({ label: ROLE_OF[email] });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
}
const loginAdmin = async (page) => { await login(page, "admin@edunet.org", "Admin@123"); await page.waitForURL(/\/admin$/); };
const loginStudent = async (page) => { await login(page, "student@edunet.org", "Student@123"); await page.waitForURL(/\/student$/); };
async function loginTrainer(page) {
  await login(page, "trainer@edunet.org", "Temp@123");
  await page.waitForURL(/\/change-password$/);
  await page.getByLabel("Temporary password").fill("Temp@123");
  await page.getByLabel("New password", { exact: true }).fill("NewPass@2026");
  await page.getByLabel("Confirm new password").fill("NewPass@2026");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL(/\/trainer$/);
}
/** Signs out by clearing the stored session (a full load then starts logged out). */
async function signOut(page) {
  await page.evaluate(() => { localStorage.removeItem("edunet.token"); localStorage.removeItem("edunet.user"); localStorage.removeItem("mockFail"); });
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
const setFail = (page, v) => page.evaluate((v) => { if (v) localStorage.setItem("mockFail", v); else localStorage.removeItem("mockFail"); }, v);
const apiFetch = (page, method, path, body) => page.evaluate(async ([API, method, path, body]) => {
  const r = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${localStorage.getItem("edunet.token")}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const t = r.headers.get("content-type") ?? "";
  return { status: r.status, json: t.includes("json") ? await r.json() : null };
}, [API, method, path, body]);
async function noOverflow(page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert(o.sw <= o.w + 1, `page scrolls sideways: ${o.sw} > ${o.w}`);
}
/** Records requests whose URL matches `re` (method + URL + Authorization header). */
function recorder(page, re) {
  const list = [];
  const fn = (r) => { if (re.test(r.url())) list.push({ method: r.method(), url: r.url(), auth: r.headers()["authorization"] ?? null }); };
  page.on("request", fn);
  return { list, stop: () => page.off("request", fn) };
}
const pathIs = (url, p) => new URL(url).pathname === `/api${p}`;
const exactPct = (v) => (typeof v === "number" ? `${v}%` : "—");
const round1 = (n) => Math.round(n * 10) / 10;
const longDate = (iso) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

// ---------- PDF helpers (read the mock's real PDF) ----------
/** Every stream object: its dictionary text and inflated bytes. */
function pdfStreams(buf) {
  const s = buf.toString("latin1");
  const out = [];
  const re = /<<((?:(?!>>\s*stream)[\s\S])*?)>>\s*stream\r?\n/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf("endstream", start);
    let data = buf.subarray(start, end);
    if (/FlateDecode/.test(m[1])) { try { data = inflateSync(data); } catch { continue; } }
    out.push({ dict: m[1], data });
  }
  return out;
}
function pdfText(buf) {
  const texts = [];
  for (const st of pdfStreams(buf)) {
    const c = st.data.toString("latin1");
    for (const m of c.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) texts.push(Buffer.from(m[1], "hex").toString("latin1"));
    for (const m of c.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) texts.push(m[1]);
  }
  return texts;
}
function pdfQr(buf) {
  for (const st of pdfStreams(buf)) {
    if (!/\/Subtype\s*\/Image/.test(st.dict) || !/DeviceRGB/.test(st.dict)) continue;
    const w = Number(/\/Width\s+(\d+)/.exec(st.dict)?.[1]);
    const h = Number(/\/Height\s+(\d+)/.exec(st.dict)?.[1]);
    let px = st.data;
    if (px.length === (w * 3 + 1) * h) { // PNG predictor rows: undo (filter type per row)
      const out = Buffer.alloc(w * 3 * h);
      const stride = w * 3;
      for (let y = 0; y < h; y++) {
        const f = px[y * (stride + 1)];
        for (let x = 0; x < stride; x++) {
          const raw = px[y * (stride + 1) + 1 + x];
          const a = x >= 3 ? out[y * stride + x - 3] : 0;
          const b = y > 0 ? out[(y - 1) * stride + x] : 0;
          const c = x >= 3 && y > 0 ? out[(y - 1) * stride + x - 3] : 0;
          const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          out[y * stride + x] = (raw + pred) & 255;
        }
      }
      px = out;
    }
    if (px.length !== w * h * 3) continue;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) { rgba[i * 4] = px[i * 3]; rgba[i * 4 + 1] = px[i * 3 + 1]; rgba[i * 4 + 2] = px[i * 3 + 2]; rgba[i * 4 + 3] = 255; }
    const code = jsQR(rgba, w, h);
    if (code) return code.data;
  }
  return null;
}

// =================================================================================================
// A. ELAM-29 — batch closure & eligibility (Super Admin)
// =================================================================================================
async function adminSuite(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await loginAdmin(page);

  await check(`ELAM-80/377: batch list shows Active / Closed from the API${sfx}`, "", async () => {
    const listed = page.waitForResponse((r) => pathIs(r.url(), "/batches"));
    await page.goto(`${BASE}/admin/batches`);
    const api = (await (await listed).json()).data;
    const row = (code) => page.locator("tr").filter({ has: page.getByRole("link", { name: code, exact: true }) });
    for (const code of ["S4F-2026-003", "AICTE-2025-004", "S4F-2025-008", "S4F-2025-009"]) {
      await vis(row(code));
      const want = api.find((b) => b.batch_code === code).status === "ACTIVE" ? "Active" : "Closed";
      assert((await row(code).innerText()).includes(want), `${code} should say ${want}`);
    }
    return "S4F-2026-003 Active; AICTE-2025-004, S4F-2025-008, S4F-2025-009 Closed (same as GET /batches)";
  });

  await check(`ELAM-80: Close batch only on an active batch; closed batch shows the eligibility panel${sfx}`, "", async () => {
    await page.goto(`${BASE}/admin/batches/102`);
    await vis(page.getByTestId("eligibility-panel"));
    assert((await page.getByTestId("close-batch").count()) === 0, "Close shown on a closed batch");
    await vis(page.getByText("Closed on"));
    await page.goto(`${BASE}/admin/batches/106`);
    await vis(page.getByTestId("close-batch"));
    assert(await page.getByTestId("close-batch").isEnabled(), "Close disabled on an active batch");
    assert((await page.getByTestId("eligibility-panel").count()) === 0, "eligibility panel on an active batch");
    if (isMobile(page)) await noOverflow(page);
    return "AICTE-2025-004: panel, no Close; S4F-2026-003: Close enabled, no panel";
  });

  await check(`ELAM-80/381: batch the server says can't be closed yet → button disabled with its reason${sfx}`, "", async () => {
    const r = await apiFetch(page, "POST", "/batches", { program_id: 1, institution_id: 1, course_id: 1, trainer_id: 2, start_date: "2027-06-01", end_date: "2027-09-30" });
    assert(r.status === 201 || r.status === 200, `create ${r.status}`);
    const id = r.json.data.id;
    // A full load would reset the mock, so open the new batch from inside the app.
    await page.evaluate((id) => { history.pushState({}, "", `/admin/batches/${id}`); dispatchEvent(new PopStateEvent("popstate")); }, id);
    await vis(page.getByTestId("close-blocked-reason"));
    assert(await page.getByTestId("close-batch").isDisabled(), "Close not disabled");
    const reason = await page.getByTestId("close-blocked-reason").innerText();
    assert(/hasn't started yet/.test(reason), reason);
    const direct = await apiFetch(page, "POST", `/admin/batches/${id}/close`);
    assert(direct.status === 422 && direct.json.error_code === "BATCH_NOT_CLOSABLE", `direct close ${direct.status}`);
    return `new batch starting 1 Jun 2027: disabled, "${reason}"; API → 422 BATCH_NOT_CLOSABLE`;
  });

  await check(`ELAM-81: confirm dialog details; Cancel sends nothing${sfx}`, "S4F-2026-003", async () => {
    await page.goto(`${BASE}/admin/batches/106`);
    const rec = recorder(page, /\/admin\/batches\/106\/close/);
    await page.getByTestId("close-batch").click();
    const d = page.getByTestId("close-batch-dialog");
    await vis(d);
    const t = await d.innerText();
    for (const s of ["S4F-2026-003", "Skills4Future — Foundation Course", "Government College of Engineering, Nagpur", "12", "Closing this batch is permanent and starts certificate eligibility checks for all enrolled students."]) assert(t.includes(s), `missing ${s}`);
    if (isMobile(page)) { const box = await d.boundingBox(); assert(box.x >= 0 && box.x + box.width <= width + 1, "dialog wider than the screen"); }
    await d.getByRole("button", { name: "Cancel" }).click();
    await gone(d);
    rec.stop();
    assert(rec.list.length === 0, `${rec.list.length} close requests after Cancel`);
    assert((await page.getByText("Active", { exact: true }).count()) > 0, "status changed");
    return "batch, program, institution, 12 students, permanent warning; Cancel → 0 requests, still Active";
  });

  await check(`ELAM-381: a failed close keeps the dialog open with a plain message${sfx}`, "", async () => {
    await setFail(page, "close-batch");
    await page.getByTestId("close-batch").click();
    const d = page.getByTestId("close-batch-dialog");
    await d.getByRole("button", { name: "Close batch" }).click();
    await vis(page.getByTestId("close-batch-error"));
    const msg = await page.getByTestId("close-batch-error").innerText();
    assert(msg === "Couldn't close the batch. Please try again.", msg);
    await setFail(page, "");
    await d.getByRole("button", { name: "Cancel" }).click();
    await gone(d);
    assert((await page.getByTestId("close-batch").count()) === 1, "Close button gone after failure");
    return `"${msg}"; batch still active`;
  });

  let summary;
  await check(`ELAM-81/380: Confirm sends one request (double click), toast, then PENDING → COMPLETED${sfx}`, "", async () => {
    const rec = recorder(page, /\/admin\/batches\/106\/close/);
    await page.getByTestId("close-batch").click();
    const d = page.getByTestId("close-batch-dialog");
    const btn = d.getByRole("button", { name: "Close batch" });
    const resp = page.waitForResponse((r) => r.url().includes("/admin/batches/106/close"));
    await btn.dblclick();
    await vis(d.getByRole("button", { name: "Closing…" }), 3000);
    assert(await d.getByRole("button", { name: "Closing…" }).isDisabled(), "confirm not disabled while sending");
    const body = await (await resp).json();
    assert(body.data.eligibility.status === "PENDING", "close response not PENDING");
    await vis(toast(page, "Batch S4F-2026-003 closed"));
    await gone(d);
    await vis(page.getByTestId("eligibility-pending"));
    assert((await page.getByTestId("eligibility-row").count()) + (await page.getByTestId("eligibility-card").count()) === 0, "rows shown while PENDING");
    await vis(page.getByTestId("eligibility-results"), 15000);
    rec.stop();
    assert(rec.list.filter((r) => r.method === "POST").length === 1, `${rec.list.length} close requests`);
    assert((await page.getByText("Closed", { exact: true }).count()) > 0, "badge not Closed");
    assert((await page.getByTestId("close-batch").count()) === 0, "Close still shown after closing");
    summary = (await apiFetch(page, "GET", "/admin/batches/106/eligibility")).json.data;
    return `1 POST; "Eligibility check in progress" without rows, then results (polled every 5 s); badge Closed; Close button gone`;
  });

  await check(`ELAM-377/378: counts are the server's summary and match the rows${sfx}`, "", async () => {
    assert(summary?.status === "COMPLETED", "no summary");
    const val = async (label) => (await page.getByTestId(`summary-${label}`).locator("p").nth(1).innerText()).trim();
    assert(await val("evaluated") === String(summary.summary.evaluated), "evaluated");
    assert(await val("eligible") === String(summary.summary.eligible), "eligible");
    assert(await val("not-eligible") === String(summary.summary.notEligible), "not eligible");
    const rows = isMobile(page) ? page.getByTestId("eligibility-card") : page.getByTestId("eligibility-row");
    assert((await rows.count()) === summary.summary.evaluated, `rows ${await rows.count()} vs ${summary.summary.evaluated}`);
    assert(summary.summary.eligible > 0 && summary.students.some((s) => s.reasons.length === 1) && summary.students.some((s) => s.reasons.length >= 2), "mix missing");
    return `Evaluated ${summary.summary.evaluated} · Eligible ${summary.summary.eligible} · Not eligible ${summary.summary.notEligible}; ${await rows.count()} ${isMobile(page) ? "cards" : "table rows"}; mix of 0/1/2 reasons`;
  });

  await check(`ELAM-379: every reason shown with the server's message; chip only with numbers${sfx}`, "Priya", async () => {
    const priya = summary.students.find((s) => s.name === "Priya Student");
    const item = (isMobile(page) ? page.getByTestId("eligibility-card") : page.getByTestId("eligibility-row")).filter({ hasText: "Priya Student" });
    const shown = await item.getByTestId("reason").allInnerTexts();
    assert(shown.length === priya.reasons.length && priya.reasons.length === 2, `reasons ${shown.length}`);
    priya.reasons.forEach((r, i) => assert(shown[i].includes(r.message), `"${shown[i]}" lacks "${r.message}"`));
    const chips = await item.getByTestId("reason-chip").allInnerTexts();
    assert(chips[0] === "25% / 75%", `chip ${chips[0]}`);
    const noNumbers = summary.students.flatMap((s) => s.reasons).find((r) => r.actual === null || r.actual === undefined);
    if (noNumbers) {
      const who = summary.students.find((s) => s.reasons.includes(noNumbers));
      const it = (isMobile(page) ? page.getByTestId("eligibility-card") : page.getByTestId("eligibility-row")).filter({ hasText: who.name });
      const n = await it.getByTestId("reason-chip").count();
      assert(n === who.reasons.filter((r) => typeof r.actual === "number").length, `${who.name}: ${n} chips`);
    }
    return `Priya: ${shown.map((s) => `"${s}"`).join(", ")}; "No attendance recorded" has no chip`;
  });

  await check(`ELAM-378: filters and search${sfx}`, "", async () => {
    const rows = () => (isMobile(page) ? page.getByTestId("eligibility-card") : page.getByTestId("eligibility-row"));
    const f = page.getByTestId("eligibility-filters");
    await f.getByRole("button", { name: /^Eligible/ }).click();
    assert((await rows().count()) === summary.summary.eligible, "eligible filter");
    await f.getByRole("button", { name: /^Not eligible/ }).click();
    assert((await rows().count()) === summary.summary.notEligible, "not eligible filter");
    await page.getByLabel("Search students").fill("priya");
    assert((await rows().count()) === 1, "search priya");
    await page.getByLabel("Search students").fill(summary.students.find((s) => s.status === "ELIGIBLE").email);
    await vis(page.getByText("No students match"));
    await page.getByRole("button", { name: "Show all" }).click();
    assert((await rows().count()) === summary.summary.evaluated, "show all");
    if (isMobile(page)) await noOverflow(page);
    return `Eligible ${summary.summary.eligible}, Not eligible ${summary.summary.notEligible}, "priya" → 1, eligible email under Not eligible → empty, Show all → ${summary.summary.evaluated}`;
  });

  await check(`ELAM-381: eligibility error → Retry recovers${sfx}`, "AICTE-2025-004", async () => {
    await page.goto(`${BASE}/admin/batches/102`);
    await vis(page.getByTestId("eligibility-results"));
    await setFail(page, "eligibility");
    await page.goto(`${BASE}/admin/batches/102`);
    await vis(page.getByText("Couldn't load eligibility results"), 12000);
    await setFail(page, "");
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByTestId("eligibility-results"));
    return "500 → 'Couldn't load eligibility results' + Retry → results";
  });

  await ctx.close();
}

async function roleGuardSuite() {
  const { ctx, page } = await newPage(1280, 800);
  await check("ELAM-80/382: a trainer can't reach batch closing or eligibility", "", async () => {
    await loginTrainer(page);
    await page.evaluate(() => { history.pushState({}, "", "/admin/batches/106"); dispatchEvent(new PopStateEvent("popstate")); });
    await page.waitForURL(/\/403$/);
    const c = await apiFetch(page, "POST", "/admin/batches/106/close");
    const e = await apiFetch(page, "GET", "/admin/batches/102/eligibility");
    assert(c.status === 403 && e.status === 403, `${c.status} ${e.status}`);
    return "/admin/batches/106 → /403; POST close 403; GET eligibility 403";
  });
  await check("ELAM-80/382: a student can't reach batch closing or eligibility", "", async () => {
    await signOut(page);
    await loginStudent(page);
    await page.evaluate(() => { history.pushState({}, "", "/admin/batches/106"); dispatchEvent(new PopStateEvent("popstate")); });
    await page.waitForURL(/\/403$/);
    const c = await apiFetch(page, "POST", "/admin/batches/106/close");
    const e = await apiFetch(page, "GET", "/admin/batches/102/eligibility");
    assert(c.status === 403 && e.status === 403, `${c.status} ${e.status}`);
    return "/admin/batches/106 → /403; POST close 403; GET eligibility 403";
  });
  await ctx.close();
}

// =================================================================================================
// B. ELAM-31 — student certificates
// =================================================================================================
async function studentSuite(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await loginStudent(page);
  const items = page.getByTestId("certificate-item");
  const item = (code) => items.filter({ hasText: code });
  let enr;

  await check(`ELAM-84/85: Certificates section lists every batch with its status${sfx}`, "", async () => {
    enr = (await apiFetch(page, "GET", "/student/enrollments")).json.data;
    await vis(items);
    assert((await items.count()) === enr.length, `${await items.count()} items vs ${enr.length} batches`);
    for (const e of enr) {
      const st = e.certificate?.status ?? "NONE";
      assert((await item(e.batch.batch_code).getAttribute("data-status")) === st, `${e.batch.batch_code} ${st}`);
    }
    const got = enr.map((e) => `${e.batch.batch_code}=${e.certificate?.status ?? "null"}`).join(", ");
    for (const s of ["ISSUED", "ELIGIBLE", "NOT_ELIGIBLE", "REVOKED", "null"]) assert(got.includes(`=${s}`), `no ${s}`);
    if (isMobile(page)) await noOverflow(page);
    return got;
  });

  await check(`ELAM-85/389: each status's wording; reasons exactly as sent${sfx}`, "", async () => {
    await vis(item("S4F-2026-001").getByText("Available after the batch is closed."));
    await vis(item("S4F-2025-008").getByText("You're eligible — your certificate is being generated."));
    await vis(item("FDP-2024-001").getByText("This certificate has been revoked."));
    assert((await item("FDP-2024-001").getByRole("button").count()) === 0, "revoked has buttons");
    assert((await item("S4F-2025-008").getByRole("button").count()) === 0, "eligible has buttons");
    const ne = enr.find((e) => e.batch.batch_code === "AICTE-2025-004").certificate;
    const shown = await item("AICTE-2025-004").getByTestId("certificate-reasons").locator("li").allInnerTexts();
    assert(JSON.stringify(shown) === JSON.stringify(ne.reasons.map((r) => r.message)), `${shown} vs ${ne.reasons.map((r) => r.message)}`);
    return `null / ELIGIBLE / REVOKED wording; NOT_ELIGIBLE reasons ${JSON.stringify(shown)}; no buttons on revoked or eligible`;
  });

  await check(`ELAM-389: issued certificate details and copy ID${sfx}`, "S4F-2025-009", async () => {
    const c = enr.find((e) => e.batch.batch_code === "S4F-2025-009").certificate;
    const t = (await item("S4F-2025-009").getByTestId("certificate-details").innerText()).replace(/\s+/g, " ");
    for (const s of ["Priya Student", "Skills4Future — Foundation Course", "S4F-2025-009", longDate(c.issuedAt), ISSUED_UID, "Issued"]) assert(t.includes(s), `missing ${s} in ${t}`);
    await item("S4F-2025-009").getByRole("button", { name: "Copy certificate ID" }).click();
    await vis(toast(page, "Certificate ID copied"));
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert(clip === ISSUED_UID, `clipboard ${clip}`);
    return `name, program, batch, ${longDate(c.issuedAt)}, ID ${ISSUED_UID}, Issued; copy → clipboard`;
  });

  let pdfPath;
  await check(`ELAM-390/391: Preview shows the server's PDF; Download reuses it with the server's file name${sfx}`, "", async () => {
    const rec = recorder(page, /\/student\/batches\/109\/certificate/);
    await item("S4F-2025-009").getByRole("button", { name: /^Preview/ }).click();
    const d = page.getByTestId("certificate-preview");
    await vis(d);
    let blobUrl;
    if (isMobile(page)) {
      await vis(d.getByTestId("preview-phone"));
      blobUrl = await d.getByRole("link", { name: "Open in new tab" }).getAttribute("href");
    } else {
      await vis(d.getByTestId("preview-frame"));
      blobUrl = await d.getByTestId("preview-frame").getAttribute("src");
      await vis(d.getByRole("link", { name: "Open in new tab" }));
    }
    assert(blobUrl?.startsWith("blob:"), `preview src ${blobUrl}`);
    const dl = page.waitForEvent("download");
    await d.getByRole("button", { name: /^Download/ }).click();
    const file = await dl;
    const name = file.suggestedFilename();
    assert(name === `Edunet-Certificate-S4F-2025-009-${ISSUED_UID}.pdf`, name);
    pdfPath = `${DIR}output/cert-${width}.pdf`;
    await file.saveAs(pdfPath);
    assert(readFileSync(pdfPath).subarray(0, 5).toString() === "%PDF-", "not a PDF");
    await d.getByRole("button", { name: "Close" }).first().click();
    await gone(d);
    const alive = await page.evaluate(async (u) => { try { await fetch(u); return true; } catch { return false; } }, blobUrl);
    rec.stop();
    assert(!alive, "object URL not revoked after closing");
    assert(rec.list.length === 1, `${rec.list.length} certificate requests (Download should reuse the preview's file)`);
    return `${isMobile(page) ? "phone: 'Open in new tab' + Download" : "iframe blob: PDF"}; Download → ${name}; 1 request; object URL revoked on close`;
  });

  await check(`ELAM-391: Download button (fresh page) — one request on double click, disabled while running${sfx}`, "", async () => {
    await page.reload();
    await vis(item("S4F-2025-009"));
    const rec = recorder(page, /\/student\/batches\/109\/certificate/);
    const btn = item("S4F-2025-009").getByRole("button", { name: /Download certificate/ });
    const dl = page.waitForEvent("download");
    await btn.dblclick();
    await vis(item("S4F-2025-009").getByRole("button", { name: /Download certificate/ }).filter({ hasText: "Downloading…" }), 3000);
    const file = await dl;
    await vis(toast(page, "Certificate downloaded"));
    rec.stop();
    assert(rec.list.length === 1, `${rec.list.length} requests`);
    assert(file.suggestedFilename().endsWith(".pdf"), file.suggestedFilename());
    return `1 request; "Downloading…" while running; ${file.suggestedFilename()}`;
  });

  await check(`ELAM-393: download error → plain toast; button comes back${sfx}`, "", async () => {
    await page.reload();
    await vis(item("S4F-2025-009"));
    await setFail(page, "certificate-pdf");
    await item("S4F-2025-009").getByRole("button", { name: /Download certificate/ }).click();
    await vis(toast(page, "Couldn't download the certificate"));
    const t = await toast(page, "Couldn't download the certificate").innerText();
    assert(t.includes("Couldn't get the certificate. Please try again."), t);
    assert(!/INTERNAL_ERROR|500/.test(t), "raw code shown");
    await setFail(page, "");
    assert(await item("S4F-2025-009").getByRole("button", { name: /Download certificate/ }).isEnabled(), "button stuck");
    return `toast "Couldn't download the certificate — Couldn't get the certificate. Please try again."`;
  });

  await check(`ELAM-393: preview error → message + Retry${sfx}`, "", async () => {
    await page.reload();
    await vis(item("S4F-2025-009"));
    await setFail(page, "certificate-pdf");
    await item("S4F-2025-009").getByRole("button", { name: /^Preview/ }).click();
    await vis(page.getByTestId("preview-error"));
    await setFail(page, "");
    await page.getByTestId("preview-error").getByRole("button", { name: "Retry" }).click();
    await vis(isMobile(page) ? page.getByTestId("preview-phone") : page.getByTestId("preview-frame"));
    await page.getByTestId("certificate-preview").getByRole("button", { name: "Close" }).first().click();
    return "500 → message + Retry → PDF";
  });

  await check(`ELAM-393: loading, error with Retry, empty${sfx}`, "", async () => {
    await setFail(page, "student-enrollments");
    await page.reload();
    await vis(page.getByText("Couldn't load your certificates"), 12000);
    await setFail(page, "");
    await page.getByRole("button", { name: "Retry" }).nth(1).click().catch(async () => { await page.getByRole("button", { name: "Retry" }).last().click(); });
    await vis(items);
    return "enrollments 500 → 'Couldn't load your certificates' + Retry → list";
  });

  if (width === 1280 && pdfPath) {
    await check("ELAM-390/406: the PDF holds the details and a QR code to /verify/<id>", "", async () => {
      const buf = readFileSync(pdfPath);
      const text = pdfText(buf).join(" | ");
      for (const s of ["Priya Student", "Skills4Future — Foundation Course".replace("—", ""), "S4F-2025-009", ISSUED_UID]) assert(text.includes(s.trim().split("  ")[0]), `PDF lacks ${s}`);
      const qr = pdfQr(buf);
      assert(qr === `${BASE}/verify/${ISSUED_UID}`, `QR says ${qr}`);
      return `text has name, batch, ID; QR decodes to ${qr}`;
    });
  }

  await check(`ELAM-405/408: verify page while logged in — no sign-out, no token sent${sfx}`, "", async () => {
    const rec = recorder(page, /\/public\/verify\//);
    await page.goto(`${BASE}/verify/${ISSUED_UID}`);
    await vis(page.getByTestId("verify-valid"));
    rec.stop();
    assert(rec.list.length === 1 && rec.list[0].auth === null, `requests ${JSON.stringify(rec.list)}`);
    assert(page.url().endsWith(`/verify/${ISSUED_UID}`), page.url());
    await page.goto(`${BASE}/student`);
    await vis(page.getByRole("heading", { name: "Dashboard", level: 1 }));
    return "VALID shown; 1 request without Authorization; still signed in afterwards";
  });

  await ctx.close();
}

// =================================================================================================
// C. ELAM-402 — public verification (logged out)
// =================================================================================================
async function publicSuite(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await page.goto(`${BASE}/`);

  await check(`ELAM-403/405/406: VALID shows only the server's details; no login redirect; one request${sfx}`, "", async () => {
    const rec = recorder(page, /\/public\/verify\//);
    await page.goto(`${BASE}/verify/${ISSUED_UID}`);
    await vis(page.getByTestId("verify-valid"));
    const t = (await page.getByTestId("verify-valid").innerText()).replace(/\s+/g, " ");
    for (const s of ["Verified certificate", "Priya Student", "Skills4Future — Foundation Course", "13 Feb 2026", ISSUED_UID]) assert(t.includes(s), `missing ${s}`);
    assert(!/@edunet|email|Batch/i.test(t), "extra student details shown");
    rec.stop();
    assert(rec.list.length === 1, `${rec.list.length} requests (StrictMode must not double it)`);
    assert(rec.list[0].auth === null, "Authorization header sent");
    assert(page.url().endsWith(`/verify/${ISSUED_UID}`), `redirected to ${page.url()}`);
    assert((await page.title()).includes("Verify certificate"), await page.title());
    assert((await page.locator('meta[name="robots"][content="noindex"]').count()) >= 1, "no robots noindex");
    if (isMobile(page)) await noOverflow(page);
    return `name, program, 13 Feb 2026, ID; 1 request, no token; title "${await page.title()}"; robots noindex`;
  });

  await check(`ELAM-407: NOT_FOUND (404 and 200 forms) → no details${sfx}`, "", async () => {
    for (const uid of ["nope-123", "test-not-found-200"]) {
      await page.goto(`${BASE}/verify/${uid}`);
      await vis(page.getByTestId("verify-not-found"));
      assert((await page.getByText("No certificate found for this ID").count()) === 1, uid);
      assert(!(await page.getByTestId("verify-not-found").innerText()).includes("Priya"), "details shown");
    }
    return "404 and 200 { status: NOT_FOUND } → 'No certificate found for this ID'";
  });

  await check(`ELAM-407: revoked (any non-VALID status) → neutral, never valid${sfx}`, "", async () => {
    await page.goto(`${BASE}/verify/${REVOKED_UID}`);
    await vis(page.getByTestId("verify-unverifiable"));
    const t = await page.getByTestId("verify-unverifiable").innerText();
    assert(t.includes("This certificate cannot be verified") && !/Verified certificate|Priya/.test(t), t);
    return "200 { status: REVOKED } → 'This certificate cannot be verified'";
  });

  await check(`ELAM-404: invalid ID → no request${sfx}`, "", async () => {
    const rec = recorder(page, /\/public\/verify\//);
    for (const bad of ["bad%20id!!", "a".repeat(129), "%20%20"]) {
      await page.goto(`${BASE}/verify/${bad}`);
      await vis(page.getByTestId("verify-invalid"));
    }
    rec.stop();
    assert(rec.list.length === 0, `${rec.list.length} requests`);
    return "'bad id!!', 129 chars, blank → 'Invalid certificate link', 0 requests";
  });

  await check(`ELAM-409: server error → "couldn't check" + Retry (works)${sfx}`, "", async () => {
    await page.goto(`${BASE}/verify/test-server-error`);
    await vis(page.getByTestId("verify-error"));
    assert((await page.getByText("No certificate found").count()) === 0, "shown as not found");
    await setFail(page, "verify");
    await page.goto(`${BASE}/verify/${ISSUED_UID}`);
    await vis(page.getByTestId("verify-error"));
    await setFail(page, "");
    const rec = recorder(page, /\/public\/verify\//);
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByTestId("verify-valid"));
    rec.stop();
    assert(rec.list.length === 1, `${rec.list.length} retry requests`);
    return "500 → 'We couldn't check this right now' (not 'not found'); Retry → 1 request → VALID";
  });

  await check(`ELAM-403: /verify with no ID → enter an ID${sfx}`, "", async () => {
    await page.goto(`${BASE}/verify`);
    await page.getByLabel("Certificate ID").fill("bad id");
    await page.getByRole("button", { name: "Verify" }).click();
    await vis(page.getByText("Enter the ID exactly as printed"));
    await page.getByLabel("Certificate ID").fill(`  ${ISSUED_UID} `);
    await page.getByRole("button", { name: "Verify" }).click();
    await page.waitForURL(new RegExp(`/verify/${ISSUED_UID}$`));
    await vis(page.getByTestId("verify-valid"));
    if (isMobile(page)) await noOverflow(page);
    return "bad entry → message; padded ID → /verify/<id> → VALID";
  });

  await check(`ELAM-410: the QR URL from the PDF opens the VALID page, logged out${sfx}`, "", async () => {
    const pdf = `${DIR}output/cert-1280.pdf`;
    let url;
    try { url = pdfQr(readFileSync(pdf)); } catch { url = null; }
    assert(url, "no PDF/QR from the student run (run the student suite first)");
    await page.goto(url);
    await vis(page.getByTestId("verify-valid"));
    return `${url} → Verified certificate`;
  });

  await ctx.close();
}

// =================================================================================================
// D. ELAM-420 / ELAM-439 — reports and CSV export
// =================================================================================================
async function reportsSuite(width, height) {
  const sfx = ` @${width}`;
  const { ctx, page } = await newPage(width, height);
  await loginAdmin(page);
  const reportResp = (params) => page.waitForResponse((r) => pathIs(r.url(), "/admin/reports") && new URL(r.url()).searchParams.toString() === new URLSearchParams(params).toString());
  const cardVal = async (label) => (await page.getByTestId("report-cards").getByTestId(`summary-${label}`).locator("p").nth(1).innerText()).trim();
  async function cardsMatch(d) {
    const want = { "total-programs": String(d.total_programs), "total-batches": String(d.total_batches), "total-students": String(d.total_students), "average-attendance": exactPct(d.avg_attendance_pct), "course-completion": exactPct(d.completion_pct), "certification-rate": exactPct(d.certification_rate_pct) };
    for (const [k, v] of Object.entries(want)) { const got = await cardVal(k); assert(got === v, `${k}: ${got} vs ${v}`); }
    return want;
  }

  await check(`ELAM-421/422/423: six metrics from GET /api/admin/reports, shown exactly${sfx}`, "", async () => {
    const r = reportResp({});
    await page.goto(`${BASE}/admin/reports`);
    const d = (await (await r).json()).data;
    await vis(page.getByTestId("report-cards"));
    const labels = await page.getByTestId("report-cards").locator("[data-testid^=summary-]").count();
    assert(labels === 6, `${labels} cards`);
    const w = await cardsMatch(d);
    if (isMobile(page)) await noOverflow(page);
    return Object.entries(w).map(([k, v]) => `${k} ${v}`).join(", ");
  });

  await check(`ELAM-424/425: filters alone, together and cleared (URL + params + numbers)${sfx}`, "", async () => {
    let step = "program";
    let both;
    try {
    let r = reportResp({ program_id: "1" });
    await page.getByLabel("Program").selectOption({ label: "Skills4Future — Foundation Course" });
    await cardsMatch((await (await r).json()).data);
    assert(page.url().includes("program_id=1"), page.url());
    step = "both";
    r = reportResp({ program_id: "1", institution_id: "5" });
    await page.getByLabel("Institution").selectOption({ label: "KIT's College of Engineering, Kolhapur" });
    both = (await (await r).json()).data;
    await cardsMatch(both);
    step = "institution only";
    const r2 = page.waitForResponse((x) => pathIs(x.url(), "/admin/reports") && new URL(x.url()).search === "?institution_id=5");
    await page.getByLabel("Program").selectOption({ label: "All programs" });
    await cardsMatch((await (await r2).json()).data);
    step = "clear";
    // The overall view was loaded a moment ago, so the page may show it from its cache without a new request.
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.waitForURL((u) => !u.search.includes("_id="));
    const overall = (await apiFetch(page, "GET", "/admin/reports")).json.data;
    await vis(page.getByTestId("report-scope").filter({ hasText: "All programs · All institutions" }));
    await cardsMatch(overall);
    assert(!page.url().includes("_id="), page.url());
    } catch (e) { throw new Error(`[${step}] ${e.message}`); }
    return `program=1 → match; program=1&institution=5 → batches ${both.total_batches}; institution=5 only → match; cleared → overall, URL clean`;
  });

  await check(`ELAM-426: certification numbers agree with the eligibility results${sfx}`, "", async () => {
    const rep = (await apiFetch(page, "GET", "/admin/reports")).json.data;
    const e102 = (await apiFetch(page, "GET", "/admin/batches/102/eligibility")).json.data.summary;
    const e105 = (await apiFetch(page, "GET", "/admin/batches/105/eligibility")).json.data.summary;
    const row = (c) => rep.rows.find((x) => x.batch_code === c);
    assert(row("AICTE-2025-004").certification_pct === round1((e102.eligible / e102.evaluated) * 100), "AICTE");
    assert(row("FDP-2024-001").certification_pct === round1(((e105.eligible - 1) / e105.evaluated) * 100), "FDP (1 revoked)");
    assert(row("S4F-2026-001").certification_pct === null, "active batch should be —");
    assert(row("S4F-2025-008").certification_pct === 0, "generating batch issues none yet");
    return `AICTE ${row("AICTE-2025-004").certification_pct}% = ${e102.eligible}/${e102.evaluated}; FDP ${row("FDP-2024-001").certification_pct}% = (${e105.eligible}−1 revoked)/${e105.evaluated}; active → —; generating → 0`;
  });

  await check(`ELAM-429: loading / error + Retry${sfx}`, "", async () => {
    await setFail(page, "admin-reports");
    await page.goto(`${BASE}/admin/reports`);
    await vis(page.getByText("Couldn't load the report"), 12000);
    await setFail(page, "");
    const r = reportResp({});
    await page.getByRole("button", { name: "Retry" }).click();
    await cardsMatch((await (await r).json()).data);
    return "500 → 'Couldn't load the report' + Retry → numbers";
  });

  // ---------- Export ----------
  async function exportWith(label, setup, params) {
    await check(`ELAM-440/441/442: Export CSV — ${label}${sfx}`, "", async () => {
      await page.goto(`${BASE}/admin/reports${params ? `?${params}` : ""}`);
      await vis(page.getByTestId("report-cards"));
      if (setup) await setup();
      const rec = recorder(page, /\/admin\/reports\/export\.csv/);
      const resp = page.waitForResponse((r) => r.url().includes("/admin/reports/export.csv"));
      const dl = page.waitForEvent("download");
      await page.getByTestId("export-csv").dblclick();
      await vis(page.getByTestId("export-csv").filter({ hasText: "Preparing…" }), 3000);
      assert(await page.getByTestId("export-csv").isDisabled(), "button not disabled while exporting");
      const res = await resp;
      const file = await dl;
      await vis(toast(page, "Report downloaded"));
      rec.stop();
      assert(rec.list.length === 1, `${rec.list.length} export requests`);
      const sent = new URL(rec.list[0].url).searchParams.toString();
      assert(sent === (params ?? ""), `params "${sent}" vs "${params ?? ""}"`);
      const cd = res.headers()["content-disposition"];
      const want = /filename="([^"]+)"/.exec(cd)?.[1];
      assert(file.suggestedFilename() === want, `${file.suggestedFilename()} vs ${want}`);
      const path = `${DIR}output/report-${width}-${label.replace(/\W+/g, "_")}.csv`;
      await file.saveAs(path);
      const lines = readFileSync(path, "utf8").replace(/^\uFEFF/, "").split(/\r\n/);
      assert(lines[0] === "program,institution,total_programs,total_batches,total_students,avg_attendance_pct,completion_pct,certification_rate_pct", lines[0]);
      const d = (await apiFetch(page, "GET", `/admin/reports${params ? `?${params}` : ""}`)).json.data;
      const vals = lines[1].split(",").slice(-6);
      const exp = [d.total_programs, d.total_batches, d.total_students, d.avg_attendance_pct, d.completion_pct, d.certification_rate_pct].map((v) => (v === null ? "" : String(v)));
      assert(JSON.stringify(vals) === JSON.stringify(exp), `${vals} vs ${exp}`);
      assert(await page.getByTestId("export-csv").isEnabled(), "button didn't come back");
      return `1 request (double click), params "${sent}", file ${want}, metrics row = API (${exp.join(",")})`;
    });
  }
  await exportWith("no filters", null, "");
  await exportWith("program only", null, "program_id=1");
  await exportWith("institution only", null, "institution_id=5");
  await exportWith("program + institution", null, "program_id=1&institution_id=5");

  await check(`ELAM-442: no Content-Disposition → fallback name edunet-report-<date>[-program][-institution].csv${sfx}`, "", async () => {
    await page.goto(`${BASE}/admin/reports?program_id=1&institution_id=5`);
    await vis(page.getByTestId("report-cards"));
    await setFail(page, "admin-export-no-filename");
    const dl = page.waitForEvent("download");
    await page.getByTestId("export-csv").click();
    const name = (await dl).suggestedFilename();
    await setFail(page, "");
    assert(/^edunet-report-\d{4}-\d{2}-\d{2}-skills4future-foundation-course-kitk-mh-009\.csv$/.test(name), name);
    return name;
  });

  await check(`ELAM-443/444: export error → toast with Retry; Retry works; page keeps working${sfx}`, "", async () => {
    await page.goto(`${BASE}/admin/reports`);
    await vis(page.getByTestId("report-cards"));
    await setFail(page, "admin-export");
    await page.getByTestId("export-csv").click();
    const t = toast(page, "Export didn't work");
    await vis(t);
    assert((await t.innerText()).includes("Couldn't export the report. Please try again."), await t.innerText());
    assert(await page.getByTestId("export-csv").isEnabled(), "button stuck after failure");
    await setFail(page, "");
    const dl = page.waitForEvent("download");
    await t.getByRole("button", { name: "Retry" }).click();
    await dl;
    await vis(toast(page, "Report downloaded"));
    const r = reportResp({ program_id: "3" });
    await page.getByLabel("Program").selectOption({ label: "AICTE Green Skills 2025" });
    await cardsMatch((await (await r).json()).data);
    if (isMobile(page)) await noOverflow(page);
    return "500 → 'Export didn't work' + Retry → file downloaded; filter still updates the numbers";
  });

  await check(`ELAM-421: reports are Super Admin only${sfx}`, "", async () => {
    await signOut(page);
    await loginStudent(page);
    await page.evaluate(() => { history.pushState({}, "", "/admin/reports"); dispatchEvent(new PopStateEvent("popstate")); });
    await page.waitForURL(/\/403$/);
    const r = await apiFetch(page, "GET", "/admin/reports/export.csv");
    assert(r.status === 403, `export as student ${r.status}`);
    return "student → /403; export.csv → 403";
  });

  await ctx.close();
}

// =================================================================================================
const sizes = [[1280, 800], [375, 812]];
for (const [w, h] of sizes) {
  if (!ONLY || ONLY === "admin") await adminSuite(w, h);
}
if (!ONLY || ONLY === "admin") await roleGuardSuite();
for (const [w, h] of sizes) if (!ONLY || ONLY === "student") await studentSuite(w, h);
for (const [w, h] of sizes) if (!ONLY || ONLY === "public") await publicSuite(w, h);
for (const [w, h] of sizes) if (!ONLY || ONLY === "reports") await reportsSuite(w, h);

await browser.close();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed`);
if (consoleProblems.length) { console.log("Console problems:"); for (const c of consoleProblems) console.log("  " + c); }
writeFileSync(`${DIR}output/certification-results.json`, JSON.stringify({ results, consoleProblems }, null, 2));
process.exit(passed === results.length && consoleProblems.length === 0 ? 0 : 1);
