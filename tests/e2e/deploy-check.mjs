// Vercel readiness: deep links + reload on the production build (vite preview, demo mode), the vercel.json response headers
// (added to every document here, since vite preview doesn't read vercel.json), certificate preview/download, CSV export,
// demo badge, the one-time reload when a page chunk is missing, and the "API URL not configured" screen (mocks off, no URL).
// Headed Chromium at 1280 and 375. Each deep link opens in a fresh browser context.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
mkdirSync(new URL("./output/screens/", import.meta.url), { recursive: true }); // screenshots and results (git-ignored)
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

const BASE = "http://localhost:4173";
const NOAPI = "http://localhost:4174";
const NOMOCK = "http://localhost:4175"; // mocks off, fake API URL: no service worker, so chunk requests can be intercepted
const REPO = fileURLToPath(new URL("../../", import.meta.url));
const VALID_UID = "q8Zt3VnK7LmP2xR9wBc4Hs6J";
const results = [];
const consoleProblems = [];
const strayRequests = new Set();
let current = "";

const vercel = JSON.parse(readFileSync(`${REPO}/vercel.json`, "utf8"));
const headersFor = (pathname) => {
  const out = {};
  for (const h of vercel.headers) {
    const re = new RegExp(`^${h.source.replace("(.*)", ".*")}$`);
    if (re.test(pathname)) for (const { key, value } of h.headers) out[key] = value;
  }
  return out;
};

const browser = await chromium.launch({ headless: !!process.env.HEADLESS, slowMo: 5, executablePath: process.env.CHROMIUM_PATH || undefined });

