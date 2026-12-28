// Read-only: loads /login and /verify/x-unknown-id from the local dev server (proxy mode) and records every /api call.
import { chromium } from "playwright";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
let ok = true;
for (const path of ["/login", "/verify/x-unknown-id", "/verify/some-random-id"]) {
  const page = await (await browser.newContext()).newPage();
  const calls = [], direct = [], consoleErr = [];
  page.on("request", (r) => { if (r.url().includes("onrender.com")) direct.push(r.url()); });
  page.on("response", (r) => { if (new URL(r.url()).pathname.startsWith("/api/")) calls.push(`${r.request().method()} ${r.url()} -> ${r.status()}`); });
  page.on("requestfailed", (r) => { if (r.url().includes("/api/")) calls.push(`${r.method()} ${r.url()} -> failed ${r.failure()?.errorText}`); });
  page.on("console", (m) => { if (m.type() === "error") consoleErr.push(m.text().slice(0, 200)); });
  await page.goto(`http://localhost:5173${path}`);
  if (path === "/login") await page.getByRole("button", { name: "Sign in" }).waitFor();
  else await page.locator("[data-testid^=verify-]:not([data-testid=verify-page])").first().waitFor({ timeout: 60000 });
  const text = (await page.locator("main, body").first().innerText()).replace(/\s+/g, " ").slice(0, 200);
  console.log(`\n== ${path}\napi calls: ${JSON.stringify(calls)}\ndirect calls to onrender.com: ${direct.length}\nconsole errors: ${JSON.stringify(consoleErr)}\nscreen: ${text}`);
  if (direct.length || (path !== "/login" && (!/No certificate found/.test(text) || !calls.some((c) => c.includes("localhost:5173/api/public/verify") && c.endsWith("404"))))) ok = false;
}
await browser.close();
console.log(ok ? "\nPROXY CHECK: PASS" : "\nPROXY CHECK: FAIL");
