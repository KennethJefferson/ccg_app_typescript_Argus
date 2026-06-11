import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Dev: Vite serves :5173 and proxies API + SSE + health to the Bun server on :27487.
// Build: emits to web/dist (consumed by Bun static route in prod, and by the
// Plan-4 Dockerfile builder stage). base:"/" keeps asset URLs root-absolute so
// Bun can serve them at / with no rewrite.
export default defineConfig({
  base: "/",
  plugins: [react(), tailwindcss()],
  build: { outDir: "dist", emptyOutDir: true, sourcemap: true },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:27487", changeOrigin: true, ws: false },
      "/healthz": { target: "http://127.0.0.1:27487", changeOrigin: true },
    },
  },
});