async function check(id, fn) {
  current = id;
  try {
    const ev = await fn();
    results.push({ id, ok: true });
    console.log(`PASS ${id} — ${ev ?? ""}`);
  } catch (e) {
    results.push({ id, ok: false });
    console.log(`FAIL ${id} — ${String(e.message).split("\n").slice(0, 3).join(" | ")}`);
  }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const vis = async (loc, timeout = 10000) => { await loc.first().waitFor({ state: "visible", timeout }); };

const USERS = {
  admin: { id: 1, full_name: "Asha Admin", email: "admin@edunet.org", role: "SUPER_ADMIN" },
  trainer: { id: 2, full_name: "Ravi Trainer", email: "trainer@edunet.org", role: "TRAINER" },
  student: { id: 3, full_name: "Priya Student", email: "student@edunet.org", role: "STUDENT" },
};

/** A fresh context: vercel.json headers on every document, console + stray-localhost watchers, optional signed-in user. */
async function fresh(width, height, who, base = BASE) {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  await ctx.route(`${base}/**`, async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), ...headersFor(new URL(route.request().url()).pathname) } });
  });
  if (who) {
    const u = USERS[who];
    await ctx.addInitScript(([u]) => {
      try { // also runs in frames (e.g. the PDF preview), where storage may be off-limits
        if (!localStorage.getItem("edunet.token")) {
          localStorage.setItem("edunet.token", `mock-token-${u.id}`);
          localStorage.setItem("edunet.user", JSON.stringify({ ...u, is_first_login: false }));
        }
      } catch { /* not the app frame */ }
    }, [u]);
  }
  const page = await ctx.newPage();
  page.on("pageerror", (e) => consoleProblems.push(`[${current}] pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" && /Failed to load resource/.test(t)) return;
    if (current.startsWith("D6") && /Failed to fetch dynamically imported module/.test(t)) return; // D6 removes the chunk on purpose
    if (m.type() === "error") consoleProblems.push(`[${current}] ${t.slice(0, 200)}`);
  });
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.hostname === "localhost" && u.port !== new URL(base).port) strayRequests.add(`${current}: ${r.url()}`);
  });
  return { ctx, page };
}

const notFound = (page) => page.getByRole("heading", { name: "Page not found" });

const DEEP = [
  ["/login", null, (p) => p.getByLabel("Email")],
  ["/admin", "admin", (p) => p.getByRole("heading", { level: 1, name: "Dashboard" })],
  ["/admin/batches/101", "admin", (p) => p.getByRole("heading", { name: "S4F-2026-001" })],
  ["/admin/reports", "admin", (p) => p.getByRole("heading", { level: 1, name: "Reports" })],
  ["/trainer/batches/101/attendance", "trainer", (p) => p.getByRole("heading", { level: 1 })],
  ["/trainer/batches/107/project", "trainer", (p) => p.getByTestId("participation-config")],
  ["/student", "student", (p) => p.getByTestId("certificate-item")],
  ["/student/batches/107/project", "student", (p) => p.getByTestId("participation-section")],
  [`/verify/${VALID_UID}`, null, (p) => p.getByTestId("verify-valid")],
  ["/verify/not-a-real-id", null, (p) => p.getByTestId("verify-not-found")],
  ["/some/unknown/path", null, (p) => notFound(p)],
  ["/admin/dashboard", "admin", (p) => notFound(p)],
];

async function run(width, height) {
  const sfx = ` @${width}`;

  for (const [path, who, marker] of DEEP) {
    await check(`D1 deep link + reload ${path}${who ? ` (${who})` : ""}${sfx}`, async () => {
      const { ctx, page } = await fresh(width, height, who);
      const res = await page.goto(`${BASE}${path}`);
      assert(res.status() === 200, `HTTP ${res.status()}`);
      const h = res.headers();
      assert(h["x-frame-options"] === "DENY" && h["x-content-type-options"] === "nosniff", "vercel headers missing");
      await vis(marker(page));
      const expect404 = path === "/some/unknown/path" || path === "/admin/dashboard";
      if (!expect404) assert((await notFound(page).count()) === 0, "404 shown");
      await page.reload();
      await vis(marker(page));
      assert(new URL(page.url()).pathname === path, `ended on ${page.url()}`);
      const sw = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert(sw[0] <= sw[1], `side scroll ${sw}`);
      await ctx.close();
      return expect404 ? "404 page (in-app) after load and reload" : "loads and reloads in a fresh context";
    });
  }

  // CHANGED (dev-proxy branch): sign-in now returns to the page that was opened (was: landed on /student — known gap).
  await check(`D2 logged-out deep link → /login → sign in returns to that page${sfx}`, async () => {
    const { ctx, page } = await fresh(width, height, null);
    await page.goto(`${BASE}/student/batches/107/project`);
    await page.waitForURL(/\/login$/);
    await page.getByLabel("Sign in as").selectOption({ label: "Student" });
    await page.getByLabel("Email").fill("student@edunet.org");
    await page.getByLabel("Password", { exact: true }).fill("Student@123");
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL(/\/student\/batches\/107\/project$/);
    await vis(page.getByTestId("participation-section"));
    await page.reload();
    await vis(page.getByTestId("participation-section"));
    await ctx.close();
    return "/student/batches/107/project → /login → sign in → /student/batches/107/project (reload keeps it)";
  });

  await check(`D3 certificate preview (blob iframe under X-Frame-Options: DENY) and download; QR/verify link uses the app origin${sfx}`, async () => {
    const { ctx, page } = await fresh(width, height, "student");
    await page.goto(`${BASE}/student`);
    await page.getByRole("button", { name: "Preview certificate for S4F-2025-009" }).click();
    const dlg = page.getByTestId("certificate-preview");
    await vis(dlg);
    if (width >= 640) {
      const frame = dlg.getByTestId("preview-frame");
      await vis(frame);
      const src = await frame.getAttribute("src");
      assert(src?.startsWith("blob:"), `iframe src ${src}`);
      await page.waitForTimeout(800);
      const ok = await frame.evaluate((f) => { try { return f.contentWindow !== null; } catch { return false; } });
      assert(ok, "iframe blocked");
    } else {
      await vis(dlg.getByTestId("preview-phone"));
    }
    await page.keyboard.press("Escape");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download certificate for S4F-2025-009" }).click()]);
    const name = dl.suggestedFilename();
    assert(name === `Edunet-Certificate-S4F-2025-009-${VALID_UID}.pdf`, name);
    const bytes = readFileSync(await dl.path());
    let text = bytes.toString("latin1");
    for (const m of text.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) { try { text += inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"); } catch { /* not deflated */ } }
    const hex = Buffer.from(`${BASE}/verify/${VALID_UID}`).toString("hex").toUpperCase();
    assert(text.includes(`${BASE}/verify/${VALID_UID}`) || text.toUpperCase().includes(hex), "verify URL with the app origin not found in the PDF");
    await ctx.close();
    return `${width >= 640 ? "iframe blob: loads" : "phone preview"}; ${name}; PDF links ${BASE}/verify/…`;
  });

  await check(`D4 CSV export downloads with the server's file name${sfx}`, async () => {
    const { ctx, page } = await fresh(width, height, "admin");
    await page.goto(`${BASE}/admin/reports`);
    await vis(page.getByRole("heading", { level: 1, name: "Reports" }));
    await page.waitForLoadState("networkidle");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Export CSV/ }).first().click()]);
    const name = dl.suggestedFilename();
    assert(/^edunet-report-\d{4}-\d{2}-\d{2}\.csv$/.test(name), name);
    const csv = readFileSync(await dl.path(), "utf8").replace(/^\uFEFF/, ""); // the export starts with a UTF-8 BOM (for Excel)
    assert(csv.startsWith("program,institution,total_programs"), csv.slice(0, 60));
    await ctx.close();
    return name;
  });

  await check(`D5 demo badge on app pages, hidden on /verify${sfx}`, async () => {
    const { ctx, page } = await fresh(width, height, "student");
    await page.goto(`${BASE}/student`);
    await vis(page.getByTestId("demo-badge"));
    assert((await page.getByTestId("demo-badge").innerText()) === "Demo mode — sample data", "badge text");
    // Demo fixes (Bug 8): the badge is now dismissible, so it takes clicks on its × (was: pointer-events none).
    assert((await page.getByTestId("demo-badge").getByRole("button", { name: "Hide the demo mode label" }).count()) === 1, "no × to hide the badge");
    await page.goto(`${BASE}/login`);
    await vis(page.getByLabel("Email").or(page.getByTestId("certificate-item")));
    await page.goto(`${BASE}/verify/${VALID_UID}`);
    await vis(page.getByTestId("verify-valid"));
    assert((await page.getByTestId("demo-badge").count()) === 0, "badge on /verify");
    await ctx.close();
    return "shown on /student with ×; hidden on /verify";
  });

  await check(`D6 a missing page chunk (after a new deploy) reloads once, then shows "A new version is available"${sfx}`, async () => {
    const { ctx, page } = await fresh(width, height, null, NOMOCK);
    await page.route(/\/assets\/PublicVerifyPage-[^/]+\.js$/, (r) => r.fulfill({ status: 404, body: "" }));
    let loads = 0;
    page.on("load", () => { loads += 1; });
    try {
    await page.goto(`${NOMOCK}/verify/${VALID_UID}`);
    await vis(page.getByTestId("route-error"), 15000);
    assert((await page.getByRole("heading", { name: "A new version is available" }).count()) === 1, "heading");
    await page.waitForTimeout(1500); // no further reloads
    assert(loads === 2, `${loads} page loads (expected 1 + one automatic reload)`);
    } finally { await ctx.close(); }
    return "1 automatic reload, then the update screen with Reload (no loop)";
  });
}

