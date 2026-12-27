# Deploying the frontend on Vercel

The frontend is a static Vite build (`dist/`). Vercel builds it from the GitHub repo; everything Vercel needs is in
[`vercel.json`](../vercel.json), so the dashboard defaults work.

## 1. Vercel dashboard steps

1. **Add New → Project → Import** the GitHub repository.
2. **Framework preset:** Vite. **Root directory:** `.` (the repository root, where `package.json` and `vercel.json` are).
3. Build and output settings are already in `vercel.json` — leave the dashboard overrides off:
   install `npm ci`, build `npm run build`, output `dist`.
4. **Environment Variables:** add the variables below for **Production** and **Preview** (and Development if you use it).
5. **Deploy.**

Node: `package.json` → `"engines": { "node": ">=20 <25" }`, so Vercel picks a supported Node version in that range
(local development uses Node 24).

## 2. Environment variables

Vite bakes these into the JavaScript **at build time**. After changing any of them you must **redeploy**
(Deployments → ⋯ → Redeploy) — a running deployment never picks up new values.

| Variable | What it does | Demo mode (sample data) | Real mode (backend live) |
|---|---|---|---|
| `VITE_USE_MOCKS` | `true` starts the in-browser mock API (MSW) with the seed data and shows a small "Demo mode — sample data" badge. Anything else = real backend. | `true` | `false` |
| `VITE_API_BASE_URL` | Backend address. With or without a trailing `/api` (the app adds `/api` when missing). **Required when mocks are off** — without it the site shows "API URL not configured" instead of a blank page. | leave empty | `https://api.<backend-domain>/api` |
| `VITE_PUBLIC_APP_URL` | This frontend's public address, used for certificate verify links / QR codes. Optional: defaults to the address the site is opened on, so preview deployments work. | leave empty (or the production URL) | `https://<your-app>.vercel.app` (or your custom domain) |

All three are read in one place: `src/config/env.ts`. See [`.env.example`](../.env.example).

**Demo mode notes.** The mock data lives in the browser: each visitor starts from the same seed, and changes are kept only
in that tab (some in `sessionStorage`, some only until a reload). Demo logins are in the README. The demo badge is hidden
on the public `/verify` pages.

## 3. Switching to the real backend

1. Set `VITE_API_BASE_URL` to the backend's address (Production and Preview).
2. Set `VITE_USE_MOCKS=false`.
3. Set `VITE_PUBLIC_APP_URL` to the production frontend address.
4. **Redeploy.** With mocks off the build contains no mock code and no `mockServiceWorker.js`.

## 4. What the backend must do (for Rishivarun)

- **CORS:** allow the production frontend origin and the preview origins (`https://*.vercel.app`, or a list of the
  project's preview domains), with the `Authorization` and `Content-Type` headers and the methods GET, POST, PUT, PATCH, DELETE.
- **`Access-Control-Expose-Headers: Content-Disposition`** on the certificate PDF and the reports CSV, or the browser can't
  read the file name (the frontend then uses its own fallback name — contract question 93).
- **QR / verify base URL:** the certificate QR code must point at the **production frontend**:
  `PUBLIC_APP_URL=https://<your-app>.vercel.app` → `https://<your-app>.vercel.app/verify/<certificateUid>`.
  `/verify/:id` is a public page and works as a direct link (see §6).
- The API paths and shapes are in [`API_CONTRACT.md`](./API_CONTRACT.md).

### Optional: proxy the API through Vercel (no CORS)

Instead of calling the backend's domain, the frontend can call `/api/*` on its own domain and let Vercel forward it.
Add this rewrite **before** the catch-all in `vercel.json`, and set `VITE_API_BASE_URL` to the site's own origin (or leave
the API on `/api`):

```json
"rewrites": [
  { "source": "/api/(.*)", "destination": "https://api.<backend-domain>/api/$1" },
  { "source": "/(.*)", "destination": "/index.html" }
]
```

Rewrite destinations **can't read environment variables**, so the backend URL is hard-coded in `vercel.json` (one value for
every environment). Use this only if CORS is a problem.

## 5. What `vercel.json` does

- **Rewrites:** every path that isn't a real file is served `index.html`, so deep links (`/verify/<id>` from a QR code,
  `/admin/batches/101`, …) and page refreshes work. Real files are served first: `/assets/*`, `/mockServiceWorker.js`,
  `/robots.txt`. Unknown paths show the app's own **Page not found** screen.
- **Caching:** `/assets/*` (hashed file names) are cached for a year (`immutable`); `index.html` and `mockServiceWorker.js`
  are `no-cache`, so a new deploy is picked up at once.
- **Security headers:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: DENY` (other sites can't frame this one; our own certificate preview, a `blob:` URL in an iframe, still
  works), `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **No Content-Security-Policy yet.** A CSP could break the certificate PDF preview (`blob:`), the mock worker and calls to
  the API domain. **Add one once the backend domain is known** — at least `connect-src 'self' https://api.<backend-domain>`,
  `frame-src 'self' blob:`, `worker-src 'self'` (demo mode), `img-src 'self' data: blob:`.
- `public/robots.txt` disallows indexing (internal LMS); `/verify` pages also send `noindex`.

**After a new deploy**, old page files disappear. A tab opened before the deploy that tries to load a page file that's gone
reloads itself once; if that still fails it shows "A new version is available" with a Reload button (no reload loop).

## 6. Post-deploy checklist

- [ ] Open `/verify/<certificateId>` in a **private window** (not signed in) — it loads, and refreshing keeps it. In demo mode:
      `/verify/q8Zt3VnK7LmP2xR9wBc4Hs6J` (valid) and `/verify/not-a-real-id` (not found).
- [ ] Open an inner page directly and refresh it (e.g. `/admin/batches/101`, `/student/batches/107/project`).
- [ ] An unknown path (e.g. `/some/unknown/path`) shows **Page not found**, not a Vercel 404.
- [ ] Sign in as each role (demo logins in the README in demo mode). Known gap: a logged-out deep link sends you to sign in, then to your dashboard (not back to the original page).
- [ ] Download a certificate PDF (student → Certificates) and check the QR code opens the **production** `/verify/...` URL.
- [ ] Export a CSV (Super Admin → Reports).
- [ ] Demo mode: the "Demo mode — sample data" badge shows on app pages (not on `/verify`). Real mode: no badge, and the
      browser's Network tab shows calls to the backend domain.

## 7. Checked locally before pushing (no Vercel CLI)

- `npm run build` = import case check (`scripts/check-import-case.mjs` — Vercel builds on Linux, where file names are
  case-sensitive) + type check (`tsc -b`) + `vite build`. A type error or a wrong-case import fails the Vercel build.
- The mocks-off build contains no MSW / pdf-lib / qrcode code and no `mockServiceWorker.js`.
- `vite preview` + Playwright (`deploy-check`): direct loads and reloads of every route type in a fresh browser, the
  `vercel.json` headers applied, certificate preview and download, CSV export, the demo badge, the one-time reload for a
  missing page file, and the "API URL not configured" screen.
  `vite preview` already falls back to `index.html`; on Vercel the `vercel.json` rewrite does the same.
