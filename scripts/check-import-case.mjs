// Fails when an import in src/ doesn't match the real file name's letter case.
// Windows and macOS ignore case, but Vercel builds on Linux, where "./Button" won't find "button.tsx".
// Checks relative imports ("./x", "../x") and the "@/..." alias (→ src/), including dynamic import("...").
// Usage: node scripts/check-import-case.mjs   (exit 1 on any mismatch)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "src");
const EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".css", ".json", ".svg", ".png"];
const IMPORT = /(?:import|export)\s[^"'`]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s*["']([^"']+)["']/g;

const dirCache = new Map();
const entries = (dir) => {
  if (!dirCache.has(dir)) dirCache.set(dir, fs.existsSync(dir) ? fs.readdirSync(dir) : []);
  return dirCache.get(dir);
};

/** Walks the path one segment at a time against the real directory listings. Returns a problem or null. */
function checkExact(abs) {
  const rel = path.relative(root, abs).split(path.sep);
  let cur = root;
  for (const seg of rel) {
    const list = entries(cur);
    if (list.includes(seg)) { cur = path.join(cur, seg); continue; }
    const other = list.find((e) => e.toLowerCase() === seg.toLowerCase());
    return other ? `"${seg}" is "${other}" on disk` : "not found";
  }
  return null;
}

/** Finds the file an import resolves to (exact case), trying extensions and index files. */
function resolveTarget(base) {
  const candidates = [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => path.join(base, "index" + e))];
  let firstProblem = null;
  for (const c of candidates) {
    const problem = checkExact(c);
    if (!problem) {
      if (fs.statSync(c).isFile()) return null;
      continue;
    }
    if (problem !== "not found" && !firstProblem) firstProblem = problem;
  }
  return firstProblem ?? "not found";
}

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?|mjs)$/.test(e.name)) files.push(p);
  }
})(src);

const problems = [];
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(IMPORT)) {
    const spec = m[1] ?? m[2] ?? m[3];
    if (!spec) continue;
    let base;
    if (spec.startsWith("./") || spec.startsWith("../")) base = path.resolve(path.dirname(file), spec);
    else if (spec.startsWith("@/")) base = path.join(src, spec.slice(2));
    else continue; // packages
    const problem = resolveTarget(base);
    if (problem) problems.push(`${path.relative(root, file)}: "${spec}" — ${problem}`);
  }
}

// Two tracked files whose names differ only by case can't both exist on Windows/macOS.
const tracked = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "dist" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else tracked.push(path.relative(root, p));
  }
})(root);
const seen = new Map();
for (const f of tracked) {
  const k = f.toLowerCase();
  if (seen.has(k)) problems.push(`case duplicate: ${seen.get(k)} and ${f}`);
  else seen.set(k, f);
}

if (problems.length) {
  console.error(`Import case check failed (${problems.length}):\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`Import case check passed: ${files.length} files in src/.`);