await check("U1 vercel.json parses, catch-all rewrite last, security + cache headers", async () => {
  assert(vercel.framework === "vite" && vercel.outputDirectory === "dist" && vercel.buildCommand === "npm run build" && vercel.installCommand === "npm ci", "build settings");
  const rw = vercel.rewrites;
  assert(rw.at(-1).source === "/(.*)" && rw.at(-1).destination === "/index.html", "catch-all rewrite");
  const all = headersFor("/anything");
  assert(all["X-Frame-Options"] === "DENY" && all["Referrer-Policy"] && all["Permissions-Policy"] && all["X-Content-Type-Options"], "security headers");
  assert(headersFor("/assets/x.js")["Cache-Control"].includes("immutable") && headersFor("/index.html")["Cache-Control"] === "no-cache", "cache headers");
  return `${rw.length} rewrite; ${vercel.headers.length} header rules`;
});

await check("U2 public/ files are served as files, not the app (mockServiceWorker.js, robots.txt)", async () => {
  for (const [p, re] of [["/mockServiceWorker.js", /PACKAGE_VERSION/], ["/robots.txt", /Disallow: \//]]) {
    const r = await fetch(`${BASE}${p}`);
    const t = await r.text();
    assert(r.ok && re.test(t) && !t.includes('<div id="root">'), `${p} shadowed`);
  }
  return "both served as real files";
});

await run(1280, 900);
await run(375, 812);

await check("C1 mocks off + no API URL → 'API URL not configured' (no blank page)", async () => {
  const { ctx, page } = await fresh(1280, 900, null, NOAPI);
  await page.goto(`${NOAPI}/login`);
  await vis(page.getByTestId("config-error"));
  assert((await page.getByRole("heading", { name: "API URL not configured" }).count()) === 1, "heading");
  await ctx.close();
  return "config error screen";
});

await browser.close();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed; console problems: ${consoleProblems.length}; stray localhost requests: ${strayRequests.size}`);
for (const p of consoleProblems) console.log("  " + p);
for (const p of strayRequests) console.log("  stray: " + p);
process.exit(passed === results.length && !consoleProblems.length && !strayRequests.size ? 0 : 1);
