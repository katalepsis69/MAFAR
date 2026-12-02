import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { findMafarPort } from "./src/server/ports.ts";

export default defineConfig(async ({ command }) => {
  const apiPort =
    process.env.MAFAR_PORT ??
    (command === "serve" ? String(await findMafarPort(4310)) : "4310");
  const proxy = {
    "/api": `http://localhost:${apiPort}`,
  };

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
      },
    },
    // Development only: the SPA calls /api on its own origin, and this forwards to the
    // Bun server, so cookies and SameSite=Strict behave exactly as they will in production
    // where one process serves both (SRS §2.1). No CORS is configured anywhere, on purpose.
    server: { proxy },
    preview: { proxy },
  };
});
