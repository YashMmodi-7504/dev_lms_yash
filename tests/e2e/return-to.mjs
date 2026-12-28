// Mock mode only. After sign-in the app returns to the page the user had opened, refuses external targets,
// and sends a role that can't open the page to its own dashboard.
import "./mock-guard.mjs";
import { chromium } from "playwright";
const BASE = "http://localhost:5173";
const ADMIN = ["admin@edunet.org", "Admin@123", "Super Admin"];
const STUDENT = ["student@edunet.org", "Student@123", "Student"];
const TRAINER = ["trainer@edunet.org", "Temp@123", "Trainer"]; // first login → forced password change
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
const results = [];
const problems = [];

async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => problems.push(String(e).slice(0, 200)));
  page.on("framenavigated", (f) => { if (f === page.mainFrame() && !f.url().startsWith(BASE) && f.url() !== "about:blank") problems.push(`left the site: ${f.url()}`); });
  return { ctx, page };
}
async function signIn(page, [email, password, role]) {
  await page.getByLabel("Sign in as").selectOption({ label: role });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
const pathOf = (page) => { const u = new URL(page.url()); return `${u.pathname}${u.search}`; };
async function check(name, open, who, expected, { url } = {}) {
  const { ctx, page } = await fresh();
  try {
    await page.goto(`${BASE}${open}`);
    await page.waitForURL((u) => u.pathname === "/login");
    await signIn(page, who);
    await page.waitForURL((u) => `${u.pathname}${u.search}` === expected, { timeout: 15000 });
    await page.waitForLoadState("networkidle");
    const at = pathOf(page);
    if (at !== expected) throw new Error(`ended at ${at}`);
    if (url && !page.url().startsWith(BASE)) throw new Error(`left the site: ${page.url()}`);
    results.push({ ok: true, name, detail: `${open} → sign in as ${who[2]} → ${at}` });
  } catch (e) {
    results.push({ ok: false, name, detail: `${open} → ${pathOf(page)} (expected ${expected}): ${String(e.message).split("\n")[0]}` });
  } finally { await ctx.close(); }
}

await check("logged-out deep link returns to that page", "/admin/reports", ADMIN, "/admin/reports");
await check("deep link keeps its query string", "/admin/users?mode=all&role=TRAINER", ADMIN, "/admin/users?mode=all&role=TRAINER");
await check("detail page deep link", "/admin/batches/101", ADMIN, "/admin/batches/101");
await check("student deep link", "/student/tests", STUDENT, "/student/tests");
await check("role can't open the page → own dashboard (not 403)", "/admin/reports", STUDENT, "/student");
await check("?next= internal page is honoured", "/login?next=%2Fadmin%2Fprograms", ADMIN, "/admin/programs");
await check("?next= full URL refused", "/login?next=https%3A%2F%2Fevil.example.com%2Fadmin", ADMIN, "/admin", { url: true });
await check("?next= protocol-relative //host refused", "/login?next=%2F%2Fevil.example.com", ADMIN, "/admin", { url: true });
await check("?next= /\\host refused", "/login?next=%2F%5Cevil.example.com", ADMIN, "/admin", { url: true });
await check("?next= javascript: refused", "/login?next=javascript%3Aalert(1)", ADMIN, "/admin", { url: true });
await check("?next= with a tab trick refused", "/login?next=%2F%09%2Fevil.example.com", ADMIN, "/admin", { url: true });
await check("?next= other role's area → own dashboard", "/login?next=%2Fadmin%2Freports", STUDENT, "/student");
await check("first login: forced password change comes first", "/trainer/tests", TRAINER, "/change-password");

// Already signed in: opening /login?next=… goes straight to the (allowed) page.
{
  const { ctx, page } = await fresh();
  const name = "signed in + /login?next= → that page";
  try {
    await page.goto(`${BASE}/login`);
    await signIn(page, ADMIN);
    await page.waitForURL((u) => u.pathname === "/admin");
    await page.goto(`${BASE}/login?next=%2Fadmin%2Fcourses`);
    await page.waitForURL((u) => u.pathname === "/admin/courses", { timeout: 15000 });
    await page.goto(`${BASE}/login?next=%2F%2Fevil.example.com`);
    await page.waitForURL((u) => u.pathname === "/admin", { timeout: 15000 });
    results.push({ ok: true, name, detail: "/login?next=/admin/courses → /admin/courses; /login?next=//evil.example.com → /admin" });
  } catch (e) {
    results.push({ ok: false, name, detail: `${pathOf(page)}: ${String(e.message).split("\n")[0]}` });
  } finally { await ctx.close(); }
}

await browser.close();
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name} — ${r.detail}`);
const ok = results.filter((r) => r.ok).length;
console.log(`\nconsole/page problems: ${problems.length ? problems.join(" | ") : "none"}`);
console.log(`return-to: ${ok}/${results.length} passed`);
process.exit(ok === results.length && !problems.length ? 0 : 1);
