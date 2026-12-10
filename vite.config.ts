import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    // chimera-kit locates its worker/wasm with `new URL(..., import.meta.url)`.
    // Pre-bundling would move the module and break those relative URLs, so serve it as-is.
    exclude: ["chimera-kit"],
  },
  worker: {
    // chimera-kit's worker is an ES module that imports shared chunks.
    format: "es",
  },
});
