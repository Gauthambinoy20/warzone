import { defineConfig } from "vite";

// Single-page game. Three and its postprocessing addons are heavy, so
// they get their own chunk to keep the entry small.
export default defineConfig({
  base: "./",
  build: {
    target: "es2020",
    rollupOptions: {
      output: {
        manualChunks: { three: ["three"] },
      },
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.js"],
  },
});
