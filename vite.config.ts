import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

const isolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: { host: true, headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  build: { target: "esnext" },
});
