// Imported first by every mock test script. Refuses to run unless the dev server at :5173 runs the mock API with the
// settings these scripts were written for. Vite inlines the env into each served module, so src/config/env.ts shows the
// server's real values.
// Start the test server with (values on the command line beat .env.local, which may point at the real backend):
//   VITE_USE_MOCKS=true VITE_API_BASE_URL=http://localhost:4000 VITE_DEV_PROXY_TARGET= npm run dev -- --port 5173 --strictPort
// http://localhost:4000 is never contacted: the mock worker answers it, and the scripts that block the worker answer
// http://localhost:4000/api/** themselves with Playwright routes.
import { mkdirSync } from "node:fs";
mkdirSync(new URL("./output/screens/", import.meta.url), { recursive: true }); // screenshots and results (git-ignored)
const BASE = "http://localhost:5173";
const START = "VITE_USE_MOCKS=true VITE_API_BASE_URL=http://localhost:4000 VITE_DEV_PROXY_TARGET= npm run dev -- --port 5173 --strictPort";
let code = "";
try {
  code = await (await fetch(`${BASE}/src/config/env.ts`)).text();
} catch {
  console.error(`mock-guard: no dev server at ${BASE}. Start it with:\n  ${START}`);
  process.exit(2);
}
const val = (k) => code.match(new RegExp(`"${k}":\\s*"([^"]*)"`))?.[1];
const problems = [];
if (val("VITE_USE_MOCKS") !== "true") problems.push("VITE_USE_MOCKS is not \"true\" (real-backend mode)");
if (val("VITE_API_BASE_URL") !== "http://localhost:4000") problems.push(`VITE_API_BASE_URL is "${val("VITE_API_BASE_URL") ?? ""}", expected http://localhost:4000`);
if (val("VITE_DEV_PROXY_TARGET")) problems.push("VITE_DEV_PROXY_TARGET is set (the dev server forwards /api to a real backend)");
if (problems.length) {
  console.error(`mock-guard: the dev server at ${BASE} is not set up for the mock tests — stopping.\n  - ${problems.join("\n  - ")}\nRestart it with:\n  ${START}`);
  process.exit(2);
}
