import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      // Local API Worker (pnpm dev:api) runs on 8787.
      "/api": "http://localhost:8787",
      "/internal": "http://localhost:8787",
    },
  },
});
