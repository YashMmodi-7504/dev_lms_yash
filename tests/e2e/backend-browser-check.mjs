// Read-only: loads /login and /verify/some-random-id from the local dev server (real backend mode) and records API calls.
import { chromium } from "playwright";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
for (const path of ["/login", "/verify/some-random-id"]) {
  const page = await (await browser.newContext()).newPage();
  const calls = [];
  const consoleErr = [];
  page.on("request", (r) => { if (r.url().includes("onrender.com")) calls.push({ m: r.method(), u: r.url().replace(/^https:\/\/[^/]+/, ""), s: "pending" }); });
  page.on("response", (r) => { const c = calls.find((x) => r.url().endsWith(x.u) && x.s === "pending"); if (c) c.s = r.status(); });
  page.on("requestfailed", (r) => { const c = calls.find((x) => r.url().endsWith(x.u) && x.s === "pending"); if (c) c.s = `failed: ${r.failure()?.errorText}`; });
  page.on("console", (m) => { if (m.type() === "error") consoleErr.push(m.text().slice(0, 220)); });
  await page.goto(`http://localhost:5173${path}`);
  await page.waitForTimeout(path === "/login" ? 4000 : 20000);
  const text = (await page.locator("main, body").first().innerText()).replace(/\s+/g, " ").slice(0, 220);
  console.log(`\n== ${path}\ncalls: ${JSON.stringify(calls)}\nconsole errors: ${JSON.stringify(consoleErr)}\nscreen: ${text}`);
}
await browser.close();
