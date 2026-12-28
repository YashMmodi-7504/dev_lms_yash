// ELAM-137 (Student CSV import) and ELAM-139 (User directory) — headed Chromium at 1280 and 375 px, MSW on.
// Note: MSW state lives in the page, so page.goto() resets it. Checks that depend on earlier changes use
// in-app navigation (spaGo / sidebar links) instead of goto.
import "./mock-guard.mjs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";

const BASE = "http://localhost:5173";
const API = "http://localhost:4000/api";
const SHOTS = fileURLToPath(new URL("./output/screens/", import.meta.url));
const results = [];
const consoleProblems = [];
let current = "";

const browser = await chromium.launch({ headless: !!process.env.HEADLESS, slowMo: 20, executablePath: process.env.CHROMIUM_PATH || undefined });

function watchConsole(page, ignore = []) {
  page.on("pageerror", (e) => consoleProblems.push(`[${current}] pageerror: ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" && /Failed to load resource/.test(t)) return;
    if (ignore.some((r) => r.test(t))) return;
    if (m.type() === "error" || (m.type() === "warning" && /Warning|React|Missing|aria|Dialog/i.test(t))) consoleProblems.push(`[${current}] ${m.type()}: ${t.slice(0, 300)}`);
  });
}
async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  const page = await ctx.newPage();
  watchConsole(page);
  return { ctx, page };
}
const ROLE_OF = { "admin@edunet.org": "Super Admin", "trainer@edunet.org": "Trainer", "student@edunet.org": "Student" };
async function login(page, email = "admin@edunet.org", password = "Admin@123", { goto = true } = {}) {
  if (goto) await page.goto(`${BASE}/login`);
  await page.getByLabel("Sign in as").selectOption({ label: ROLE_OF[email] });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
}
async function check(id, desc, fn) {
  current = id;
  try {
    const evidence = await fn();
    results.push({ id, desc, ok: true, evidence: evidence ?? "" });
    console.log(`PASS ${id} — ${evidence ?? ""}`);
  } catch (e) {
    results.push({ id, desc, ok: false, evidence: String(e.message).split("\n")[0].slice(0, 300) });
    console.log(`FAIL ${id} — ${String(e.message).split("\n").slice(0, 4).join(" | ")}`);
  }
}
const vis = async (loc, timeout = 6000) => { await loc.first().waitFor({ state: "visible", timeout }); };
const gone = async (loc, timeout = 6000) => { await loc.first().waitFor({ state: "hidden", timeout }); };
const toast = (page, text) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const dialog = (page) => page.getByRole("dialog");
const rowOf = (page, text) => page.getByRole("row").filter({ hasText: text });
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const isMobile = (page) => page.viewportSize().width < 768;
const spaGo = async (page, path) => {
  await page.evaluate((p) => { history.pushState({}, "", p); window.dispatchEvent(new PopStateEvent("popstate")); }, path);
  await page.waitForLoadState("networkidle");
};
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
function track(page, method, re) {
  const seen = [];
  const fn = (r) => { if (r.method() === method && re.test(new URL(r.url()).pathname)) seen.push(r); };
  page.on("request", fn);
  return { get count() { return seen.length; }, get list() { return seen; }, stop: () => page.off("request", fn) };
}
const noSideScroll = async (page) => {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert(sw <= iw, `page scrolls sideways: ${sw} > ${iw}`);
};
const csvFile = (name, lines, mimeType = "text/csv") => ({ name, mimeType, buffer: Buffer.from(lines.join("\n") + "\n") });
const HEADER = "full_name,email,phone,year,branch,gender";
const fileInput = (page) => page.locator('input[type="file"][aria-label="CSV file"]');
const studentCount = (page) => page.locator("dt", { hasText: /^Enrolled$/ }).locator("xpath=following-sibling::dd").innerText();
const stat = (page, label) => page.getByTestId(`stat-${label}`).locator("p").nth(1).innerText();
const results$ = (page) => page.getByTestId("import-results");
const reqError = (page) => page.getByTestId("import-request-error");
const uploadBtn = (page) => page.getByRole("button", { name: "Upload", exact: true });
async function chooseAndUpload(page, file) {
  await fileInput(page).setInputFiles(file);
  await vis(page.getByTestId("csv-file-name"));
  await uploadBtn(page).click();
}
async function readDownload(page, click) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }), click()]);
  return { name: dl.suggestedFilename(), text: readFileSync(await dl.path(), "utf8") };
}

const VALID = [HEADER,
  "Ananya Test,ananya.test@example.com,9123500001,2,Computer Science,Female",
  "Bilal Test,bilal.test@example.com,9123500002,3,Mechanical,Male",
  "Chitra Test,chitra.test@example.com,9123500003,4,Civil,Other"];
const MIXED = [HEADER,
  "Test Valid One,valid.one@example.com,9123400001,2,Computer Science,Female",
  ",missing.name@example.com,9123400002,3,Civil,Male",
  "Bad Phone,bad.phone@example.com,12345,3,Civil,Male",
  "Dup In File,valid.one@example.com,9123400005,2,Civil,Male",
  "Priya Again,student@edunet.org,9123400006,3,Civil,Female",
  "Neha Again,neha.kapoor@edunet.org,9123400007,3,Civil,Female",
  "Young One,young.one@example.com,9123400008,1,Civil,Male",
  "Odd Branch,odd.branch@example.com,9123400009,2,Fashion Design,Male",
  "Mail Fail,mail.fail@example.com,9123400010,4,Mechanical,Other"];

// =================================================================================================
async function importSuite(width, height) {
  const sfx = ` @${width}`;
  const tag = width < 768 ? "m" : "d";
  const shot = (page, name) => page.screenshot({ path: `${SHOTS}${tag}-ui-${name}.png`, fullPage: true });
  const { ctx, page } = await newPage(width, height);
  await login(page);
  await page.waitForURL(/\/admin$/);
  await page.goto(`${BASE}/admin/batches/104`);
  await vis(page.getByRole("heading", { name: "Import students" }));

  await check(`ELAM-148: uploader card tied to the batch${sfx}`, "S4F-2026-002", async () => {
    const card = page.locator("div").filter({ has: page.getByRole("heading", { name: "Import students" }) }).last();
    const t = await page.getByText("Add students to batch").innerText();
    assert(/S4F-2026-002/.test(t), "batch code missing");
    await vis(page.getByText("Drag a CSV file here, or"));
    await vis(page.getByRole("button", { name: "Choose file" }));
    await vis(page.getByText(HEADER));
    await vis(page.getByText(/one student per row/i));
    await vis(page.getByText(/email with a temporary password/));
    assert(await uploadBtn(page).isDisabled(), "Upload should be disabled with no file");
    void card;
    const dl = await readDownload(page, () => page.getByRole("button", { name: "Download template" }).click());
    assert(dl.name === "student-import-template.csv", dl.name);
    assert(dl.text.split(/\r?\n/)[0] === HEADER, "template header");
    await noSideScroll(page);
    await shot(page, "uploader-empty");
    return `batch code shown; drop zone + Choose file + columns + email note; template '${dl.name}' header ok; Upload disabled`;
  });

  await check(`ELAM-149: choose, remove and replace a file${sfx}`, "name, size, date", async () => {
    await fileInput(page).setInputFiles(csvFile("first.csv", VALID));
    await vis(page.getByTestId("csv-file-name"));
    const box = await page.getByTestId("csv-drop-zone").innerText();
    assert(/first\.csv/.test(box) && /\d+(\.\d)? (B|KB)/.test(box) && /Last changed \d{1,2} \w{3} \d{4}/.test(box), `details: ${box}`);
    await page.getByRole("button", { name: "Remove" }).click();
    await vis(page.getByText("Drag a CSV file here, or"));
    await fileInput(page).setInputFiles(csvFile("first.csv", VALID));
    await vis(page.getByRole("button", { name: "Replace" }));
    await fileInput(page).setInputFiles(csvFile("second.csv", VALID)); // what Replace's file picker sets
    await vis(page.getByText("second.csv"));
    assert((await page.getByText("first.csv").count()) === 0, "old file still shown");
    // drag and drop
    await page.evaluate(({ text }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], "dropped.csv", { type: "text/csv" }));
      const z = document.querySelector('[data-testid="csv-drop-zone"]');
      z.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      z.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
    }, { text: VALID.join("\n") });
    await vis(page.getByText("dropped.csv"));
    return "name + size + last-changed shown; Remove → empty drop zone; Replace → second.csv; drop → dropped.csv";
  });

  await check(`ELAM-149: .xlsx rejected${sfx}`, "wrong type", async () => {
    await fileInput(page).setInputFiles({ name: "students.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from("PK..") });
    await vis(page.getByText(/"students\.xlsx" isn't a CSV file/));
    assert((await page.getByTestId("csv-file-name").count()) === 0, "file kept");
    assert(await uploadBtn(page).isDisabled(), "Upload enabled");
    return "'\"students.xlsx\" isn't a CSV file…'; no file kept; Upload disabled";
  });

  await check(`ELAM-149: file over 5 MB rejected${sfx}`, "6 MB", async () => {
    await fileInput(page).setInputFiles({ name: "big.csv", mimeType: "text/csv", buffer: Buffer.alloc(6 * 1024 * 1024, 65) });
    await vis(page.getByText(/"big\.csv" is 6\.0 MB\. Files can be up to 5 MB/));
    assert((await page.getByTestId("csv-file-name").count()) === 0, "file kept");
    return "'\"big.csv\" is 6.0 MB. Files can be up to 5 MB.'; not kept";
  });

  await check(`ELAM-150/152: valid file fully imported, one multipart POST with auth${sfx}`, "3 rows", async () => {
    assert((await studentCount(page)).trim() === "0", "start count");
    await fileInput(page).setInputFiles(csvFile("valid.csv", VALID));
    const posts = track(page, "POST", /\/api\/batches\/104\/import-students$/);
    await uploadBtn(page).dblclick();
    await vis(page.getByText("Uploading and checking…"), 3000);
    assert(await uploadBtn(page).count() === 0 || await page.getByRole("button", { name: /Uploading/ }).isDisabled(), "button not disabled while uploading");
    await vis(results$(page), 8000);
    posts.stop();
    assert(posts.count === 1, `${posts.count} POSTs`);
    const r = posts.list[0];
    const h = await r.allHeaders();
    assert(h.authorization === "Bearer mock-token-1", "no auth header");
    assert(/multipart\/form-data/.test(h["content-type"]), `content-type ${h["content-type"]}`);
    const body = r.postDataBuffer()?.toString() ?? "";
    assert(!body || /name="file"; filename="valid.csv"/.test(body), "no file field");
    await vis(page.getByText("All students were imported"));
    const s = [await stat(page, "total-processed"), await stat(page, "imported"), await stat(page, "rejected"), await stat(page, "duplicates")];
    assert(s.join() === "3,3,0,0", `stats ${s}`);
    assert((await page.getByTestId("import-row").count()) === 0, "table shown with no errors");
    assert((await page.getByRole("button", { name: "Download rejected and duplicate rows" }).count()) === 0, "error download shown");
    await page.waitForFunction(() => [...document.querySelectorAll("dt")].find((d) => d.textContent === "Enrolled")?.nextElementSibling?.textContent === "3", null, { timeout: 5000 });
    assert((await page.getByTestId("csv-file-name").count()) === 0, "file still selected after success");
    await noSideScroll(page);
    await shot(page, "import-all-ok");
    return "dblclick → 1 POST, multipart field 'file', Bearer token; success alert; 3/3/0/0; no table, no error download; Students 0 → 3";
  });

  await check(`ELAM-149: Upload is disabled with no file after success; a new file clears the old results${sfx}`, "", async () => {
    assert(await uploadBtn(page).isDisabled(), "Upload enabled");
    await fileInput(page).setInputFiles(csvFile("next.csv", VALID));
    await gone(results$(page));
    return "results cleared as soon as next.csv was chosen";
  });

  await check(`ELAM-153: error CSV from the server's error_csv_url (raw blob, with auth)${sfx}`, "mixed-with-url.csv", async () => {
    const gets = track(page, "GET", /\/import-errors\//);
    await chooseAndUpload(page, csvFile("mixed-with-url.csv", [HEADER,
      "Ananya Test,ananya.test@example.com,9123500001,2,Computer Science,Female",
      "No Phone,no.phone@example.com,,2,Civil,Male",
      "Dev New,dev.new@example.com,9123500009,3,Civil,Male"]));
    await vis(results$(page), 8000);
    await vis(page.getByText("Some students were imported"));
    const dl = await readDownload(page, () => page.getByRole("button", { name: "Download rejected and duplicate rows" }).click());
    gets.stop();
    assert(gets.count === 1, `${gets.count} GETs to error_csv_url`);
    assert((await gets.list[0].allHeaders()).authorization === "Bearer mock-token-1", "no auth on error file");
    assert(/^S4F-2026-002-import-errors-\d{8}-\d{4}\.csv$/.test(dl.name), dl.name);
    const lines = dl.text.trim().split(/\r?\n/);
    assert(lines[0] === "row,email,full_name,reason" && lines.length === 3 && /Phone is missing/.test(dl.text) && /already in this batch/.test(dl.text), dl.text);
    assert(!/success|"data"/.test(dl.text), "envelope leaked into the CSV");
    return `GET error_csv_url with Bearer token; saved '${dl.name}'; 2 data rows, raw CSV (no envelope)`;
  });

  await check(`ELAM-153: download failure shows a toast and the screen keeps working${sfx}`, "broken-url.csv", async () => {
    await chooseAndUpload(page, csvFile("broken-url.csv", [HEADER, "No Phone,no.phone2@example.com,,2,Civil,Male"]));
    await vis(page.getByText("No students were imported"), 8000);
    await page.getByRole("button", { name: "Download rejected and duplicate rows" }).click();
    await vis(toast(page, "Couldn't download the error file"));
    await vis(results$(page));
    assert(await page.getByRole("button", { name: "Choose file" }).isEnabled(), "uploader stuck");
    return "404 on error_csv_url → toast; results stay; uploader still usable";
  });

  await check(`ELAM-154: empty file is a request error, not row results${sfx}`, "header only", async () => {
    await chooseAndUpload(page, csvFile("empty.csv", [HEADER]));
    await vis(reqError(page), 8000);
    assert(/The file has no students/.test(await reqError(page).innerText()), await reqError(page).innerText());
    assert((await results$(page).count()) === 0, "results shown");
    await vis(reqError(page).getByRole("button", { name: "Retry" }));
    assert(!/CSV_EMPTY/.test(await page.locator("main").innerText()), "raw code shown");
    await fileInput(page).setInputFiles({ name: "zero.csv", mimeType: "text/csv", buffer: Buffer.alloc(0) });
    await gone(reqError(page));
    await uploadBtn(page).click();
    await vis(reqError(page), 8000);
    assert(/The file has no students/.test(await reqError(page).innerText()), "0-byte file");
    return "header-only and 0-byte files → 'The file has no students' box with Retry; no results; choosing a file cleared the old error";
  });

  await check(`ELAM-154: missing columns is a request error${sfx}`, "no phone/gender columns", async () => {
    await chooseAndUpload(page, csvFile("cols.csv", ["full_name,email,year,branch", "A,a@example.com,2,Civil"]));
    await vis(reqError(page), 8000);
    const t = await reqError(page).innerText();
    assert(/missing required columns/.test(t) && /phone, gender/.test(t), t);
    assert((await results$(page).count()) === 0, "results shown");
    return `'${t.split("\n").slice(0, 2).join(" — ")}'`;
  });

  await check(`ELAM-154: a 500 shows Retry, and Retry sends the same file again${sfx}`, "server-error.csv", async () => {
    await chooseAndUpload(page, csvFile("server-error.csv", VALID));
    await vis(reqError(page), 8000);
    assert(/The server had a problem/.test(await reqError(page).innerText()), "500 title");
    const posts = track(page, "POST", /import-students$/);
    await reqError(page).getByRole("button", { name: "Retry" }).click();
    await vis(page.getByText("Uploading and checking…"), 3000);
    await vis(reqError(page), 8000);
    posts.stop();
    const rb = posts.list[0]?.postDataBuffer()?.toString() ?? "";
    assert(posts.count === 1 && (!rb || /filename="server-error.csv"/.test(rb)), `retry requests: ${posts.count}`);
    await vis(page.getByText("server-error.csv"));
    await shot(page, "import-500");
    return "'The server had a problem' + Retry; Retry → 1 more POST with the same file; batch context kept (retry that succeeds is checked in the forced-state run)";
  });

  await check(`ELAM-154: unexpected response shape is handled${sfx}`, "weird.csv", async () => {
    await chooseAndUpload(page, csvFile("weird.csv", VALID));
    await vis(reqError(page), 8000);
    assert(/couldn't read the server's reply/.test(await reqError(page).innerText()), await reqError(page).innerText());
    assert((await results$(page).count()) === 0, "results shown");
    return "'We couldn't read the server's reply' box with Retry; no results";
  });

  await check(`ELAM-151: older 'errors' shape accepted; Duplicates card only when sent${sfx}`, "legacy-mixed.csv", async () => {
    await chooseAndUpload(page, csvFile("legacy-mixed.csv", [HEADER, "No Phone,np3@example.com,,2,Civil,Male", "Ok Legacy,ok.legacy@example.com,9123500077,2,Civil,Female"]));
    await vis(results$(page), 8000);
    assert((await page.getByTestId("stat-duplicates").count()) === 0, "Duplicates card shown");
    await vis(page.getByText("The server listed only the rows that weren't imported."));
    assert((await page.getByTestId("import-row").count()) === 1, "rows");
    return "no Duplicates card; 1 rejected row from `errors`; note shown";
  });

  await check(`ELAM-148: closed batch disables the uploader${sfx}`, "AICTE-2025-004", async () => {
    await spaGo(page, "/admin/batches/102");
    await vis(page.getByRole("heading", { level: 1, name: "AICTE-2025-004" }));
    await vis(page.getByText("Students can't be added to a closed batch."));
    assert(await page.getByRole("button", { name: "Choose file" }).isDisabled(), "Choose enabled");
    assert(await uploadBtn(page).isDisabled(), "Upload enabled");
    assert(await fileInput(page).isDisabled(), "input enabled");
    return "note shown; Choose file, Upload and the file input disabled";
  });

  await check(`ELAM-151/152: mixed file — counts, badges, reasons, filters; count updates${sfx}`, "S4F-2026-001", async () => {
    await spaGo(page, "/admin/batches/101");
    await vis(page.getByRole("heading", { level: 1, name: "S4F-2026-001" }));
    await vis(page.getByText("Add students to batch S4F-2026-001"));
    assert((await studentCount(page)).trim() === "42", "start count");
    await chooseAndUpload(page, csvFile("mixed.csv", MIXED));
    await vis(results$(page), 8000);
    const s = [await stat(page, "total-processed"), await stat(page, "imported"), await stat(page, "rejected"), await stat(page, "duplicates")];
    assert(s.join() === "9,2,4,3", `stats ${s}`);
    await vis(page.getByText("Some students were imported"));
    const rows = page.getByTestId("import-row");
    assert((await rows.count()) === 9, `rows ${await rows.count()}`);
    const expect = [
      ["Test Valid One", "Imported", ""], ["missing.name", "Rejected", "Full name is missing"], ["Bad Phone", "Rejected", "Phone must be a 10-digit"],
      ["Dup In File", "Duplicate", "Same email as row 2 in this file"], ["Priya Again", "Duplicate", "Email is already in this batch"],
      ["Neha Again", "Duplicate", "Email already belongs to another LMS user"], ["Young One", "Rejected", "Year 1 isn't eligible for this program"],
      ["Odd Branch", "Rejected", "\"Fashion Design\" isn't a recognised branch"], ["Mail Fail", "Imported", ""],
    ];
    for (const [who, badge, reason] of expect) {
      const t = await rows.filter({ hasText: who }).innerText();
      assert(t.includes(badge) && t.includes(reason), `${who}: ${t}`);
    }
    await page.getByRole("radio", { name: "Not imported" }).click();
    assert((await rows.count()) === 7, "Not imported tab");
    await page.getByRole("radio", { name: "Imported", exact: true }).click();
    assert((await rows.count()) === 2, "Imported tab");
    await page.getByRole("radio", { name: "All", exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("dt")].find((d) => d.textContent === "Enrolled")?.nextElementSibling?.textContent === "44", null, { timeout: 5000 });
    await noSideScroll(page);
    await shot(page, "import-mixed");
    return "9 / 2 / 4 / 3; warning status; every row's badge and reason right; Not imported tab 7, Imported tab 2; Students 42 → 44";
  });

  await check(`ELAM-153: browser-built error CSV only for rejected rows${sfx}`, "mixed.csv (no error_csv_url)", async () => {
    const gets = track(page, "GET", /import-errors/);
    const dl = await readDownload(page, () => page.getByRole("button", { name: "Download rejected and duplicate rows" }).click());
    gets.stop();
    assert(gets.count === 0, "called the server");
    assert(/^S4F-2026-001-import-errors-\d{8}-\d{4}\.csv$/.test(dl.name), dl.name);
    const lines = dl.text.trim().split(/\r?\n/);
    assert(lines[0] === "row,email,full_name,reason" && lines.length === 8, `${lines.length} lines`);
    assert(!/Test Valid One|Mail Fail/.test(dl.text), "imported rows in error file");
    assert(lines.includes('9,odd.branch@example.com,Odd Branch,"""Fashion Design"" isn\'t a recognised branch"'), "quoting");
    return `'${dl.name}' built in the browser: header + 7 rows (rejected + duplicate), quotes escaped`;
  });

  await check(`ELAM-151: "Show more" after 50 rows${sfx}`, "60 rejected rows", async () => {
    const many = [HEADER, ...Array.from({ length: 60 }, (_, i) => `Row ${i},r${i}@example.com,,2,Civil,Male`)];
    await chooseAndUpload(page, csvFile("many.csv", many));
    await vis(results$(page), 8000);
    assert((await page.getByTestId("import-row").count()) === 50, "first 50");
    await page.getByRole("button", { name: "Show more" }).click();
    assert((await page.getByTestId("import-row").count()) === 60, "after show more");
    assert((await page.getByRole("button", { name: "Show more" }).count()) === 0, "show more still there");
    return "50 rows, then 60 after Show more";
  });

  await check(`ELAM-137: gender rule — Female-only program rejects Other and Male; Any accepts Other${sfx}`, "new AICTE batch", async () => {
    const b = await page.evaluate(async (api) => {
      const r = await fetch(`${api}/batches`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("edunet.token")}` },
        body: JSON.stringify({ program_id: 3, institution_id: 1, course_id: 1, trainer_id: 10, start_date: "2027-01-04", end_date: "2027-03-31" }) });
      return (await r.json()).data;
    }, API);
    await spaGo(page, `/admin/batches/${b.id}`);
    await vis(page.getByText(b.batch_code).first());
    await chooseAndUpload(page, csvFile("gender.csv", [HEADER, "Fem Ok,fem.ok@example.com,9123600001,2,Civil,Female", "Oth X,oth.x@example.com,9123600002,2,Civil,Other", "Mal X,mal.x@example.com,9123600003,2,Civil,Male"]));
    await vis(results$(page), 8000);
    const rows = page.getByTestId("import-row");
    assert(/Imported/.test(await rows.filter({ hasText: "Fem Ok" }).innerText()), "female");
    for (const n of ["Oth X", "Mal X"]) assert(/This program is open to female students only/.test(await rows.filter({ hasText: n }).innerText()), n);
    return `${b.batch_code}: Female imported; Other and Male rejected 'This program is open to female students only' (Any program accepted Other in the valid-file check)`;
  });

  await check(`ELAM-137: imported students appear in the user directory${sfx}`, "", async () => {
    await navTo(page, "Users");
    await page.getByLabel("Search users by name or email").fill("mail.fail");
    await vis(rowOf(page, "Mail Fail"));
    const t = await rowOf(page, "Mail Fail").innerText();
    assert(/Student/.test(t) && /Failed/.test(t) && /First login pending/.test(t), t);
    return "'Mail Fail' listed as Student, First login pending, invite Failed (email contains 'fail')";
  });
  await ctx.close();
}

// =================================================================================================
async function usersSuite(width, height) {
  const sfx = ` @${width}`;
  const tag = width < 768 ? "m" : "d";
  const shot = (page, name) => page.screenshot({ path: `${SHOTS}${tag}-ud-${name}.png`, fullPage: true });
  const { ctx, page } = await newPage(width, height);
  await login(page);
  await page.waitForURL(/\/admin$/);
  const search = () => page.getByLabel("Search users by name or email");
  const range = () => page.getByTestId("users-range").innerText();
  /** Waits until the "Showing …" line matches, so reads never race the next page's request. */
  const rangeIs = async (re) => { await page.getByTestId("users-range").filter({ hasText: re }).waitFor({ timeout: 8000 }).catch(() => {}); return range(); };
  const sel = (label) => page.getByLabel(label, { exact: true });
  const rows = () => page.getByTestId("user-row");
  const qs = () => new URL(page.url()).searchParams;
  // MSW replies come from the service worker, so "networkidle" doesn't see them: wait for the page's own spinner.
  const settle = async () => {
    await page.waitForTimeout(120);
    await page.waitForFunction(() => !document.querySelector('[aria-label="Updating"]') && !document.querySelector('main [role="status"]'), null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(80);
  };
  const fresh = async (q = "") => { await page.goto(`${BASE}/admin/users${q}`); await vis(rows(), 10000); };
  const find = async (text) => { await search().fill(text); await page.waitForTimeout(450); await settle(); };

  await check(`ELAM-164: page reachable from the ${width < 768 ? "phone menu" : "sidebar"}${sfx}`, "", async () => {
    await navTo(page, "Users");
    assert(new URL(page.url()).pathname === "/admin/users", page.url());
    await vis(page.getByRole("heading", { level: 1, name: "Users" }));
    await vis(page.getByText(/Everyone who can sign in/));
    await vis(page.getByRole("button", { name: "New user" }));
    await vis(rows());
    await noSideScroll(page);
    await shot(page, "list");
    return "/admin/users: heading, description, New user button, table";
  });

  await check(`ELAM-165: table columns, badges and row actions${sfx}`, "", async () => {
    const heads = await page.locator("thead th").evaluateAll((els) => els.map((e) => e.textContent.trim()));
    assert(heads.join("|") === "Name|Email|Phone|Role|Status|Invite|Actions", heads.join("|"));
    assert(/Showing 1–20 of 60/.test(await range()), await range());
    const t = async (n) => { await find(n); return rowOf(page, n).innerText(); };
    assert(/Locked/.test(await t("Vikram Rao")) && /Super Admin/.test(await t("Vikram Rao")), "Vikram");
    assert(/Inactive/.test(await t("Arjun Patel")), "Arjun");
    assert(/First login pending/.test(await t("Ravi Trainer")), "Ravi");
    assert(/Failed/.test(await t("Kavita Joshi")) && /Pending/.test(await t("Sanjay Menon")) && /Not sent yet/.test(await t("Farhan Qureshi")) && /Sent/.test(await t("Meera Iyer")), "invite badges");
    await find("Meera Iyer");
    const r = rowOf(page, "Meera Iyer");
    for (const a of ["View", "Edit", "Deactivate", "Resend invite"]) assert((await r.getByRole("button", { name: `${a} Meera Iyer` }).count()) === 1, `${a} missing`);
    const all = await page.locator("main").innerText();
    assert(!/password_hash|failed_attempts|Temp@123|Admin@123/i.test(all), "sensitive text on page");
    return "7 columns; Locked / Inactive / First login pending / Pending / Sent / Failed / Not sent yet badges; View, Edit, Deactivate, Resend invite per row; nothing sensitive";
  });

  await check(`ELAM-166: search waits 300 ms and is done by the server${sfx}`, "meera", async () => {
    await fresh();
    const gets = track(page, "GET", /\/api\/users$/);
    await search().pressSequentially("meera", { delay: 60 });
    await page.waitForTimeout(700);
    await settle();
    gets.stop();
    const withQ = gets.list.filter((r) => new URL(r.url()).searchParams.get("q"));
    assert(withQ.length === 1 && new URL(withQ[0].url()).searchParams.get("q") === "meera", `requests: ${withQ.map((r) => r.url()).join(", ")}`);
    assert((await rows().count()) === 1 && /Meera Iyer/.test(await rows().first().innerText()), "result");
    assert(qs().get("q") === "meera", "q not in URL");
    await search().fill("MEERA.IYER@");
    await page.waitForTimeout(500);
    await settle();
    assert((await rows().count()) === 1, "email search");
    return "typing 'meera' → 1 request (q=meera); 1 row; ?q=meera in the URL; email search works";
  });

  await check(`ELAM-166: every filter alone and combined, via the server${sfx}`, "", async () => {
    await fresh();
    const cases = [
      [{ Role: "TRAINER" }, 8], [{ Status: "false" }, 6], [{ Lock: "true" }, 6], [{ Invite: "FAILED" }, 7], [{ Invite: "PENDING" }, 9], [{ Invite: "NONE" }, 5],
      [{ Role: "TRAINER", Status: "false" }, 1], [{ Role: "STUDENT", Invite: "FAILED" }, 5], [{ Role: "STUDENT", Status: "false" }, 5],
    ];
    const out = [];
    for (const [f, n] of cases) {
      await fresh();
      const keyOf0 = { Role: "role", Status: "is_active", Lock: "is_locked", Invite: "email_status" };
      let lastReq;
      for (const [k, v] of Object.entries(f)) {
        [lastReq] = await Promise.all([
          page.waitForRequest((r) => /\/api\/users$/.test(new URL(r.url()).pathname) && new URL(r.url()).searchParams.get(keyOf0[k]) === v),
          sel(k).selectOption(v),
        ]);
        await settle();
      }
      const last = new URL(lastReq.url()).searchParams;
      assert(new RegExp(`of ${n}$`).test((await range()).trim()), `${JSON.stringify(f)}: ${await range()}`);
      const keyOf = { Role: "role", Status: "is_active", Lock: "is_locked", Invite: "email_status" };
      for (const [k, v] of Object.entries(f)) assert(last.get(keyOf[k]) === v && qs().get(keyOf[k]) === v, `${k} param`);
      out.push(`${Object.entries(f).map(([k, v]) => `${k}=${v}`).join("+")}→${n}`);
    }
    // the rows really match
    const texts = await rows().allInnerTexts();
    assert(texts.every((t) => /Student/.test(t) && /Inactive/.test(t)), "rows don't match filters");
    await page.getByRole("button", { name: "Clear all" }).first().click();
    return out.join("; ");
  });

  await check(`ELAM-166: paging, page size, back to page 1 on filter change; no-match state${sfx}`, "", async () => {
    await fresh();
    await page.getByRole("button", { name: "Next page" }).click();
    await settle();
    assert(/Showing 21–40 of 60/.test(await rangeIs(/21–40 of 60/)) && qs().get("page") === "2", await range());
    await page.getByRole("button", { name: "Next page" }).click();
    await settle();
    assert(/Showing 41–60 of 60/.test(await rangeIs(/41–60 of 60/)), await range());
    assert(await page.getByRole("button", { name: "Next page" }).isDisabled(), "Next enabled on last page");
    await sel("Users per page").selectOption("10");
    await settle();
    assert(/Showing 1–10 of 60/.test(await rangeIs(/1–10 of 60/)) && !qs().get("page") && qs().get("limit") === "10", await range());
    assert((await page.getByTestId("users-page").innerText()) === "Page 1 of 6", "pages");
    await page.getByRole("button", { name: "Next page" }).click();
    await settle();
    await sel("Role").selectOption("STUDENT");
    await settle();
    assert(!qs().get("page") && /Showing 1–10 of 49/.test(await rangeIs(/1–10 of 49/)), `page not reset: ${page.url()}`);
    await page.getByRole("button", { name: "Next page" }).click();
    await settle();
    await search().fill("ra");
    await page.waitForTimeout(500);
    await settle();
    assert(!qs().get("page"), "search didn't reset page");
    await search().fill("zzzz");
    await page.waitForTimeout(500);
    await vis(page.getByText("No users match"));
    await shot(page, "no-match");
    await page.getByRole("main").getByRole("button", { name: "Clear all" }).last().click();
    await settle();
    assert(!qs().get("q") && !qs().get("role") && /of 60/.test(await rangeIs(/1–10 of 60/)), "clear all");
    await sel("Users per page").selectOption("20");
    return "21–40, 41–60 (Next disabled); size 10 → 1–10, Page 1 of 6; filter and search changes drop ?page; 'No users match' + Clear all";
  });

  await check(`ELAM-166/167: URL keeps list state through details, Back and refresh${sfx}`, "", async () => {
    await fresh();
    await sel("Role").selectOption("STUDENT");
    await settle();
    await page.getByRole("button", { name: "Next page" }).click();
    await settle();
    const before = page.url();
    const first = (await rows().first().locator("td").first().innerText()).replace(" (you)", "");
    await rows().first().getByRole("button", { name: /^View / }).click();
    await vis(page.getByTestId("user-details"));
    assert(qs().get("user") && qs().get("role") === "STUDENT" && qs().get("page") === "2", page.url());
    await page.goBack();
    await gone(dialog(page));
    assert(page.url() === before, `${page.url()} vs ${before}`);
    assert(/Showing 21–40 of 49/.test(await range()), "list state lost");
    await rows().first().getByRole("button", { name: /^View / }).click();
    await vis(page.getByTestId("user-details"));
    await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
    await gone(dialog(page));
    assert(page.url() === before, "close changed the list URL");
    await page.reload();
    await settle();
    await vis(rows());
    assert(/Showing 21–40 of 49/.test(await range()) && await sel("Role").inputValue() === "STUDENT", "refresh lost state");
    // details from a refreshed URL
    await page.goto(`${before}&user=3`);
    await vis(page.getByTestId("user-details"));
    await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
    await gone(dialog(page));
    assert(/role=STUDENT/.test(page.url()) && !/user=/.test(page.url()), page.url());
    return `role=STUDENT&page=2 kept: open '${first}' → Back → same URL and 'Showing 21–40 of 49'; Close → same; refresh → same; ?user=3 opens details`;
  });

  await check(`ELAM-167: details — student fields only for students, nothing sensitive, not-found state${sfx}`, "", async () => {
    await page.goto(`${BASE}/admin/users?user=3`);
    const d = page.getByTestId("user-details");
    await vis(d);
    let t = await dialog(page).innerText();
    assert(/Priya Student/.test(t) && /YEAR\s*Year 3/i.test(t) && /BRANCH\s*Computer Science/i.test(t) && /GENDER\s*Female/i.test(t) && /Added on/i.test(t), t);
    assert(!/password_hash|failed|attempt|Student@123|temporary password:/i.test(t.replace("Passwords are never shown.", "")), "sensitive");
    await shot(page, "details-student");
    await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
    await page.goto(`${BASE}/admin/users?user=10`);
    await vis(page.getByTestId("user-details"));
    t = await dialog(page).innerText();
    assert(/Meera Iyer/.test(t) && !/Year|Branch|Gender/i.test(t), t);
    await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
    await page.goto(`${BASE}/admin/users?user=99999`);
    await vis(dialog(page).getByText("This user may have been removed."));
    await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
    await noSideScroll(page);
    return "Priya: Year 3, Computer Science, Female, Added on; Meera (trainer): no year/branch/gender; id 99999 → 'User not found'";
  });

  await check(`ELAM-168: create a student — student fields required; toast; list refreshes${sfx}`, "", async () => {
    await fresh();
    await page.getByRole("button", { name: "New user" }).click();
    const d = dialog(page);
    assert((await d.getByTestId("student-fields").count()) === 0, "student fields before role");
    await d.getByRole("button", { name: "Create user" }).click();
    for (const m of ["Enter the full name", "Enter an email", "Enter a 10-digit mobile number", "Pick a role"]) await vis(d.getByText(m));
    await d.getByLabel("Full name").fill("Zoya Testcase");
    await d.getByLabel("Email").fill("zoya.testcase@example.com");
    await d.getByLabel("Mobile number").fill("12345");
    await d.getByLabel("Role").selectOption("STUDENT");
    await vis(d.getByTestId("student-fields"));
    await d.getByRole("button", { name: "Create user" }).click();
    for (const m of ["Pick a year", "Pick a branch", "Pick a gender", "Enter a 10-digit mobile number starting with 6–9"]) await vis(d.getByText(m));
    await d.getByLabel("Mobile number").fill("9123777001");
    await d.getByLabel("Year").selectOption("2");
    await d.getByLabel("Branch").selectOption("Civil");
    await d.getByLabel("Gender").selectOption("OTHER");
    if (isMobile(page)) await page.screenshot({ path: `${SHOTS}${tag}-ud-create-dialog.png` });
    const posts = track(page, "POST", /\/api\/users$/);
    await d.getByRole("button", { name: "Create user" }).dblclick();
    await vis(toast(page, "User created. An invitation email is being sent."));
    posts.stop();
    assert(posts.count === 1, `${posts.count} POSTs`);
    const body = JSON.parse(posts.list[0].postData());
    assert(body.role === "STUDENT" && body.year === 2 && body.branch === "Civil" && body.gender === "OTHER", JSON.stringify(body));
    await gone(dialog(page));
    await search().fill("zoya");
    await page.waitForTimeout(500);
    await vis(rowOf(page, "Zoya Testcase"));
    assert(/Pending/.test(await rowOf(page, "Zoya Testcase").innerText()), "invite pending");
    return `validation before submit; student fields required; dblclick → 1 POST ${JSON.stringify(body)}; toast; row shows invite Pending`;
  });

  await check(`ELAM-168: create a trainer — no student fields sent${sfx}`, "", async () => {
    await page.getByRole("button", { name: "New user" }).click();
    const d = dialog(page);
    await d.getByLabel("Role").selectOption("STUDENT");
    await d.getByLabel("Year").selectOption("3");
    await d.getByLabel("Role").selectOption("TRAINER");
    assert((await d.getByTestId("student-fields").count()) === 0, "student fields still shown");
    await d.getByLabel("Full name").fill("Tara Trainertest");
    await d.getByLabel("Email").fill("tara.t@example.com");
    await d.getByLabel("Mobile number").fill("9123777002");
    const posts = track(page, "POST", /\/api\/users$/);
    await d.getByRole("button", { name: "Create user" }).click();
    await vis(toast(page, "User created"));
    posts.stop();
    const body = JSON.parse(posts.list[0].postData());
    assert(!("year" in body) && !("branch" in body) && !("gender" in body) && body.role === "TRAINER", JSON.stringify(body));
    return `body ${JSON.stringify(body)}`;
  });

  await check(`ELAM-168: duplicate email shows on the email field and keeps typed data${sfx}`, "", async () => {
    await page.getByRole("button", { name: "New user" }).click();
    const d = dialog(page);
    await d.getByLabel("Full name").fill("Copy Of Meera");
    await d.getByLabel("Email").fill("Meera.Iyer@edunet.org");
    await d.getByLabel("Mobile number").fill("9123777003");
    await d.getByLabel("Role").selectOption("TRAINER");
    await d.getByRole("button", { name: "Create user" }).click();
    await vis(d.getByText("A user with this email already exists. Use a different email."));
    const described = await d.getByLabel("Email").getAttribute("aria-describedby");
    assert(/user_email-error/.test(described ?? ""), "error not linked to field");
    assert(await d.getByLabel("Full name").inputValue() === "Copy Of Meera" && await d.getByLabel("Mobile number").inputValue() === "9123777003", "typed data lost");
    assert(!/USER_EMAIL_EXISTS/.test(await d.innerText()), "raw code");
    await d.getByRole("button", { name: "Cancel" }).click();
    await d.getByRole("button", { name: "Discard" }).click();
    await gone(dialog(page));
    return "409 → field error under Email (aria-describedby); name and phone kept; no raw code";
  });

  await check(`ELAM-169: edit — pre-filled, protected fields not editable, role change shows/hides student fields${sfx}`, "Meera", async () => {
    await search().fill("meera");
    await page.waitForTimeout(500);
    const gets = track(page, "GET", /\/api\/users\/10$/);
    await rowOf(page, "Meera Iyer").getByRole("button", { name: "Edit Meera Iyer" }).click();
    const d = dialog(page);
    await vis(d.getByLabel("Full name"));
    gets.stop();
    assert(gets.count >= 1, "no GET /users/10");
    assert(await d.getByLabel("Full name").inputValue() === "Meera Iyer" && await d.getByLabel("Email").inputValue() === "meera.iyer@edunet.org" && await d.getByLabel("Role").inputValue() === "TRAINER", "prefill");
    await vis(d.getByTestId("protected-fields"));
    const labels = await d.locator("label").allInnerTexts();
    assert(!labels.some((l) => /password|lock|first|invite|active|attempt/i.test(l)), `editable protected field: ${labels}`);
    assert((await d.locator("input[type=checkbox], input[type=password]").count()) === 0, "protected inputs");
    await d.getByLabel("Role").selectOption("STUDENT");
    await vis(d.getByTestId("student-fields"));
    await d.getByRole("button", { name: "Save changes" }).click();
    await vis(d.getByText("Pick a year"));
    await d.getByLabel("Year").selectOption("4");
    await d.getByLabel("Branch").selectOption("Mechanical");
    await d.getByLabel("Gender").selectOption("FEMALE");
    const puts = track(page, "PUT", /\/api\/users\/10$/);
    await d.getByRole("button", { name: "Save changes" }).click();
    await vis(toast(page, "Changes saved"));
    puts.stop();
    const b1 = JSON.parse(puts.list[0].postData());
    assert(b1.role === "STUDENT" && b1.year === 4 && !("is_active" in b1) && !("email_status" in b1) && !("is_locked" in b1), JSON.stringify(b1));
    await vis(rowOf(page, "Meera Iyer").getByText("Student"));
    await rowOf(page, "Meera Iyer").getByRole("button", { name: "Edit Meera Iyer" }).click();
    await vis(d.getByTestId("student-fields"));
    assert(await d.getByLabel("Year").inputValue() === "4", "student prefill");
    await d.getByLabel("Role").selectOption("TRAINER");
    await gone(d.getByTestId("student-fields"));
    const puts2 = track(page, "PUT", /\/api\/users\/10$/);
    await d.getByRole("button", { name: "Save changes" }).click();
    await vis(toast(page, "Changes saved"));
    puts2.stop();
    const b2 = JSON.parse(puts2.list[0].postData());
    assert(b2.role === "TRAINER" && !("year" in b2), JSON.stringify(b2));
    return `GET /users/10 prefill; no editable protected fields; → Student PUT ${JSON.stringify(b1)}; → Trainer PUT without student fields`;
  });

  await check(`ELAM-169: can't change your own role${sfx}`, "Asha", async () => {
    await search().fill("asha");
    await page.waitForTimeout(500);
    await rowOf(page, "Asha Admin").getByRole("button", { name: "Edit Asha Admin" }).click();
    const d = dialog(page);
    await vis(d.getByText("You can't change your own role."));
    assert(await d.getByLabel("Role").isDisabled(), "role enabled");
    await d.getByRole("button", { name: "Cancel" }).click();
    await gone(dialog(page));
    return "role select disabled with 'You can't change your own role.'";
  });

  await check(`ELAM-170: deactivate — stays in the list as Inactive, action then disabled, no double request${sfx}`, "Sanjay", async () => {
    await search().fill("sanjay");
    await page.waitForTimeout(500);
    await rowOf(page, "Sanjay Menon").getByRole("button", { name: "Deactivate Sanjay Menon" }).click();
    const d = dialog(page);
    const t = await d.innerText();
    assert(/lose access to the LMS/.test(t) && /records/.test(t), t);
    const patches = track(page, "PATCH", /\/deactivate$/);
    await d.getByRole("button", { name: "Deactivate" }).dblclick();
    await vis(toast(page, "Sanjay Menon was deactivated"));
    patches.stop();
    assert(patches.count === 1, `${patches.count} PATCHes`);
    await vis(rowOf(page, "Sanjay Menon").getByText("Inactive"));
    const btn = rowOf(page, "Sanjay Menon").getByRole("button", { name: /^Deactivate Sanjay Menon/ });
    assert(await btn.getAttribute("aria-disabled") === "true" && /Already inactive/.test(await btn.getAttribute("aria-label")), "not disabled");
    const rs = rowOf(page, "Sanjay Menon").getByRole("button", { name: /^Resend invite Sanjay Menon/ });
    assert(await rs.getAttribute("aria-disabled") === "true", "resend enabled for inactive");
    await rs.click({ force: true });
    assert((await dialog(page).count()) === 0, "dialog opened for inactive resend");
    return "confirm text ok; dblclick → 1 PATCH; row stays as Inactive; Deactivate and Resend now disabled ('Already inactive', 'Inactive users can't be sent an invite')";
  });

  await check(`ELAM-170: can't deactivate yourself${sfx}`, "", async () => {
    await search().fill("asha");
    await page.waitForTimeout(500);
    const btn = rowOf(page, "Asha Admin").getByRole("button", { name: /^Deactivate Asha Admin/ });
    assert(await btn.getAttribute("aria-disabled") === "true", "enabled");
    assert(/You can't deactivate your own account/.test(await btn.getAttribute("title")), "no reason");
    return "disabled with title 'You can't deactivate your own account'";
  });

  await check(`ELAM-171/174: failed-invites chip, resend updates status, invalid email stays Failed${sfx}`, "", async () => {
    await fresh();
    const chip = page.getByRole("button", { name: /invites failed/ });
    assert(/7 invites failed/.test(await chip.innerText()), await chip.innerText());
    await chip.click();
    await settle();
    // Wait for the filtered list itself (the URL changes before the 7 rows arrive).
    await page.waitForFunction(() => new URL(location.href).searchParams.get("email_status") === "FAILED" && /of 7$/.test(document.querySelector('[data-testid="users-range"]')?.textContent?.trim() ?? ""), null, { timeout: 8000 })
      .catch(() => {});
    assert(qs().get("email_status") === "FAILED" && /of 7$/.test((await range()).trim()), `${page.url()} · ${(await range()).trim()}`);
    assert(await sel("Invite").inputValue() === "FAILED", "filter select");
    assert((await rows().allInnerTexts()).every((t) => /Failed/.test(t)), "non-failed row");
    await rowOf(page, "Kavita Joshi").getByRole("button", { name: "Resend invite Kavita Joshi" }).click();
    const d = dialog(page);
    const t = await d.innerText();
    assert(/new temporary password/.test(t) && /old temporary password stops working/.test(t), t);
    const posts = track(page, "POST", /resend-invite$/);
    await d.getByRole("button", { name: "Resend invite" }).dblclick();
    await vis(toast(page, "Invite sent again"));
    posts.stop();
    assert(posts.count === 1, `${posts.count} POSTs`);
    await settle();
    await vis(page.getByRole("button", { name: /6 invites failed/ }));
    assert((await rowOf(page, "Kavita Joshi").count()) === 0, "Kavita still in Failed filter");
    await sel("Invite").selectOption("");
    await search().fill("kavita");
    await page.waitForTimeout(500);
    assert(/Sent/.test(await rowOf(page, "Kavita Joshi").innerText()), "Kavita not Sent");
    await search().fill("rohit");
    await page.waitForTimeout(500);
    await rowOf(page, "Rohit Verma").getByRole("button", { name: "Resend invite Rohit Verma" }).click();
    await dialog(page).getByRole("button", { name: "Resend invite" }).click();
    await vis(dialog(page).getByText("The email couldn't be delivered again."));
    await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
    assert(/Failed/.test(await rowOf(page, "Rohit Verma").innerText()), "Rohit status");
    await shot(page, "after-resend");
    return "'7 invites failed' → ?email_status=FAILED, 7 rows; Kavita resend: warning text, 1 POST, toast, chip → 6, row Sent; Rohit (invalid) → dialog explains, stays Failed";
  });

  await check(`ELAM-175: batch trainer dropdown uses the paged /users response${sfx}`, "", async () => {
    // The (closed) batch form is mounted with the list, so the trainer request fires when the page opens.
    const [treq] = await Promise.all([
      page.waitForRequest((r) => /\/api\/users$/.test(new URL(r.url()).pathname) && new URL(r.url()).searchParams.get("role") === "TRAINER", { timeout: 8000 }),
      navTo(page, "Batches"),
    ]);
    await page.getByRole("button", { name: "New batch" }).first().click();
    const d = dialog(page);
    const trainer = d.getByLabel("Trainer", { exact: true });
    await vis(trainer);
    await settle();
    const p = new URL(treq.url()).searchParams;
    assert(p.get("role") === "TRAINER" && p.get("is_active") === "true" && p.get("limit") === "100", treq.url());
    const opts = await trainer.locator("option").allInnerTexts();
    assert(opts.includes("Ravi Trainer") && opts.includes("Meera Iyer") && !opts.some((o) => /Arjun/.test(o)), opts.join("|"));
    await d.getByRole("button", { name: "Cancel" }).click();
    await gone(dialog(page));
    // Demo fixes: FDP-2024-001 (Arjun Patel, inactive) is closed, so its Edit is disabled; no active seed batch has an inactive trainer.
    const fdpEdit = rowOf(page, "FDP-2024-001").getByRole("button", { name: /^Edit / });
    assert((await fdpEdit.getAttribute("aria-disabled")) === "true", "Edit FDP-2024-001 enabled");
    // Restored with FDP-2026-001 (active, trainer Arjun Patel, inactive): its edit form keeps him, marked.
    await rowOf(page, "FDP-2026-001").getByRole("button", { name: /^Edit / }).click();
    await vis(d.getByLabel("Trainer", { exact: true }));
    await settle();
    const selected = await d.getByLabel("Trainer", { exact: true }).evaluate((s) => s.options[s.selectedIndex]?.textContent);
    assert(selected === "Arjun Patel (inactive)", `selected ${selected}`);
    await d.getByRole("button", { name: "Cancel" }).click();
    await gone(dialog(page));
    return `GET /users?role=TRAINER&is_active=true&limit=100; ${opts.length - 1} active trainers, no Arjun; FDP-2024-001 (closed) Edit disabled; editing FDP-2026-001 keeps 'Arjun Patel (inactive)'`;
  });

  await check(`ELAM-170: deactivating a demo account blocks its login${sfx}`, "Priya", async () => {
    await navTo(page, "Users");
    await search().fill("student@edunet.org");
    await page.waitForTimeout(500);
    await rowOf(page, "Priya Student").getByRole("button", { name: "Deactivate Priya Student" }).click();
    await dialog(page).getByRole("button", { name: "Deactivate" }).click();
    await vis(toast(page, "deactivated"));
    await page.getByRole("button", { name: "Log out" }).click();
    await page.waitForURL(/\/login/);
    await login(page, "student@edunet.org", "Student@123", { goto: false });
    await vis(page.getByText(/deactivated/i));
    assert(/\/login/.test(page.url()), "logged in");
    return "after Deactivate, Priya's login shows the 'deactivated' banner (same page session)";
  });
  await ctx.close();
}

async function accessChecks() {
  const { ctx, page } = await newPage(1280, 800);
  await check("ELAM-164: student and trainer get /403 on /admin/users", "", async () => {
    await login(page, "student@edunet.org", "Student@123");
    await page.waitForURL(/\/student/);
    await page.goto(`${BASE}/admin/users`);
    await page.waitForURL(/\/403$/);
    await page.goto(`${BASE}/admin/batches/101`);
    await page.waitForURL(/\/403$/);
    await page.evaluate(() => localStorage.clear());
    await login(page, "trainer@edunet.org", "Temp@123");
    await page.waitForURL(/\/change-password$/);
    await page.getByLabel("Temporary password").fill("Temp@123");
    await page.getByLabel("New password", { exact: true }).fill("NewPass@2026");
    await page.getByLabel("Confirm new password").fill("NewPass@2026");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await page.waitForURL(/\/trainer$/);
    await page.goto(`${BASE}/admin/users`);
    await page.waitForURL(/\/403$/);
    return "student: /admin/users and /admin/batches/101 → /403; trainer: /admin/users → /403";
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
  watchConsole(page, [/Mock API failed to start/]);
  const U = (id, name, extra = {}) => ({ id, full_name: name, email: `${name.split(" ")[0].toLowerCase()}@example.com`, phone: "9800000099", role: "TRAINER", is_active: true, is_locked: false, is_first_login: false, email_status: "SENT", ...extra });

  await check(`ELAM-164: loading, error with Retry, and empty states${sfx}`, "", async () => {
    let calls = 0;
    H["GET /users"] = (req) => {
      if (new URL(req.url()).searchParams.get("email_status") === "FAILED") return ok({ items: [], total: 0, page: 1, limit: 1 });
      calls++;
      return calls <= 3 ? err(500, "SERVER_ERROR", "The server had a problem.") : calls === 4 ? ok({ items: [], total: 0, page: 1, limit: 20 }, { delay: 1200 }) : ok({ items: [], total: 0, page: 1, limit: 20 }); // 1 try + 2 automatic retries
    };
    await page.goto(`${BASE}/admin/users`);
    await vis(page.getByText("Couldn't load users"), 15000);
    await page.screenshot({ path: `${SHOTS}${tag}-ud-error.png` });
    await page.getByRole("button", { name: "Retry" }).click();
    await vis(page.getByText("Loading users…"), 3000).catch(async () => { await vis(page.getByText("No users yet")); });
    await vis(page.getByText("No users yet"), 6000);
    await vis(page.getByRole("main").getByRole("button", { name: "New user" }).last());
    return "500 → 'Couldn't load users' + Retry; Retry → loading → 'No users yet' with New user";
  });

  await check(`ELAM-166: a plain array response is treated as one page${sfx}`, "", async () => {
    H["GET /users"] = () => ok([U(1, "Asha Admin", { role: "SUPER_ADMIN" }), U(2, "Ravi Trainer"), U(3, "Priya Student", { role: "STUDENT" })]);
    await page.goto(`${BASE}/admin/users`);
    await vis(page.getByTestId("user-row"));
    assert((await page.getByTestId("user-row").count()) === 3 && /Showing 1–3 of 3/.test(await page.getByTestId("users-range").innerText()), "array page");
    assert((await page.getByTestId("users-page").innerText()) === "Page 1 of 1", "pages");
    return "3 rows; 'Showing 1–3 of 3'; Page 1 of 1";
  });

  await check(`ELAM-170: deactivate server error is shown in the dialog${sfx}`, "", async () => {
    H["PATCH /users/2/deactivate"] = () => err(403, "FORBIDDEN", "Only a Super Admin can do this.");
    await page.getByRole("button", { name: "Deactivate Ravi Trainer" }).click();
    await dialog(page).getByRole("button", { name: "Deactivate" }).click();
    await vis(dialog(page).getByText("Only a Super Admin can do this."));
    assert(!/FORBIDDEN/.test(await dialog(page).innerText()), "raw code");
    await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
    return "403 → 'That didn't work — Only a Super Admin can do this.' in the dialog";
  });

  await check(`ELAM-167: details error state with Retry${sfx}`, "", async () => {
    let n = 0;
    H["GET /users/2"] = () => (++n <= 3 ? err(500, "SERVER_ERROR", "The server had a problem.") : ok(U(2, "Ravi Trainer")));
    await page.getByRole("button", { name: "View Ravi Trainer" }).click();
    await vis(dialog(page).getByText("Couldn't load this user"), 10000);
    await dialog(page).getByRole("button", { name: "Retry" }).click();
    await vis(page.getByTestId("user-details"));
    await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
    return "500 → 'Couldn't load this user' + Retry → details";
  });

  await check(`ELAM-154: Retry after a 500 succeeds${sfx}`, "", async () => {
    const batch = { id: 104, batch_code: "S4F-2026-002", program_id: 1, program_name: "P", institution_id: 1, institution_name: "I", course_id: 1, course_title: "C", trainer_id: 2, trainer_name: "Ravi Trainer", start_date: "2026-03-02", end_date: "2026-06-30", status: "ACTIVE", student_count: 0 };
    let n = 0;
    H["GET /batches/104"] = () => ok({ ...batch, student_count: n >= 2 ? 3 : 0 });
    H["POST /batches/104/import-students"] = () => (++n === 1 ? err(500, "SERVER_ERROR", "Boom") : ok({ total_rows: 3, imported: 3, rejected: 0, duplicates: 0, rows: [] }, { delay: 600 }));
    await page.goto(`${BASE}/admin/batches/104`);
    await fileInput(page).setInputFiles(csvFile("valid.csv", VALID));
    await uploadBtn(page).click();
    await vis(reqError(page), 8000);
    await reqError(page).getByRole("button", { name: "Retry" }).click();
    await vis(page.getByText("Uploading and checking…"), 3000);
    await vis(page.getByText("All students were imported"), 8000);
    await gone(reqError(page));
    await page.waitForFunction(() => [...document.querySelectorAll("dt")].find((d) => d.textContent === "Enrolled")?.nextElementSibling?.textContent === "3", null, { timeout: 5000 });
    return "500 → Retry → 'All students were imported'; error box gone; Students 0 → 3";
  });

  await check(`ELAM-154: network failure shows a request error${sfx}`, "", async () => {
    await ctx.unroute("http://localhost:4000/api/**");
    await ctx.route("http://localhost:4000/api/batches/104/import-students", (r) => r.request().method() === "OPTIONS" ? r.fulfill({ status: 204, headers: cors }) : r.abort());
    await ctx.route("http://localhost:4000/api/batches/104", (r) => r.request().method() === "OPTIONS" ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ success: true, data: { id: 104, batch_code: "S4F-2026-002", status: "ACTIVE", student_count: 0, start_date: "2026-03-02", end_date: "2026-06-30" } }) }));
    await page.goto(`${BASE}/admin/batches/104`);
    await fileInput(page).setInputFiles(csvFile("valid.csv", VALID));
    await uploadBtn(page).click();
    await vis(reqError(page), 8000);
    assert(/Can't reach the server/.test(await reqError(page).innerText()), await reqError(page).innerText());
    await vis(reqError(page).getByRole("button", { name: "Retry" }));
    return "'Can't reach the server' with Retry";
  });
  await ctx.close();
}

await importSuite(1280, 800);
await importSuite(375, 812);
await usersSuite(1280, 800);
await usersSuite(375, 812);
await accessChecks();
await stateChecks(1280, 800);
await stateChecks(375, 812);
await browser.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
console.log(consoleProblems.length ? `Console problems:\n${consoleProblems.join("\n")}` : "Console: no JS or React errors/warnings");
writeFileSync(new URL("./output/users-import-results.json", import.meta.url), JSON.stringify({ results, consoleProblems }, null, 2));
