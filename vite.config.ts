import { defineConfig } from "vite";

const isolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: { host: true, headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  build: { target: "esnext" },
});
