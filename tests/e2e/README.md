# Browser tests (Playwright)

End-to-end checks that drive the real app in Chromium. Each script is a plain Node program (no test runner): it prints one `PASS` or `FAIL` line per check, then a summary and any console problems it saw. Most run each check at two widths, 1280 px and 375 px.

They test the **mock API** (MSW in the browser, `src/mocks/`), not a real backend.

## One-time setup

```bash
npm install                       # installs playwright and jsqr (dev dependencies)
npx playwright install chromium   # downloads the browser Playwright uses
```

To use a Chromium you already have, set `CHROMIUM_PATH` to its executable.

## Run the mock tests

1. Start the dev server **in mock mode, with these exact values**. Values on the command line beat `.env.local`, which may point at the real backend:

   ```bash
   VITE_USE_MOCKS=true VITE_API_BASE_URL=http://localhost:4000 VITE_DEV_PROXY_TARGET= npm run dev -- --port 5173 --strictPort
   ```

   `http://localhost:4000` is never contacted: the mock worker answers it, and the scripts that switch the worker off answer it themselves.

2. In a second terminal:

   ```bash
   npm run test:e2e                          # all 13 mock scripts, one after another (about 45 minutes)
   node tests/e2e/run-all.mjs epic3 capstone # only some scripts
   node tests/e2e/demo-bugs.mjs              # one script, output in the terminal
   ```

`run-all.mjs` prints one line per script and exits with 1 if any check fails. Full logs, screenshots and downloaded files go to `tests/e2e/output/` (git-ignored).

**Mock guard.** Every mock script imports `mock-guard.mjs` first. If the server at :5173 isn't in mock mode with the values above, it stops before any check runs and prints the command to start the right one. So a mock test can never run against a real backend.

**Run them one at a time.** The scripts are timing-sensitive. Running two at once, or building the app while they run, can make checks time out.

**Headed or headless.** Most scripts open a visible browser (they were written and checked that way). Set `HEADLESS=1` to hide it. `demo-bugs`, `return-to` and the backend checks always run headless.

## Scripts

| Script | What it covers |
|---|---|
| `epic2.mjs` | Super Admin: programs, institutions, courses, batches (Epic 2) |
| `followup.mjs` | Epic 1–2 follow-ups: auth flows, forgot password, lifecycle messages, batch edit with retired picks |
| `courses-batches.mjs` | Course builder and batch pages (ELAM-45–50, 127–135) |
| `users-import.mjs` | User directory and student CSV import (ELAM-137–175) |
| `epic3.mjs` | Trainer and student screens: dashboards, attendance, course learning, question bank |
| `admin-dashboard.mjs` | Admin dashboard and reports (ELAM-179) |
| `assessments.mjs` | Tests, test taking, results, retakes |
| `browse-and-tests.mjs` | Users › Browse by Program and test edge cases |
| `capstone.mjs` | Capstone project: setup, teams, submissions, reviews (Epic 4) |
| `solo-permission.mjs` | Trainer Solo permission |
| `certification.mjs` | Batch closure, eligibility, certificates, public verification, report checks (Epic 5) |
| `return-to.mjs` | Signing in returns you to the page you asked for |
| `demo-bugs.mjs` | Demo testing fixes (`v0.8.2-demo-fixes`): batch close for every role, locked closed batches, ended hint, student counts, demo badge |
| `deploy-check.mjs` | Production builds (see below) |
| `backend-browser-check.mjs`, `proxy-browser-check.mjs` | Read-only checks against the **real** backend (see below) |

## deploy-check (production builds)

This one tests built apps served by `vite preview`, not the dev server. Build and serve three versions (each `vite preview` in its own terminal):

```bash
# 1. demo build (mocks on) on :4173
VITE_USE_MOCKS=true VITE_API_BASE_URL= VITE_DEV_PROXY_TARGET= npm run build
VITE_DEV_PROXY_TARGET= npx vite preview --port 4173 --strictPort

# 2. mocks off, no API URL ("API URL not configured" screen) on :4174
VITE_USE_MOCKS=false VITE_API_BASE_URL= VITE_DEV_PROXY_TARGET= npx vite build --outDir <dir-a> --emptyOutDir
VITE_DEV_PROXY_TARGET= npx vite preview --port 4174 --strictPort --outDir <dir-a>

# 3. mocks off, a placeholder API URL (no service worker) on :4175
VITE_USE_MOCKS=false VITE_API_BASE_URL=https://api.example.com VITE_DEV_PROXY_TARGET= npx vite build --outDir <dir-b> --emptyOutDir
VITE_DEV_PROXY_TARGET= npx vite preview --port 4175 --strictPort --outDir <dir-b>
```

Pick any two folders outside the repo for `<dir-a>` and `<dir-b>`. Then run `node tests/e2e/deploy-check.mjs`, or `npm run test:e2e:deploy` for everything.

## Backend checks (real backend, read-only)

`backend-browser-check.mjs` and `proxy-browser-check.mjs` open `/login` and an unknown `/verify/<id>` on a dev server **in real-backend mode** (the dev proxy from `.env.local`, see the main README). They only load public pages and record the API calls; they never sign in or change data. They are not part of `npm run test:e2e`.

## Demo data the tests rely on

The scripts expect the seed data in `src/mocks/` exactly as described in the main README's "Mock mode and demo data" section: the demo accounts, batch codes, counts and dates. If you change the seed, update the matching expectations here and say why in the commit.
