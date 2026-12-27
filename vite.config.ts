import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Big vendor libraries get their own long-cached chunks. Mock-only libraries (msw, pdf-lib, qrcode) are left out on purpose:
 * they stay in the lazy mock chunks and never ship when VITE_USE_MOCKS is off. */
const VENDOR_CHUNKS: [RegExp, string][] = [
  [/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, "react"],
  [/[\\/]node_modules[\\/](react-router|react-router-dom|@remix-run)[\\/]/, "router"],
  [/[\\/]node_modules[\\/]@tanstack[\\/]/, "tanstack"],
  [/[\\/]node_modules[\\/]@radix-ui[\\/]/, "radix"],
  [/[\\/]node_modules[\\/](react-hook-form|@hookform|zod)[\\/]/, "forms"],
  [/[\\/]node_modules[\\/]lucide-react[\\/]/, "icons"],
];

/** With mocks off, the mock worker (copied from public/) has no use: remove it from the build output. */
function dropMockWorker(useMocks: boolean): Plugin {
  let outDir = "dist";
  return {
    name: "edunet-drop-mock-worker",
    apply: "build",
    configResolved(c) {
      outDir = path.resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      if (!useMocks) fs.rmSync(path.join(outDir, "mockServiceWorker.js"), { force: true });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Same rule as src/config/env.ts: only the exact string "true" turns the mock API on.
  const useMocks = loadEnv(mode, process.cwd(), "VITE_").VITE_USE_MOCKS === "true";
  return {
    base: "/",
    plugins: [react(), tailwindcss(), dropMockWorker(useMocks)],
    resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
    server: { port: 5173 },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes("node_modules")) return undefined;
            return VENDOR_CHUNKS.find(([re]) => re.test(id))?.[1];
          },
        },
      },
    },
  };
});
