import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The FastAPI server owns the app at /app and serves the built files from ui/dist.
// In development Vite runs on its own port, so /api and /media are forwarded to the server.
const target = process.env.CLIPGRID_DEV_TARGET || "http://127.0.0.1:8090";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "/",
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    proxy: {
      "/api": target,
      "/media": target,
      "/fonts": target,
      "/oauth": target,
    },
  },
});
