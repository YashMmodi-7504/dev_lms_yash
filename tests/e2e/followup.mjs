// Follow-up checks: phone menu (A), Epic 1 gaps (B), Epic 2 follow-ups (C). Headed Chromium, mocks on.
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

async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => consoleProblems.push(`[${current}] pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" && /Failed to load resource/.test(t)) return;
    if (m.type() === "error" || (m.type() === "warning" && /Warning|React|Missing|aria|Dialog/i.test(t))) consoleProblems.push(`[${current}] ${m.type()}: ${t.slice(0, 300)}`);
  });
  return { ctx, page };
}
async function check(id, desc, fn) {
  current = id;
  try {
    const ev = await fn();
    results.push({ id, desc, ok: true, evidence: ev ?? "" });
    console.log(`PASS ${id} ${desc}${ev ? ` — ${ev}` : ""}`);
  } catch (e) {
    results.push({ id, desc, ok: false, evidence: String(e.message).split("\n")[0].slice(0, 300) });
    console.log(`FAIL ${id} ${desc} — ${String(e.message).split("\n").slice(0, 4).join(" | ")}`);
  }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const vis = async (loc, timeout = 5000) => { await loc.first().waitFor({ state: "visible", timeout }); };
const toast = (page, text) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const dialog = (page) => page.getByRole("dialog");
const shot = (page, name, fullPage = true) => page.screenshot({ path: `${SHOTS}${name}.png`, fullPage });
const go = async (page, path) => { await page.goto(`${BASE}${path}`); await page.waitForLoadState("networkidle"); };
const noSideScroll = async (page) => {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert(sw <= cw, `page scrolls sideways: ${sw} > ${cw}`);
};
async function fillLogin(page, role, email, password) {
  if (role) await page.getByLabel("Sign in as").selectOption({ label: role });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /^sign in$/i }).click();
}
async function loginAdmin(page) {
  await go(page, "/login");
  await fillLogin(page, "Super Admin", "admin@edunet.org", "Admin@123");
  await page.waitForURL(/\/admin$/);
}

for (const [W, H, tag] of [[1280, 800, "d"], [375, 812, "m"]]) {
  const sfx = `@${W}`;

  // ---------- ELAM-104 home page ----------
  {
    const { ctx, page } = await newPage(W, H);
    await check(`ELAM-104a${sfx}`, "Home page logged out: Login buttons, about link, sections, footer", async () => {
      await go(page, "/");
      assert(new URL(page.url()).pathname === "/", "should stay on /");
      const logins = page.getByRole("link", { name: "Login", exact: true });
      assert((await logins.count()) === 2, `expected 2 Login links, got ${await logins.count()}`);
      const about = page.getByRole("link", { name: /About Edunet Foundation/ });
      assert((await about.getAttribute("href")) === "https://edunetfoundation.org" && (await about.getAttribute("target")) === "_blank", "about link");
      await vis(page.getByRole("heading", { name: "What you can do here" }));
      assert((await page.locator("section").nth(1).locator("h3, [class*=font-semibold]").count()) >= 4, "4 feature cards");
      await vis(page.getByText(`© ${new Date().getFullYear()} Edunet Foundation`));
      await noSideScroll(page);
      await shot(page, `${tag}-home-logged-out`);
      await logins.first().click();
      await page.waitForURL(/\/login$/);
      return "2× Login → /login; about opens new tab; footer year";
    });

    await check(`ELAM-104b${sfx}`, "Login page Back says Home and goes to /", async () => {
      const back = page.getByRole("link", { name: "Home" });
      await vis(back);
      await back.click();
      await page.waitForURL((u) => u.pathname === "/");
      return "Back 'Home' → /";
    });

    // ---------- ELAM-100 login ----------
    await check(`ELAM-100a${sfx}`, "No role picked → 'Select your role' (linked with aria-describedby)", async () => {
      await go(page, "/login");
      const sel = page.getByLabel("Sign in as");
      assert((await sel.inputValue()) === "", "should start on the placeholder");
      assert((await sel.locator("option").first().innerText()).includes("Select your role"), "placeholder text");
      const opts = await sel.locator("option").allInnerTexts();
      await fillLogin(page, null, "admin@edunet.org", "Admin@123");
      await vis(page.getByText("Select your role", { exact: true }));
      assert((await sel.getAttribute("aria-describedby")) === "role-error", "aria-describedby not linked");
      await shot(page, `${tag}-login-no-role`);
      return `options: ${opts.join(" / ")}; error linked`;
    });

    await check(`ELAM-100b${sfx}`, "Wrong role → banner", async () => {
      await fillLogin(page, "Student", "admin@edunet.org", "Admin@123");
      await vis(page.getByText("Wrong role selected"));
      await vis(page.getByText("This account isn't registered as the role you picked", { exact: false }));
      assert(new URL(page.url()).pathname === "/login", "should stay on login");
      await shot(page, `${tag}-login-wrong-role`);
      return "banner shown, still on /login";
    });

    await check(`ELAM-100c${sfx}`, "Eye button toggles the password field", async () => {
      const pw = page.getByLabel("Password", { exact: true });
      const eye = page.getByRole("button", { name: "Show password" });
      assert((await pw.getAttribute("type")) === "password", "starts hidden");
      assert((await eye.getAttribute("aria-pressed")) === "false", "aria-pressed false");
      await eye.click();
      assert((await pw.getAttribute("type")) === "text", "now visible");
      const hide = page.getByRole("button", { name: "Hide password" });
      assert((await hide.getAttribute("aria-pressed")) === "true", "aria-pressed true");
      await hide.click();
      assert((await pw.getAttribute("type")) === "password", "hidden again");
      return "password → text → password; aria-pressed follows";
    });

    await check(`ELAM-100d${sfx}`, "Right role → admin home; home page then says Go to my dashboard", async () => {
      await fillLogin(page, "Super Admin", "admin@edunet.org", "Admin@123");
      await page.waitForURL(/\/admin$/);
      await go(page, "/");
      const dash = page.getByRole("link", { name: "Go to my dashboard" });
      assert((await dash.count()) === 2, "both buttons should say Go to my dashboard");
      assert((await page.getByRole("link", { name: "Login", exact: true }).count()) === 0, "no Login when signed in");
      await shot(page, `${tag}-home-logged-in`);
      await dash.nth(1).click();
      await page.waitForURL(/\/admin$/);
      return "→ /admin; home shows 2× 'Go to my dashboard' → /admin";
    });

    await check(`GEN-errors${sfx}`, "403 and 404 have Back and a dashboard button (logged in)", async () => {
      await go(page, "/admin/programs");
      await go(page, "/trainer");
      await page.waitForURL(/\/403$/);
      await vis(page.getByRole("button", { name: "Back" }));
      await vis(page.getByRole("link", { name: "Go to my dashboard" }));
      await noSideScroll(page);
      await shot(page, `${tag}-403`);
      // Opened directly (no in-app history), so Back falls back to the user's own dashboard.
      await page.getByRole("button", { name: "Back" }).click();
      await page.waitForURL(/\/admin$/);
      await go(page, "/no-such-page");
      await vis(page.getByText("Page not found"));
      await vis(page.getByRole("button", { name: "Back" }));
      await page.getByRole("link", { name: "Go to my dashboard" }).click();
      await page.waitForURL(/\/admin$/);
      return "403 Back (opened directly) → /admin; 404 → Go to my dashboard → /admin";
    });
    await ctx.close();
  }

  {
    const { ctx, page } = await newPage(W, H);
    await check(`GEN-errors-out${sfx}`, "404 logged out: button goes to the home page", async () => {
      await go(page, "/no-such-page");
      await vis(page.getByRole("button", { name: "Back" }));
      await page.getByRole("link", { name: "Go to the home page" }).click();
      await page.waitForURL((u) => u.pathname === "/");
      return "→ /";
    });

    // ---------- ELAM-101 first login + change password ----------
    await check(`ELAM-101${sfx}`, "Trainer first login → /change-password → toast → dashboard", async () => {
      await go(page, "/login");
      await fillLogin(page, "Trainer", "trainer@edunet.org", "Temp@123");
      await page.waitForURL(/\/change-password$/);
      // Wait for the whole password dialog (the third field) before counting, so a slow render isn't a failure.
      await page.getByRole("button", { name: "Save and continue" }).waitFor({ state: "visible", timeout: 10000 });
      await page.getByRole("button", { name: "Show password" }).nth(2).waitFor({ state: "visible", timeout: 10000 });
      assert((await page.getByRole("button", { name: "Show password" }).count()) === 3, "3 eye buttons");
      const np = page.getByLabel("New password", { exact: true });
      assert(((await np.getAttribute("aria-describedby")) ?? "").includes("new_password-hint"), "hint not linked");
      await page.getByLabel("Temporary password").fill("Temp@123");
      await np.fill("NewPass@2026");
      await page.getByLabel("Confirm new password").fill("NewPass@2026");
      await shot(page, `${tag}-change-password`, false);
      await page.getByRole("button", { name: "Save and continue" }).click();
      await vis(toast(page, "Password changed"));
      await page.waitForURL(/\/trainer$/);
      await shot(page, `${tag}-change-password-done`, false);
      return "3 eye buttons; hint linked; toast 'Password changed'; → /trainer";
    });
    await ctx.close();
  }

  // ---------- ELAM-102 forgot password (moved in from audit/forgot.mjs) ----------
  {
    const { ctx, page } = await newPage(W, H);
    await check(`ELAM-102a${sfx}`, "Forgot password link on login opens the form", async () => {
      await go(page, "/login");
      await page.getByRole("link", { name: /forgot/i }).click();
      await page.waitForURL(/\/forgot-password$/);
      await vis(page.getByLabel(/email/i));
      return "login → /forgot-password with an email field";
    });
    await check(`ELAM-102b${sfx}`, "Invalid email is refused in the form", async () => {
      await page.getByLabel(/email/i).first().fill("not-an-email");
      await page.getByRole("button", { name: /send|reset|continue|submit/i }).first().click();
      await vis(page.getByText(/valid email|enter a valid|email isn't valid/i), 4000);
      return "inline email error";
    });
    await check(`ELAM-102c${sfx}`, "Same confirmation for a known and an unknown email", async () => {
      const confirm = async (email) => {
        await go(page, "/forgot-password");
        await page.getByLabel(/email/i).first().fill(email);
        await page.getByRole("button", { name: /send|reset|continue|submit/i }).first().click();
        await page.waitForTimeout(1500);
        return (await page.locator("main, body").first().innerText()).replace(/\s+/g, " ");
      };
      const a = await confirm("student@edunet.org");
      const b = await confirm("nobody-here@example.com");
      assert(a === b, "confirmation differs between known and unknown email");
      assert(/check|sent|if an account/i.test(a), "no confirmation text");
      await noSideScroll(page);
      await shot(page, `${tag}-forgot-confirm`);
      return "identical confirmation; no sideways scroll";
    });
    await ctx.close();
  }

  // ---------- ELAM-103 reset ----------
  {
    const { ctx, page } = await newPage(W, H);
    await check(`ELAM-103a${sfx}`, "?token=expired → Link expired", async () => {
      await go(page, "/reset-password?token=expired");
      await page.getByLabel("New password", { exact: true }).fill("Reset@2026");
      await page.getByLabel("Confirm new password").fill("Reset@2026");
      await page.getByRole("button", { name: "Save password" }).click();
      await vis(page.getByText("Link expired"));
      await vis(page.getByText(/limited time/));
      await vis(page.getByRole("link", { name: "Request a new link" }));
      await shot(page, `${tag}-reset-expired`);
      return "Link expired + Request a new link";
    });
    await check(`ELAM-103b${sfx}`, "?token=bad → Invalid link", async () => {
      await go(page, "/reset-password?token=bad");
      await page.getByLabel("New password", { exact: true }).fill("Reset@2026");
      await page.getByLabel("Confirm new password").fill("Reset@2026");
      await page.getByRole("button", { name: "Save password" }).click();
      await vis(page.getByText("Invalid link"));
      await vis(page.getByText(/used already|copied wrongly/));
      await vis(page.getByRole("link", { name: "Request a new link" }));
      await shot(page, `${tag}-reset-invalid`);
      return "Invalid link + Request a new link";
    });
    await check(`ELAM-103c${sfx}`, "?token=demo → success → sign in with the new password", async () => {
      await go(page, "/reset-password?token=demo");
      assert((await page.getByRole("button", { name: "Show password" }).count()) === 2, "2 eye buttons");
      await page.getByLabel("New password", { exact: true }).fill("Reset@2026");
      await page.getByLabel("Confirm new password").fill("Reset@2026");
      await page.getByRole("button", { name: "Save password" }).click();
      await vis(page.getByText("Password updated"));
      await page.getByRole("link", { name: "Go to sign in" }).click();
      await page.waitForURL(/\/login$/);
      await fillLogin(page, "Student", "student@edunet.org", "Reset@2026");
      await page.waitForURL(/\/student$/);
      return "Password updated → signed in as student → /student";
    });
    await ctx.close();
  }

  // ---------- Part A phone menu ----------
  {
    const { ctx, page } = await newPage(W, H);
    await loginAdmin(page);
    if (W === 1280) {
      await check(`A-menu${sfx}`, "Menu button hidden at 1280; sidebar visible", async () => {
        assert(!(await page.getByRole("button", { name: "Open menu" }).isVisible()), "menu button visible on desktop");
        await vis(page.locator("aside").getByRole("link", { name: "Programs" }));
        await vis(page.getByRole("button", { name: "Log out" }).getByText("Log out"));
        return "hidden; sidebar shown; Log out has text";
      });
    } else {
      await check(`A-menu-open${sfx}`, "Menu opens a left sheet with every link; header fits", async () => {
        await noSideScroll(page);
        assert(!(await page.locator("aside").isVisible()), "sidebar should be hidden");
        await vis(page.getByRole("button", { name: "Back" }));
        assert(await page.getByRole("button", { name: "Back" }).isDisabled(), "Back disabled on dashboard");
        await vis(page.getByText("Asha Admin"));
        const logout = page.getByRole("button", { name: "Log out" });
        assert(!(await logout.getByText("Log out").isVisible()), "Log out should be icon-only at 375");
        await shot(page, "m-header", false);
        const btn = page.getByRole("button", { name: "Open menu" });
        assert((await btn.getAttribute("aria-expanded")) === "false", "aria-expanded false");
        await btn.click();
        const sheet = dialog(page);
        await vis(sheet);
        // While open, Radix hides the page behind the sheet from screen readers, so read the trigger by CSS.
        assert((await page.locator('button[aria-label="Open menu"]').getAttribute("aria-expanded")) === "true", "aria-expanded true");
        await page.waitForTimeout(350); // let the 200ms slide-in finish
        const box = await sheet.boundingBox();
        assert(box && box.x === 0 && box.height >= 800, `sheet should be left full-height: ${JSON.stringify(box)}`);
        const links = await sheet.getByRole("link").allInnerTexts();
        assert(links.length === 7, `expected 7 links, got ${links.length}`);
        await vis(sheet.getByRole("button", { name: "Close menu" }));
        await page.waitForTimeout(300);
        await shot(page, "m-menu-open", false);
        return `left sheet ${Math.round(box.width)}px; links: ${links.join(", ")}`;
      });
      await check(`A-menu-nav${sfx}`, "Every admin page reachable; picking a link closes the sheet", async () => {
        const reached = [];
        for (const name of ["Programs", "Institutions", "Courses", "Batches", "Users", "Reports", "Dashboard"]) {
          if (!(await dialog(page).isVisible())) await page.getByRole("button", { name: "Open menu" }).click();
          await dialog(page).getByRole("link", { name }).click();
          await dialog(page).waitFor({ state: "detached" });
          await page.waitForLoadState("networkidle");
          await noSideScroll(page);
          reached.push(new URL(page.url()).pathname);
        }
        assert(reached.join() === "/admin/programs,/admin/institutions,/admin/courses,/admin/batches,/admin/users,/admin/reports,/admin", reached.join());
        return reached.join(" ");
      });
      await check(`A-menu-close${sfx}`, "Escape, the close button, tapping outside and a route change all close it", async () => {
        const open = async () => { await page.getByRole("button", { name: "Open menu" }).click(); await vis(dialog(page)); };
        await open();
        await page.keyboard.press("Escape");
        await dialog(page).waitFor({ state: "detached" });
        assert((await page.getByRole("button", { name: "Open menu" }).getAttribute("aria-expanded")) === "false", "aria-expanded after Escape");
        await open();
        await dialog(page).getByRole("button", { name: "Close menu" }).click();
        await dialog(page).waitFor({ state: "detached" });
        await open();
        await page.mouse.click(360, 400);
        await dialog(page).waitFor({ state: "detached" });
        await open();
        await page.evaluate(() => window.history.pushState({ idx: 99 }, "", "/admin/courses"));
        await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
        await dialog(page).waitFor({ state: "detached" });
        return "Escape / Close / outside tap / route change";
      });
    }
    await ctx.close();
  }

  // ---------- Part C ----------
  {
    const { ctx, page } = await newPage(W, H);
    await loginAdmin(page);
    await check(`C-inst-edit${sfx}`, "Archived institution: Edit disabled with a reason", async () => {
      await go(page, "/admin/institutions");
      const edit = page.getByRole("button", { name: /^Edit Government Polytechnic, Pune \(Reactivate this institution to edit it\)$/ });
      await vis(edit);
      assert((await edit.getAttribute("aria-disabled")) === "true", "not aria-disabled");
      assert((await edit.getAttribute("title")) === "Reactivate this institution to edit it", "no tooltip reason");
      await edit.click({ force: true });
      await page.waitForTimeout(400);
      assert((await dialog(page).count()) === 0, "a dialog opened");
      return "aria-disabled + title reason; click does nothing";
    });
    // Restored with FDP-2026-001 (active, so editable), which has the same retired picks as FDP-2024-001.
    await check(`C-batch-edit${sfx}`, "Editing a batch keeps no-longer-valid picks, marked", async () => {
      await go(page, "/admin/batches/111");
      await page.getByRole("button", { name: "Edit" }).click();
      const d = dialog(page);
      await vis(d.getByLabel("Program", { exact: true }));
      const picked = async (label) => d.getByLabel(label, { exact: true }).locator("option:checked").innerText();
      const p = await picked("Program"), i = await picked("Institution"), c = await picked("Course"), t = await picked("Trainer");
      assert(p.includes("(archived)") && i.includes("(archived)") && c.includes("(unpublished)") && t.includes("(inactive)"), `${p} | ${i} | ${c} | ${t}`);
      const otherArchived = await d.getByLabel("Institution", { exact: true }).locator("option").filter({ hasText: "(archived)" }).count();
      assert(otherArchived === 1, "only the current archived institution should be listed");
      await page.screenshot({ path: `${SHOTS}${tag}-batch-edit-stale.png` });
      await d.getByLabel("End date").fill("2027-03-31");
      await d.getByRole("button", { name: "Save changes" }).click();
      await d.waitFor({ state: "detached" });
      await vis(page.getByText("31 Mar 2027"));
      return `${p} | ${i} | ${c} | ${t}; saved`;
    });
    // Demo fixes: FDP-2024-001 (the seed batch with stale picks) is closed, so Edit is disabled and Delete hidden.
    await check(`C-batch-closed${sfx}`, "A closed batch can't be edited", async () => {
      await go(page, "/admin/batches/105");
      const edit = page.getByTestId("edit-batch");
      await vis(edit);
      assert(await edit.isDisabled(), "Edit enabled on a closed batch");
      await vis(page.getByTestId("batch-locked-reason"));
      assert((await page.getByTestId("delete-batch").count()) === 0, "Delete offered");
      return (await page.getByTestId("batch-locked-reason").innerText()).replace(/\s+/g, " ");
    });
    await check(`C-linked${sfx}`, "Delete shows the server's message about linked records", async () => {
      await go(page, "/admin/programs");
      await page.getByRole("button", { name: "Delete Digital Literacy Drive 2025" }).click();
      await page.getByRole("button", { name: "Delete program" }).click();
      await vis(dialog(page).getByRole("alert"));
      const txt = (await dialog(page).getByRole("alert").innerText()).replace(/\s+/g, " ");
      assert(/2 linked announcements and 1 pending admin request/.test(txt), txt);
      await page.screenshot({ path: `${SHOTS}${tag}-program-linked-records.png` });
      await dialog(page).getByRole("button", { name: "Close" }).first().click();
      return txt.slice(0, 140);
    });
    await check(`C-messaging${sfx}`, "New program sends trainer_messaging_enabled: true", async () => {
      let body = null;
      page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/api/programs")) body = r.postDataJSON(); });
      await page.getByRole("button", { name: "New program" }).click();
      await page.getByLabel("Program name").fill("Messaging Default Check");
      await page.getByLabel("Sponsor").fill("Edunet");
      await dialog(page).getByRole("group", { name: "Years of study" }).getByText("Year 1").click();
      await dialog(page).getByRole("group", { name: "Branches" }).getByText("Civil").click();
      await page.getByLabel("Certificate template").selectOption({ index: 1 });
      await page.getByRole("button", { name: "Create program" }).click();
      await vis(toast(page, 'Program "Messaging Default Check" created'));
      assert(body && body.trainer_messaging_enabled === true, `body: ${JSON.stringify(body)}`);
      return "POST body trainer_messaging_enabled=true";
    });
    await ctx.close();
  }
}

await browser.close();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
console.log(consoleProblems.length ? `Console problems:\n${consoleProblems.join("\n")}` : "Console: no JS or React errors/warnings");
writeFileSync(new URL("./output/followup-results.json", import.meta.url), JSON.stringify({ results, consoleProblems }, null, 2));
