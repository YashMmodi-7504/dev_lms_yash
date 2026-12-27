import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv, type Plugin, type ProxyOptions } from "vite";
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

/**
 * Dev server only (`npm run dev`): forwards /api to VITE_DEV_PROXY_TARGET so the local app can use a real backend whose
 * CORS list doesn't include localhost. Origin and Referer are removed, so the backend sees a server-to-server request and
 * CORS doesn't apply. Response headers (Content-Disposition included) pass through unchanged. Only the dev server gets
 * it: `vite build` has no server, and `vite preview` (which would otherwise inherit server.proxy) is excluded below, so
 * it has no effect on builds or Vercel.
 */
function devApiProxy(target: string | undefined): Record<string, ProxyOptions> | undefined {
  const t = target?.trim();
  if (!t) return undefined;
  return {
    "/api": {
      target: t,
      changeOrigin: true,
      secure: true,
      configure: (proxy) => {
        proxy.on("proxyReq", (req) => {
          req.removeHeader("origin");
          req.removeHeader("referer");
        });
      },
    },
  };
}

export default defineConfig(({ mode, command, isPreview }) => {
  const fileEnv = loadEnv(mode, process.cwd(), "VITE_");
  // Same rule as src/config/env.ts: only the exact string "true" turns the mock API on.
  const useMocks = fileEnv.VITE_USE_MOCKS === "true";
  return {
    base: "/",
    plugins: [react(), tailwindcss(), dropMockWorker(useMocks)],
    resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
    server: { port: 5173, proxy: command === "serve" && !isPreview ? devApiProxy(fileEnv.VITE_DEV_PROXY_TARGET) : undefined },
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
