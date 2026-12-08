import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  define: {
    __CATALOG_PREVIEW__: JSON.stringify(
      process.env.VERCEL === "1" && !process.env.VITE_API_BASE,
    ),
  },
  plugins: [react()],
  envDir: "..",
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:4000" },
  },
});
